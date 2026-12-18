import { describe, expect, it } from "vitest";
import { evaluateWeatherRisks } from "./weather-risk-engine";
import type { WeatherContextData } from "@/types/context";

const baseWeather = (
  overrides: Partial<WeatherContextData["daily_forecast"][number]> = {}
): WeatherContextData =>
  ({
    current: {
      temperature_c: 31,
      relative_humidity_pct: 92,
      precipitation_mm: 0,
      observed_at: "2026-12-18T10:00:00.000Z",
    },
    hourly_forecast: null,
    daily_forecast: [
      {
        date: "2026-12-19",
        temp_max_c: 34,
        temp_min_c: 18,
        precipitation_sum_mm: 28,
        wind_speed_max_kmh: 48,
        ...overrides,
      },
    ],
  }) satisfies WeatherContextData;

describe("evaluateWeatherRisks", () => {
  it("returns deterministic tomato rainfall, heat, wind and humidity risks", () => {
    const risks = evaluateWeatherRisks(baseWeather(), {
      cropName: "Tomato",
      areaLabel: "Bharatpur, Chitwan",
      now: new Date("2026-12-18T10:00:00.000Z"),
    });

    expect(risks.map((risk) => risk.type)).toEqual([
      "HEAVY_RAIN",
      "HEAT",
      "STRONG_WIND",
      "HIGH_HUMIDITY",
    ]);
    expect(risks[0].dedupeKey).toBe(
      "Bharatpur, Chitwan|Tomato|HEAVY_RAIN|2026-12-19"
    );
  });

  it("does not return risk when forecast values stay below thresholds", () => {
    const weather = baseWeather({
      temp_max_c: 30,
      precipitation_sum_mm: 4,
      wind_speed_max_kmh: 20,
    });
    weather.current.relative_humidity_pct = 70;
    const risks = evaluateWeatherRisks(
      weather,
      {
        cropName: "Tomato",
        areaLabel: "Bharatpur, Chitwan",
        now: new Date("2026-12-18T10:00:00.000Z"),
      },
    );

    expect(risks).toEqual([]);
  });

  it("adds an insect activity monitoring watch for future warm humid conditions", () => {
    const weather = baseWeather({
      temp_max_c: 28,
      precipitation_sum_mm: 3,
      wind_speed_max_kmh: 20,
    });
    weather.current.relative_humidity_pct = 70;
    weather.hourly_forecast = [
      { time: "2026-12-19T06:00", relative_humidity_pct: 85 },
      { time: "2026-12-19T12:00", relative_humidity_pct: 82 },
    ];

    const risks = evaluateWeatherRisks(weather, {
      cropName: "Tomato",
      areaLabel: "Bharatpur, Chitwan",
      now: new Date("2026-12-18T10:00:00.000Z"),
    });

    expect(risks.map((risk) => risk.type)).toContain("INSECT_PRESSURE");
  });
});
