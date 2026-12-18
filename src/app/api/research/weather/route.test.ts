import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchOpenMeteoWeatherContext,
  OPEN_METEO_APPROXIMATE_LOCALITY_SOURCE,
  OPEN_METEO_MODEL_SOURCE,
} from "@/lib/server/open-meteo";
import type { ConfirmedArea } from "@/types/context";
import { POST } from "./route";

const SAMPLE_FORECAST_DATES = [
  "2026-12-17",
  "2026-12-18",
  "2026-12-19",
  "2026-12-20",
  "2026-12-21",
  "2026-12-22",
  "2026-12-23",
  "2026-12-24",
  "2026-12-25",
  "2026-12-26",
  "2026-12-27",
  "2026-12-28",
  "2026-12-29",
  "2026-12-30",
];

const SAMPLE_OPEN_METEO_RESPONSE = {
  latitude: 27.6875,
  longitude: 84.4375,
  elevation: 205.0,
  current: {
    time: "2026-12-17T15:30",
    temperature_2m: 22.4,
    relative_humidity_2m: 67,
    precipitation: 0.0,
  },
  daily: {
    time: SAMPLE_FORECAST_DATES,
    temperature_2m_max: [
      24.1, 23.8, 22.9, 23.0, 23.5, 24.0, 23.7, 23.9, 24.2, 24.5, 24.1, 23.8,
      23.6, 23.4,
    ],
    temperature_2m_min: [
      11.5, 11.0, 10.8, 10.4, 10.9, 11.2, 11.1, 11.3, 11.4, 11.5, 11.1, 10.9,
      10.8, 10.7,
    ],
    precipitation_sum: [
      0.0, 0.2, 1.4, 0.0, 0.0, 0.0, 0.0, 0.1, 0.0, 0.0, 0.3, 0.0, 0.0, 0.0,
    ],
    wind_speed_10m_max: [
      11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24,
    ],
  },
  hourly: {
    time: SAMPLE_FORECAST_DATES.flatMap((date) =>
      Array.from(
        { length: 24 },
        (_, hour) => `${date}T${String(hour).padStart(2, "0")}:00`
      )
    ),
    relative_humidity_2m: Array.from(
      { length: 14 * 24 },
      (_, index) => 55 + (index % 24)
    ),
  },
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("fetchOpenMeteoWeatherContext", () => {
  const fixedNow = () => new Date("2026-12-17T09:50:00.000Z");

  it("normalizes current weather and 14-day forecast for precise_gps without exposing elevation telemetry", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(SAMPLE_OPEN_METEO_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const area: ConfirmedArea = {
      mode: "precise_gps",
      coordinates: {
        latitude: 27.6833,
        longitude: 84.4333,
      },
      district: "Chitwan",
      municipality: "Bharatpur",
      confirmed_at: "2026-12-17T09:49:00.000Z",
      consent_for_nearby_5km_query: true,
    };

    const envelope = await fetchOpenMeteoWeatherContext(area, {
      fetchImpl: fetchMock,
      now: fixedNow,
      env: {},
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const requestedUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(requestedUrl.origin + requestedUrl.pathname).toBe(
      "https://api.open-meteo.com/v1/forecast"
    );
    expect(requestedUrl.searchParams.get("latitude")).toBe("27.6833");
    expect(requestedUrl.searchParams.get("longitude")).toBe("84.4333");
    expect(requestedUrl.searchParams.get("forecast_days")).toBe("14");
    expect(requestedUrl.searchParams.get("current")).toBe(
      "temperature_2m,relative_humidity_2m,precipitation"
    );
    expect(requestedUrl.searchParams.get("daily")).toBe(
      "temperature_2m_max,temperature_2m_min,precipitation_sum,wind_speed_10m_max"
    );
    expect(requestedUrl.searchParams.get("hourly")).toBe(
      "relative_humidity_2m"
    );
    expect(requestedUrl.searchParams.get("wind_speed_unit")).toBe("kmh");

    expect(envelope).toEqual({
      source: OPEN_METEO_MODEL_SOURCE,
      retrieved_at: "2026-12-17T09:50:00.000Z",
      valid_time: "2026-12-17T15:30",
      geographic_resolution: "area_model_grid",
      status: "available",
      data: {
        current: {
          temperature_c: 22.4,
          relative_humidity_pct: 67,
          precipitation_mm: 0,
          observed_at: "2026-12-17T15:30",
        },
        daily_forecast: [
          {
            date: "2026-12-17",
            temp_max_c: 24.1,
            temp_min_c: 11.5,
            precipitation_sum_mm: 0,
            wind_speed_max_kmh: 11,
          },
          {
            date: "2026-12-18",
            temp_max_c: 23.8,
            temp_min_c: 11,
            precipitation_sum_mm: 0.2,
            wind_speed_max_kmh: 12,
          },
          {
            date: "2026-12-19",
            temp_max_c: 22.9,
            temp_min_c: 10.8,
            precipitation_sum_mm: 1.4,
            wind_speed_max_kmh: 13,
          },
          {
            date: "2026-12-20",
            temp_max_c: 23,
            temp_min_c: 10.4,
            precipitation_sum_mm: 0,
            wind_speed_max_kmh: 14,
          },
          {
            date: "2026-12-21",
            temp_max_c: 23.5,
            temp_min_c: 10.9,
            precipitation_sum_mm: 0,
            wind_speed_max_kmh: 15,
          },
          {
            date: "2026-12-22",
            temp_max_c: 24,
            temp_min_c: 11.2,
            precipitation_sum_mm: 0,
            wind_speed_max_kmh: 16,
          },
          {
            date: "2026-12-23",
            temp_max_c: 23.7,
            temp_min_c: 11.1,
            precipitation_sum_mm: 0,
            wind_speed_max_kmh: 17,
          },
          {
            date: "2026-12-24",
            temp_max_c: 23.9,
            temp_min_c: 11.3,
            precipitation_sum_mm: 0.1,
            wind_speed_max_kmh: 18,
          },
          {
            date: "2026-12-25",
            temp_max_c: 24.2,
            temp_min_c: 11.4,
            precipitation_sum_mm: 0,
            wind_speed_max_kmh: 19,
          },
          {
            date: "2026-12-26",
            temp_max_c: 24.5,
            temp_min_c: 11.5,
            precipitation_sum_mm: 0,
            wind_speed_max_kmh: 20,
          },
          {
            date: "2026-12-27",
            temp_max_c: 24.1,
            temp_min_c: 11.1,
            precipitation_sum_mm: 0.3,
            wind_speed_max_kmh: 21,
          },
          {
            date: "2026-12-28",
            temp_max_c: 23.8,
            temp_min_c: 10.9,
            precipitation_sum_mm: 0,
            wind_speed_max_kmh: 22,
          },
          {
            date: "2026-12-29",
            temp_max_c: 23.6,
            temp_min_c: 10.8,
            precipitation_sum_mm: 0,
            wind_speed_max_kmh: 23,
          },
          {
            date: "2026-12-30",
            temp_max_c: 23.4,
            temp_min_c: 10.7,
            precipitation_sum_mm: 0,
            wind_speed_max_kmh: 24,
          },
        ],
        hourly_forecast: expect.any(Array),
      },
    });
    expect(envelope.data?.hourly_forecast).toHaveLength(14 * 24);
    expect(envelope.data?.hourly_forecast?.slice(0, 2)).toEqual([
      { time: "2026-12-17T00:00", relative_humidity_pct: 55 },
      { time: "2026-12-17T01:00", relative_humidity_pct: 56 },
    ]);
    expect(envelope.data).not.toHaveProperty("elevation");
  });

  it("keeps weather available when optional hazard forecast signals are missing", async () => {
    const { current, daily } = SAMPLE_OPEN_METEO_RESPONSE;
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          current,
          daily: {
            ...daily,
            wind_speed_10m_max: undefined,
          },
        }),
        { status: 200 }
      )
    );

    const envelope = await fetchOpenMeteoWeatherContext(
      {
        mode: "precise_gps",
        coordinates: { latitude: 27.6833, longitude: 84.4333 },
        confirmed_at: "2026-12-17T09:49:00.000Z",
        consent_for_nearby_5km_query: false,
      },
      { fetchImpl: fetchMock, now: fixedNow, env: {} }
    );

    expect(envelope.status).toBe("available");
    expect(envelope.data?.hourly_forecast).toBeNull();
    expect(
      envelope.data?.daily_forecast.every(
        (day) => day.wind_speed_max_kmh === null
      )
    ).toBe(true);
  });

  it("uses approximate locality source label for manual_locality with representative_point", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify(SAMPLE_OPEN_METEO_RESPONSE), {
        status: 200,
      })
    );

    const area: ConfirmedArea = {
      mode: "manual_locality",
      district: "Bardiya",
      municipality: "Rajapur",
      ward: "9",
      representative_point: {
        latitude: 28.434,
        longitude: 81.095,
        source: "Nepal administrative locality reference table",
        is_approximate: true,
      },
      confirmed_at: "2026-12-17T09:49:00.000Z",
    };

    const envelope = await fetchOpenMeteoWeatherContext(area, {
      fetchImpl: fetchMock,
      now: fixedNow,
      env: {},
    });

    expect(envelope.status).toBe("available");
    expect(envelope.source).toBe(OPEN_METEO_APPROXIMATE_LOCALITY_SOURCE);
    expect(envelope.geographic_resolution).toBe("area_model_grid");
  });

  it("returns unavailable without calling Open-Meteo when manual_locality lacks representative coordinates or mode is none", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const manualWithoutCoords: ConfirmedArea = {
      mode: "manual_locality",
      district: "Kaski",
      municipality: "Pokhara",
      ward: "16",
      confirmed_at: "2026-12-17T09:49:00.000Z",
    };

    const manualResult = await fetchOpenMeteoWeatherContext(
      manualWithoutCoords,
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: {},
      }
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(manualResult.status).toBe("unavailable");
    expect(manualResult.geographic_resolution).toBe("ward");
    expect(manualResult.data).toBeNull();

    const visualOnlyResult = await fetchOpenMeteoWeatherContext(
      { mode: "none" },
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: {},
      }
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(visualOnlyResult).toMatchObject({
      status: "unavailable",
      geographic_resolution: "none",
      retrieved_at: null,
      valid_time: null,
      data: null,
    });
  });

  it("returns explicit unavailable state without leaking coordinates on upstream HTTP, timeout, or schema failure", async () => {
    const area: ConfirmedArea = {
      mode: "precise_gps",
      coordinates: {
        latitude: 27.7172,
        longitude: 85.324,
      },
      confirmed_at: "2026-12-17T09:49:00.000Z",
      consent_for_nearby_5km_query: false,
    };

    const httpErrorFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("Service Unavailable", { status: 503 }));
    const httpErrorResult = await fetchOpenMeteoWeatherContext(area, {
      fetchImpl: httpErrorFetch,
      now: fixedNow,
      env: {},
    });
    expect(httpErrorResult.status).toBe("unavailable");
    expect(httpErrorResult.data).toBeNull();
    expect(httpErrorResult.error_message).toContain("HTTP 503");

    const timeoutError = new Error(
      "Timed out fetching https://api.open-meteo.com/v1/forecast?latitude=27.7172&longitude=85.324"
    );
    timeoutError.name = "TimeoutError";
    const timeoutFetch = vi.fn<typeof fetch>().mockRejectedValue(timeoutError);
    const timeoutResult = await fetchOpenMeteoWeatherContext(area, {
      fetchImpl: timeoutFetch,
      now: fixedNow,
      env: {},
    });
    expect(timeoutResult.status).toBe("unavailable");
    expect(timeoutResult.data).toBeNull();
    expect(timeoutResult.error_message).toBe(
      "Open-Meteo weather request timed out."
    );
    expect(timeoutResult.error_message).not.toContain("27.7172");

    const malformedFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          current: { time: "2026-12-17T15:30", temperature_2m: 20 },
          daily: { time: ["2026-12-17"], temperature_2m_max: [] },
        }),
        { status: 200 }
      )
    );
    const malformedResult = await fetchOpenMeteoWeatherContext(area, {
      fetchImpl: malformedFetch,
      now: fixedNow,
      env: {},
    });
    expect(malformedResult.status).toBe("unavailable");
    expect(malformedResult.data).toBeNull();
  });
});

