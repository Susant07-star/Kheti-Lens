import type {
  WeatherAlertSeverity,
  WeatherContextData,
} from "@/types/context";

export interface WeatherRiskRule {
  type:
    | "HEAVY_RAIN"
    | "HEAT"
    | "STRONG_WIND"
    | "HIGH_HUMIDITY"
    | "INSECT_PRESSURE";
  severity: WeatherAlertSeverity;
  title: string;
  description: string;
  precautions: string[];
  forecastTime: string;
  expiresAt: string;
  dedupeKey: string;
}

export interface WeatherRiskOptions {
  cropName: string;
  areaLabel: string;
  now?: Date;
}

function isTomatoCrop(cropName: string): boolean {
  return cropName.trim().toLowerCase() === "tomato";
}

export function evaluateWeatherRisks(
  weather: WeatherContextData,
  options: WeatherRiskOptions
): WeatherRiskRule[] {
  const now = options.now ?? new Date();
  const cropName = options.cropName.trim() || "Unspecified crop";
  const rules: WeatherRiskRule[] = [];
  const tomato = isTomatoCrop(cropName);

  for (const day of weather.daily_forecast) {
    if (!day.date) continue;
    const forecastTime = `${day.date}T12:00:00.000Z`;
    const forecastDate = new Date(forecastTime);
    if (forecastDate.getTime() < now.getTime()) continue;
    const expiresAt = new Date(forecastDate.getTime() + 24 * 60 * 60 * 1000).toISOString();

    if (
      day.precipitation_sum_mm !== null &&
      day.precipitation_sum_mm >= (tomato ? 25 : 30)
    ) {
      rules.push({
        type: "HEAVY_RAIN",
        severity: day.precipitation_sum_mm >= 40 ? "HIGH" : "MEDIUM",
        title: tomato ? "Heavy rain risk for tomato" : "Heavy rain risk",
        description: `Open-Meteo forecasts ${Math.round(day.precipitation_sum_mm)} mm of rain for ${day.date}. This is a weather hazard notice, not a diagnosis.`,
        precautions: [
          "Check field drainage and avoid walking on waterlogged soil.",
          "Inspect plants for damage and delay field work during heavy rain.",
        ],
        forecastTime,
        expiresAt,
        dedupeKey: `${options.areaLabel}|${cropName}|HEAVY_RAIN|${day.date}`,
      });
    }

    if (day.temp_max_c !== null && day.temp_max_c >= (tomato ? 33 : 35)) {
      rules.push({
        type: "HEAT",
        severity: day.temp_max_c >= (tomato ? 38 : 40) ? "HIGH" : "MEDIUM",
        title: tomato ? "High heat risk for tomato" : "High heat risk",
        description: `Open-Meteo forecasts a maximum temperature of ${Math.round(day.temp_max_c)} C for ${day.date}.`,
        precautions: [
          "Protect field workers from heat and provide drinking water.",
          "Avoid midday field work and ask a JTA before changing crop care.",
        ],
        forecastTime,
        expiresAt,
        dedupeKey: `${options.areaLabel}|${cropName}|HEAT|${day.date}`,
      });
    }

    if (day.wind_speed_max_kmh !== null && day.wind_speed_max_kmh >= 45) {
      rules.push({
        type: "STRONG_WIND",
        severity: day.wind_speed_max_kmh >= 60 ? "HIGH" : "MEDIUM",
        title: "Storm / strong wind risk",
        description: `Open-Meteo forecasts gust-supporting winds up to ${Math.round(day.wind_speed_max_kmh)} km/h for ${day.date}.`,
        precautions: [
          "Secure loose materials and avoid work near unstable structures.",
          "Delay spraying or handling pesticides until conditions are safe.",
        ],
        forecastTime,
        expiresAt,
        dedupeKey: `${options.areaLabel}|${cropName}|STRONG_WIND|${day.date}`,
      });
    }

    if (weather.hourly_forecast) {
      const hourlyValues = weather.hourly_forecast.filter(
        (hour) => hour.time.startsWith(day.date) &&
          hour.relative_humidity_pct !== null
      );
      if (
        day.temp_max_c !== null &&
        day.temp_max_c >= 22 &&
        day.temp_max_c <= 32 &&
        hourlyValues.length > 0
      ) {
        const averageHumidity =
          hourlyValues.reduce(
            (sum, hour) => sum + (hour.relative_humidity_pct ?? 0),
            0
          ) / hourlyValues.length;
        if (averageHumidity >= 80) {
          rules.push({
            type: "INSECT_PRESSURE",
            severity: "LOW",
            title: "Insect activity monitoring watch",
            description: `Open-Meteo forecasts warm, humid conditions around ${day.date}. This may support insect activity, but it is not evidence of an insect attack.`,
            precautions: [
              "Inspect the underside of leaves and growing points.",
              "Record the date and crop stage, and ask a JTA if insects or damage are found.",
            ],
            forecastTime,
            expiresAt,
            dedupeKey: `${options.areaLabel}|${cropName}|INSECT_PRESSURE|${day.date}`,
          });
        }
      }
    }
  }

  if (tomato && weather.current.relative_humidity_pct !== null) {
    const humidity = weather.current.relative_humidity_pct;
    if (humidity >= 90) {
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();
      const forecastTime = weather.current.observed_at;
      rules.push({
        type: "HIGH_HUMIDITY",
        severity: "LOW",
        title: "High humidity observation for tomato",
        description: `Open-Meteo reports ${Math.round(humidity)}% relative humidity. High humidity can increase moisture-related disease pressure, but is not a diagnosis.`,
        precautions: [
          "Improve airflow around plants where practical.",
          "Inspect leaves with the JTA or adviser before applying any product.",
        ],
        forecastTime,
        expiresAt,
        dedupeKey: `${options.areaLabel}|${cropName}|HIGH_HUMIDITY|${new Date(forecastTime).toISOString().slice(0, 10)}`,
      });
    }
  }

  return rules;
}
