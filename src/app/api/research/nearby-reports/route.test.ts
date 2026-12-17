import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchNearbyOutbreaksContext,
  POSTGIS_NEARBY_REPORTS_SOURCE,
} from "@/lib/server/nearby-reports";
import type { ConfirmedArea } from "@/types/context";
import { POST } from "./route";

const TEST_SUPABASE_ENV = {
  NEXT_PUBLIC_SUPABASE_URL: "https://example-project.supabase.co",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-public-key",
  SUPABASE_SERVICE_ROLE_KEY: "service-role-secret-key",
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe("fetchNearbyOutbreaksContext", () => {
  const fixedNow = () => new Date("2026-12-17T10:30:00.000Z");

  it("executes a 5 km / 14-day PostGIS aggregate query ONLY when precise_gps has separate 5 km consent", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            report_count: 3,
            has_demo_data: false,
            latest_reported_at: "2026-12-16T08:15:00.000Z",
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const area: ConfirmedArea = {
      mode: "precise_gps",
      coordinates: { latitude: 27.6833, longitude: 84.4333 },
      district: "Chitwan",
      municipality: "Bharatpur",
      confirmed_at: "2026-12-17T10:29:00.000Z",
      consent_for_nearby_5km_query: true,
    };

    const envelope = await fetchNearbyOutbreaksContext(area, {
      fetchImpl: fetchMock,
      now: fixedNow,
      env: TEST_SUPABASE_ENV,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe(
      "https://example-project.supabase.co/rest/v1/rpc/get_nearby_outbreaks"
    );
    expect(JSON.parse(init?.body as string)).toEqual({
      p_query_mode: "consented_5km_radius",
      p_latitude: 27.6833,
      p_longitude: 84.4333,
      p_radius_m: 5000,
      p_window_days: 14,
    });

    expect(envelope).toEqual({
      source: POSTGIS_NEARBY_REPORTS_SOURCE,
      retrieved_at: "2026-12-17T10:30:00.000Z",
      valid_time: "2026-12-16T08:15:00.000Z",
      geographic_resolution: "precise_gps_5km",
      status: "available",
      is_demo_data: undefined,
      data: {
        scope_type: "consented_5km_radius",
        scope_label:
          "Within 5 km of consented precise GPS location (past 14 days)",
        window_days: 14,
        report_count: 3,
        summary_note:
          "3 consented aggregate report(s) recorded over the past 14 days. Nearby reports are regional context, not proof of disease on this farm.",
      },
    });
  });

  it("never sends representative_point coordinates or claims 5 km for manual_locality", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            report_count: 2,
            has_demo_data: true,
            latest_reported_at: "2026-12-15T12:00:00.000Z",
          },
        ]),
        { status: 200 }
      )
    );

    const manualArea: ConfirmedArea = {
      mode: "manual_locality",
      district: "Bardiya",
      municipality: "Rajapur",
      ward: "9",
      representative_point: {
        latitude: 28.434,
        longitude: 81.095,
        source: "Locality reference table",
        is_approximate: true,
      },
      confirmed_at: "2026-12-17T10:29:00.000Z",
    };

    const envelope = await fetchNearbyOutbreaksContext(manualArea, {
      fetchImpl: fetchMock,
      now: fixedNow,
      env: TEST_SUPABASE_ENV,
    });

    const sentBody = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(sentBody).toEqual({
      p_query_mode: "administrative_area",
      p_district: "Bardiya",
      p_municipality: "Rajapur",
      p_ward: "9",
      p_window_days: 14,
    });
    expect(sentBody).not.toHaveProperty("p_latitude");
    expect(sentBody).not.toHaveProperty("p_longitude");

    expect(envelope.status).toBe("available");
    expect(envelope.geographic_resolution).toBe("ward");
    expect(envelope.is_demo_data).toBe(true);
    expect(envelope.data?.scope_type).toBe("administrative_area");
    expect(envelope.data?.scope_label).toContain("not a 5 km farm radius");
    expect(envelope.data?.summary_note).toContain("[DEMO DATA]");
  });

  it("withholds coordinates when precise_gps lacks 5 km consent, falling back to administrative area or unavailable", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            report_count: 0,
            has_demo_data: false,
            latest_reported_at: null,
          },
        ]),
        { status: 200 }
      )
    );

    const gpsNo5kmConsentWithLocality: ConfirmedArea = {
      mode: "precise_gps",
      coordinates: { latitude: 27.7, longitude: 85.3 },
      district: "Kathmandu",
      municipality: "Kirtipur",
      confirmed_at: "2026-12-17T10:29:00.000Z",
      consent_for_nearby_5km_query: false,
    };

    const adminFallback = await fetchNearbyOutbreaksContext(
      gpsNo5kmConsentWithLocality,
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: TEST_SUPABASE_ENV,
      }
    );

    const sentBody = JSON.parse(fetchMock.mock.calls[0][1]?.body as string);
    expect(sentBody.p_query_mode).toBe("administrative_area");
    expect(sentBody).not.toHaveProperty("p_latitude");
    expect(adminFallback.status).toBe("no_verified_report");
    expect(adminFallback.geographic_resolution).toBe("municipality");
    expect(adminFallback.data?.report_count).toBe(0);

    fetchMock.mockClear();

    const gpsNo5kmConsentNoLocality: ConfirmedArea = {
      mode: "precise_gps",
      coordinates: { latitude: 27.7, longitude: 85.3 },
      confirmed_at: "2026-12-17T10:29:00.000Z",
      consent_for_nearby_5km_query: false,
    };

    const unavailableResult = await fetchNearbyOutbreaksContext(
      gpsNo5kmConsentNoLocality,
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: TEST_SUPABASE_ENV,
      }
    );

    expect(fetchMock).not.toHaveBeenCalled();
    expect(unavailableResult.status).toBe("unavailable");
    expect(unavailableResult.data).toBeNull();
  });

  it("returns explicit unavailable state for visual-only mode, missing service_role key, or undeployed 404 RPC", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const visualOnly = await fetchNearbyOutbreaksContext(
      { mode: "none" },
      { fetchImpl: fetchMock, now: fixedNow, env: TEST_SUPABASE_ENV }
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(visualOnly).toMatchObject({
      status: "unavailable",
      geographic_resolution: "none",
      retrieved_at: null,
      data: null,
    });

    const missingServiceRole = await fetchNearbyOutbreaksContext(
      {
        mode: "manual_locality",
        district: "Chitwan",
        municipality: "Bharatpur",
        confirmed_at: "2026-12-17T10:29:00.000Z",
      },
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: {
          NEXT_PUBLIC_SUPABASE_URL: "https://example-project.supabase.co",
          NEXT_PUBLIC_SUPABASE_ANON_KEY: "anon-only",
        },
      }
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(missingServiceRole.status).toBe("unavailable");
    expect(missingServiceRole.data).toBeNull();

    const undeployedRpcFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response("Not Found", { status: 404 }));
    const rpc404 = await fetchNearbyOutbreaksContext(
      {
        mode: "manual_locality",
        district: "Chitwan",
        municipality: "Bharatpur",
        confirmed_at: "2026-12-17T10:29:00.000Z",
      },
      {
        fetchImpl: undeployedRpcFetch,
        now: fixedNow,
        env: TEST_SUPABASE_ENV,
      }
    );
    expect(rpc404.status).toBe("unavailable");
    expect(rpc404.error_message).toContain("get_nearby_outbreaks is not deployed yet");
    expect(rpc404.error_message).not.toContain("service-role-secret-key");
  });
});