describe("POST /api/research/weather", () => {
  it("rejects malformed JSON, out-of-range coordinates, and non-approximate manual representative points with HTTP 400", async () => {
    const badJsonRes = await POST(
      new Request("http://localhost/api/research/weather", {
        method: "POST",
        body: "{not-json",
      })
    );
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.headers.get("Cache-Control")).toBe("no-store");
    expect(await badJsonRes.json()).toMatchObject({ code: "INVALID_JSON" });

    const outOfRangeRes = await POST(
      new Request("http://localhost/api/research/weather", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: {
            mode: "precise_gps",
            coordinates: { latitude: 105, longitude: 85.3 },
            confirmed_at: "2026-12-17T09:49:00.000Z",
            consent_for_nearby_5km_query: false,
          },
        }),
      })
    );
    expect(outOfRangeRes.status).toBe(400);
    expect(await outOfRangeRes.json()).toMatchObject({
      code: "OUT_OF_RANGE_COORDINATES",
    });

    const nonApproxManualRes = await POST(
      new Request("http://localhost/api/research/weather", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: {
            mode: "manual_locality",
            district: "Bardiya",
            municipality: "Rajapur",
            representative_point: {
              latitude: 28.434,
              longitude: 81.095,
              source: "Locality lookup",
              is_approximate: false,
            },
            confirmed_at: "2026-12-17T09:49:00.000Z",
          },
        }),
      })
    );
    expect(nonApproxManualRes.status).toBe(400);
    expect(await nonApproxManualRes.json()).toMatchObject({
      code: "REPRESENTATIVE_POINT_MUST_BE_APPROXIMATE",
    });
  });

  it("returns 200 with normalized weather envelope and no-store header for valid requests", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(SAMPLE_OPEN_METEO_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const response = await POST(
      new Request("http://localhost/api/research/weather", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: {
            mode: "precise_gps",
            coordinates: { latitude: 27.6833, longitude: 84.4333 },
            confirmed_at: "2026-12-17T09:49:00.000Z",
            consent_for_nearby_5km_query: true,
          },
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const payload = await response.json();
    expect(payload.status).toBe("available");
    expect(payload.geographic_resolution).toBe("area_model_grid");
    expect(payload.data.daily_forecast).toHaveLength(14);
  });
});
