import { getOpenMeteoBaseUrl, ServerEnvError } from "@/lib/server/env";
import type {
  ApproximateRepresentativePoint,
  ConfirmedArea,
  ContextEnvelope,
  DailyWeatherForecastItem,
  GeographicResolution,
  HourlyWeatherForecastItem,
  ManualLocalityArea,
  PreciseGpsArea,
  WeatherContextData,
} from "@/types/context";

const DEFAULT_TIMEOUT_MS = 8_000;

export const OPEN_METEO_MODEL_SOURCE =
  "Open-Meteo Forecast API (gridded weather model estimate; not on-farm sensor telemetry)";

export const OPEN_METEO_APPROXIMATE_LOCALITY_SOURCE =
  "Open-Meteo Forecast API (gridded model estimate for approximate locality representative point; not on-farm sensor telemetry)";

export class WeatherRequestValidationError extends Error {
  public readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = "WeatherRequestValidationError";
    this.code = code;
  }
}

export interface OpenMeteoFetchOptions {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  timeoutMs?: number;
  env?: Record<string, string | undefined>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidLatitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -90 && value <= 90;
}

function isValidLongitude(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= -180 && value <= 180;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function parseOptionalString(
  value: unknown,
  fieldName: string
): string | undefined {
  if (value === undefined) {
    return undefined;
  }
  if (typeof value !== "string") {
    throw new WeatherRequestValidationError(
      "INVALID_FIELD_TYPE",
      `${fieldName} must be a string when provided.`
    );
  }
  return value.trim();
}

function parsePreciseGpsArea(rawArea: Record<string, unknown>): PreciseGpsArea {
  if (!isRecord(rawArea.coordinates)) {
    throw new WeatherRequestValidationError(
      "INVALID_COORDINATES",
      "precise_gps area requires a coordinates object."
    );
  }

  const { latitude, longitude } = rawArea.coordinates;
  if (!isValidLatitude(latitude) || !isValidLongitude(longitude)) {
    throw new WeatherRequestValidationError(
      "OUT_OF_RANGE_COORDINATES",
      "coordinates.latitude must be within [-90, 90] and coordinates.longitude within [-180, 180]."
    );
  }

  if (!isNonEmptyString(rawArea.confirmed_at)) {
    throw new WeatherRequestValidationError(
      "MISSING_CONFIRMED_AT",
      "precise_gps area requires a non-empty confirmed_at timestamp."
    );
  }

  if (typeof rawArea.consent_for_nearby_5km_query !== "boolean") {
    throw new WeatherRequestValidationError(
      "INVALID_CONSENT_FLAG",
      "precise_gps area requires a boolean consent_for_nearby_5km_query field."
    );
  }

  return {
    mode: "precise_gps",
    coordinates: {
      latitude,
      longitude,
    },
    district: parseOptionalString(rawArea.district, "area.district"),
    municipality: parseOptionalString(rawArea.municipality, "area.municipality"),
    ward: parseOptionalString(rawArea.ward, "area.ward"),
    confirmed_at: rawArea.confirmed_at.trim(),
    consent_for_nearby_5km_query: rawArea.consent_for_nearby_5km_query,
  };
}

function parseRepresentativePoint(
  rawPoint: unknown
): ApproximateRepresentativePoint | undefined {
  if (rawPoint === undefined) {
    return undefined;
  }

  if (!isRecord(rawPoint)) {
    throw new WeatherRequestValidationError(
      "INVALID_REPRESENTATIVE_POINT",
      "area.representative_point must be an object when provided."
    );
  }

  if (
    !isValidLatitude(rawPoint.latitude) ||
    !isValidLongitude(rawPoint.longitude)
  ) {
    throw new WeatherRequestValidationError(
      "OUT_OF_RANGE_REPRESENTATIVE_POINT",
      "representative_point coordinates must be within valid latitude/longitude bounds."
    );
  }

  if (!isNonEmptyString(rawPoint.source)) {
    throw new WeatherRequestValidationError(
      "MISSING_REPRESENTATIVE_POINT_SOURCE",
      "representative_point.source must be a non-empty string."
    );
  }

  if (rawPoint.is_approximate !== true) {
    throw new WeatherRequestValidationError(
      "REPRESENTATIVE_POINT_MUST_BE_APPROXIMATE",
      "manual_locality representative_point must explicitly set is_approximate to true."
    );
  }

  return {
    latitude: rawPoint.latitude,
    longitude: rawPoint.longitude,
    source: rawPoint.source.trim(),
    is_approximate: true,
  };
}

function parseManualLocalityArea(
  rawArea: Record<string, unknown>
): ManualLocalityArea {
  if (!isNonEmptyString(rawArea.district)) {
    throw new WeatherRequestValidationError(
      "MISSING_DISTRICT",
      "manual_locality area requires a non-empty district."
    );
  }

  if (!isNonEmptyString(rawArea.municipality)) {
    throw new WeatherRequestValidationError(
      "MISSING_MUNICIPALITY",
      "manual_locality area requires a non-empty municipality."
    );
  }

  if (!isNonEmptyString(rawArea.confirmed_at)) {
    throw new WeatherRequestValidationError(
      "MISSING_CONFIRMED_AT",
      "manual_locality area requires a non-empty confirmed_at timestamp."
    );
  }

  let elevation: ManualLocalityArea["elevation_m"];
  if (rawArea.elevation_m !== undefined) {
    if (
      !isRecord(rawArea.elevation_m) ||
      typeof rawArea.elevation_m.value !== "number" ||
      !Number.isFinite(rawArea.elevation_m.value) ||
      !isNonEmptyString(rawArea.elevation_m.source)
    ) {
      throw new WeatherRequestValidationError(
        "INVALID_ELEVATION_METADATA",
        "area.elevation_m must contain a finite numeric value and non-empty source."
      );
    }

    elevation = {
      value: rawArea.elevation_m.value,
      source: rawArea.elevation_m.source.trim(),
    };
  }

  return {
    mode: "manual_locality",
    district: rawArea.district.trim(),
    municipality: rawArea.municipality.trim(),
    ward: parseOptionalString(rawArea.ward, "area.ward"),
    locality_label: parseOptionalString(
      rawArea.locality_label,
      "area.locality_label"
    ),
    representative_point: parseRepresentativePoint(
      rawArea.representative_point
    ),
    elevation_m: elevation,
    confirmed_at: rawArea.confirmed_at.trim(),
  };
}

export function parseWeatherRequestPayload(payload: unknown): ConfirmedArea {
  if (!isRecord(payload) || !isRecord(payload.area)) {
    throw new WeatherRequestValidationError(
      "MISSING_AREA_PAYLOAD",
      "Request body must be a JSON object containing an area field."
    );
  }

  const rawArea = payload.area;
  const mode = rawArea.mode;

  if (mode === "none") {
    return { mode: "none" };
  }

  if (mode === "precise_gps") {
    return parsePreciseGpsArea(rawArea);
  }

  if (mode === "manual_locality") {
    return parseManualLocalityArea(rawArea);
  }

  throw new WeatherRequestValidationError(
    "INVALID_AREA_MODE",
    'area.mode must be one of "precise_gps", "manual_locality", or "none".'
  );
}

function parseNullableNumber(
  value: unknown,
  fieldName: string
): number | null {
  if (value === null) {
    return null;
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    return value;
  }
  throw new Error(`Invalid numeric weather field: ${fieldName}`);
}

function parseNullableNumberArray(
  value: unknown,
  expectedLength: number,
  fieldName: string
): Array<number | null> {
  if (!Array.isArray(value) || value.length !== expectedLength) {
    throw new Error(`Mismatched daily forecast array: ${fieldName}`);
  }
  return value.map((item, idx) =>
    parseNullableNumber(item, `${fieldName}[${idx}]`)
  );
}

function parseOptionalNullableNumberArray(
  value: unknown,
  expectedLength: number,
  fieldName: string
): Array<number | null> | null {
  if (value === undefined) {
    return null;
  }
  return parseNullableNumberArray(value, expectedLength, fieldName);
}

function parseHourlyForecast(
  rawHourly: unknown
): HourlyWeatherForecastItem[] | null {
  if (rawHourly === undefined) {
    return null;
  }
  if (!isRecord(rawHourly)) {
    throw new Error("Open-Meteo hourly forecast is not an object.");
  }

  const times = rawHourly.time;
  const humidities = rawHourly.relative_humidity_2m;
  if (!Array.isArray(times) || !Array.isArray(humidities) || times.length !== humidities.length) {
    throw new Error("Mismatched hourly forecast arrays.");
  }

  return times.map((time, index) => {
    if (!isNonEmptyString(time)) {
      throw new Error(`Invalid hourly forecast time at index ${index}.`);
    }

    const humidity = parseNullableNumber(
      humidities[index],
      `hourly.relative_humidity_2m[${index}]`
    );
    if (humidity !== null && (humidity < 0 || humidity > 100)) {
      throw new Error(
        `Hourly relative humidity is out of range at index ${index}.`
      );
    }

    return {
      time: time.trim(),
      relative_humidity_pct: humidity,
    };
  });
}

export function normalizeOpenMeteoPayload(rawPayload: unknown): WeatherContextData {
  if (!isRecord(rawPayload)) {
    throw new Error("Open-Meteo payload is not a JSON object.");
  }

  if (!isRecord(rawPayload.current) || !isNonEmptyString(rawPayload.current.time)) {
    throw new Error("Open-Meteo payload is missing current weather observations.");
  }

  if (
    !isRecord(rawPayload.daily) ||
    !Array.isArray(rawPayload.daily.time) ||
    rawPayload.daily.time.length === 0
  ) {
    throw new Error("Open-Meteo payload is missing daily forecast dates.");
  }

  const currentTemp = parseNullableNumber(
    rawPayload.current.temperature_2m,
    "current.temperature_2m"
  );
  const currentHumidity = parseNullableNumber(
    rawPayload.current.relative_humidity_2m,
    "current.relative_humidity_2m"
  );
  const currentPrecipitation = parseNullableNumber(
    rawPayload.current.precipitation,
    "current.precipitation"
  );

  const dates = rawPayload.daily.time.map((entry, idx) => {
    if (!isNonEmptyString(entry)) {
      throw new Error(`Invalid forecast date at daily.time[${idx}].`);
    }
    return entry.trim();
  });

  const maxTemps = parseNullableNumberArray(
    rawPayload.daily.temperature_2m_max,
    dates.length,
    "daily.temperature_2m_max"
  );
  const minTemps = parseNullableNumberArray(
    rawPayload.daily.temperature_2m_min,
    dates.length,
    "daily.temperature_2m_min"
  );
  const precipSums = parseNullableNumberArray(
    rawPayload.daily.precipitation_sum,
    dates.length,
    "daily.precipitation_sum"
  );
  const maxWindSpeeds = parseOptionalNullableNumberArray(
    rawPayload.daily.wind_speed_10m_max,
    dates.length,
    "daily.wind_speed_10m_max"
  );
  const hourlyForecast = parseHourlyForecast(rawPayload.hourly);

  const dailyForecast: DailyWeatherForecastItem[] = dates.map((date, idx) => ({
    date,
    temp_max_c: maxTemps[idx],
    temp_min_c: minTemps[idx],
    precipitation_sum_mm: precipSums[idx],
    wind_speed_max_kmh: maxWindSpeeds?.[idx] ?? null,
  }));

  // Note: Open-Meteo root "elevation" is intentionally omitted here; elevation is
  // separately sourced location metadata, not live weather telemetry.
  return {
    current: {
      temperature_c: currentTemp,
      relative_humidity_pct: currentHumidity,
      precipitation_mm: currentPrecipitation,
      observed_at: rawPayload.current.time.trim(),
    },
    daily_forecast: dailyForecast,
    hourly_forecast: hourlyForecast,
  };
}

function getManualAdministrativeResolution(
  area: ManualLocalityArea
): GeographicResolution {
  if (area.ward && area.ward.length > 0) {
    return "ward";
  }
  if (area.municipality.length > 0) {
    return "municipality";
  }
  return "district";
}

function buildUnavailableEnvelope(params: {
  source: string;
  retrievedAt: string | null;
  geographicResolution: GeographicResolution;
  errorMessage: string;
}): ContextEnvelope<WeatherContextData> {
  return {
    source: params.source,
    retrieved_at: params.retrievedAt,
    valid_time: null,
    geographic_resolution: params.geographicResolution,
    status: "unavailable",
    data: null,
    error_message: params.errorMessage,
  };
}

export async function fetchOpenMeteoWeatherContext(
  area: ConfirmedArea,
  options: OpenMeteoFetchOptions = {}
): Promise<ContextEnvelope<WeatherContextData>> {
  const fetchImpl = options.fetchImpl ?? globalThis.fetch;
  const now = options.now ?? (() => new Date());
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;

  if (area.mode === "none") {
    return buildUnavailableEnvelope({
      source: OPEN_METEO_MODEL_SOURCE,
      retrievedAt: null,
      geographicResolution: "none",
      errorMessage:
        "No confirmed growing area provided; running in visual-only mode without localized weather claims.",
    });
  }

  const retrievedAt = now().toISOString();

  if (area.mode === "manual_locality" && !area.representative_point) {
    return buildUnavailableEnvelope({
      source: OPEN_METEO_APPROXIMATE_LOCALITY_SOURCE,
      retrievedAt,
      geographicResolution: getManualAdministrativeResolution(area),
      errorMessage:
        "No sourced approximate representative coordinates are available for the selected locality.",
    });
  }

  const coordinates =
    area.mode === "precise_gps"
      ? area.coordinates
      : area.representative_point!;
  const sourceLabel =
    area.mode === "precise_gps"
      ? OPEN_METEO_MODEL_SOURCE
      : OPEN_METEO_APPROXIMATE_LOCALITY_SOURCE;

  let baseUrl: string;
  try {
    baseUrl = getOpenMeteoBaseUrl(options.env);
  } catch (error) {
    const message =
      error instanceof ServerEnvError
        ? error.message
        : "Weather endpoint configuration is invalid.";
    return buildUnavailableEnvelope({
      source: sourceLabel,
      retrievedAt,
      geographicResolution: "area_model_grid",
      errorMessage: message,
    });
  }

  const requestUrl = new URL(baseUrl);
  requestUrl.searchParams.set("latitude", String(coordinates.latitude));
  requestUrl.searchParams.set("longitude", String(coordinates.longitude));
  requestUrl.searchParams.set(
    "current",
    "temperature_2m,relative_humidity_2m,precipitation"
  );
  requestUrl.searchParams.set(
    "daily",
    "temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max"
  );
  requestUrl.searchParams.set("hourly", "relative_humidity_2m");
  requestUrl.searchParams.set("wind_speed_unit", "kmh");
  requestUrl.searchParams.set("forecast_days", "14");
  requestUrl.searchParams.set("timezone", "auto");

  let response: Response;
  try {
    response = await fetchImpl(requestUrl.toString(), {
      method: "GET",
      headers: {
        Accept: "application/json",
      },
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const isTimeout =
      error instanceof Error &&
      (error.name === "TimeoutError" || error.name === "AbortError");
    return buildUnavailableEnvelope({
      source: sourceLabel,
      retrievedAt,
      geographicResolution: "area_model_grid",
      errorMessage: isTimeout
        ? "Open-Meteo weather request timed out."
        : "Open-Meteo weather service could not be reached.",
    });
  }

  if (!response.ok) {
    return buildUnavailableEnvelope({
      source: sourceLabel,
      retrievedAt,
      geographicResolution: "area_model_grid",
      errorMessage: `Open-Meteo weather service returned HTTP ${response.status}.`,
    });
  }

  let rawBody: unknown;
  try {
    rawBody = await response.json();
  } catch {
    return buildUnavailableEnvelope({
      source: sourceLabel,
      retrievedAt,
      geographicResolution: "area_model_grid",
      errorMessage: "Open-Meteo returned an invalid JSON response.",
    });
  }

  try {
    const weatherData = normalizeOpenMeteoPayload(rawBody);
    return {
      source: sourceLabel,
      retrieved_at: retrievedAt,
      valid_time: weatherData.current.observed_at,
      geographic_resolution: "area_model_grid",
      status: "available",
      data: weatherData,
    };
  } catch {
    return buildUnavailableEnvelope({
      source: sourceLabel,
      retrievedAt,
      geographicResolution: "area_model_grid",
      errorMessage:
        "Open-Meteo response did not match the expected weather forecast schema.",
    });
  }
}