describe("POST /api/research/nearby-reports", () => {
  it("returns 400 on invalid JSON or invalid ConfirmedArea payload", async () => {
    const badJson = await POST(
      new Request("http://localhost/api/research/nearby-reports", {
        method: "POST",
        body: "{bad-json",
      })
    );
    expect(badJson.status).toBe(400);
    expect(badJson.headers.get("Cache-Control")).toBe("no-store");

    const invalidMode = await POST(
      new Request("http://localhost/api/research/nearby-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ area: { mode: "unknown" } }),
      })
    );
    expect(invalidMode.status).toBe(400);
  });

  it("returns 200 with normalized nearby reports envelope and no-store header", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", TEST_SUPABASE_ENV.NEXT_PUBLIC_SUPABASE_URL);
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", TEST_SUPABASE_ENV.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", TEST_SUPABASE_ENV.SUPABASE_SERVICE_ROLE_KEY);

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify([
          {
            report_count: 0,
            has_demo_data: false,
            latest_reported_at: null,
          },
        ]),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const response = await POST(
      new Request("http://localhost/api/research/nearby-reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: {
            mode: "manual_locality",
            district: "Bardiya",
            municipality: "Rajapur",
            ward: "9",
            confirmed_at: "2026-12-17T10:29:00.000Z",
          },
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const payload = await response.json();
    expect(payload.status).toBe("no_verified_report");
    expect(payload.geographic_resolution).toBe("ward");
    expect(payload.data.report_count).toBe(0);

    vi.unstubAllEnvs();
  });
});
