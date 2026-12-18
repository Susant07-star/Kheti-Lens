import { afterEach, describe, expect, it, vi } from "vitest";
import {
  fetchSeasonalAlertsContext,
  SEASONAL_ALERTS_SOURCE,
} from "@/lib/server/seasonal-alerts";
import type { ConfirmedArea } from "@/types/context";
import { POST } from "./route";

const SAMPLE_GEMINI_GROUNDED_RESPONSE = {
  modelVersion: "gemini-2.5-flash",
  candidates: [
    {
      content: {
        parts: [
          {
            text: "```json\n" +
              JSON.stringify({
                alerts: [
                  {
                    title: "Late Blight Advisory for Winter Tomato",
                    summary:
                      "Foggy morning humidity increases late blight risk in mid-hill and inner-terai tomato plots; monitor lower leaves closely.",
                    citation_url: "https://pqpmc.gov.np/advisories/tomato-blight",
                    citation_title: "Plant Quarantine and Pesticide Management Centre",
                    published_or_retrieved_at: "2026-12-10",
                    crop_scope: "Tomato",
                    geographic_scope: "Bagmati Province / Chitwan",
                  },
                  {
                    title: "Unbacked Secondary Blog Note",
                    summary: "General winter vegetable care note.",
                    citation_url: "https://unverified-example.org/post",
                    citation_title: "Unverified Blog",
                    published_or_retrieved_at: "2026-12-01",
                    crop_scope: "Vegetables",
                    geographic_scope: "Nepal",
                  },
                ],
              }) +
              "\n```",
          },
        ],
      },
      groundingMetadata: {
        groundingChunks: [
          {
            web: {
              uri: "https://vertexaisearch.cloud.google.com/grounding-api-redirect/abc123",
              title: "pqpmc.gov.np",
            },
          },
        ],
      },
    },
  ],
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("fetchSeasonalAlertsContext", () => {
  const fixedNow = () => new Date("2026-12-17T12:15:00.000Z");

  it("rotates to the next API key on the SAME model when key-1 hits HTTP 429, and never sends GPS coordinates", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ error: { code: 429, message: "Rate limit" } }),
          { status: 429 }
        )
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify(SAMPLE_GEMINI_GROUNDED_RESPONSE), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
      );

    const gpsArea: ConfirmedArea = {
      mode: "precise_gps",
      coordinates: { latitude: 27.6833, longitude: 84.4333 },
      district: "Chitwan",
      municipality: "Bharatpur",
      confirmed_at: "2026-12-17T12:10:00.000Z",
      consent_for_nearby_5km_query: true,
    };

    const envelope = await fetchSeasonalAlertsContext(gpsArea, "Tomato", {
      fetchImpl: fetchMock,
      now: fixedNow,
      env: {
        GEMINI_API_KEYS: "key-alpha,key-beta",
        GEMINI_TRIAGE_PRIMARY_MODEL: "gemini-4-hydrogen",
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url1, init1] = fetchMock.mock.calls[0];
    const [url2, init2] = fetchMock.mock.calls[1];

    // Both calls target the primary search-grounding model before stepping down models.
    expect(url1).toContain("/models/gemini-2.5-flash:generateContent");
    expect(url2).toContain("/models/gemini-2.5-flash:generateContent");
    expect(url1).not.toContain("key-alpha");
    expect((init1?.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "key-alpha"
    );
    expect((init2?.headers as Record<string, string>)["x-goog-api-key"]).toBe(
      "key-beta"
    );

    // Ensure exact GPS coordinates were NOT leaked into the Google Search prompt.
    const sentBody = JSON.parse(init2?.body as string);
    const promptText = sentBody.contents[0].parts[0].text as string;
    expect(promptText).toContain("Bharatpur, Chitwan District, Nepal");
    expect(promptText).not.toContain("27.6833");
    expect(promptText).not.toContain("84.4333");
    expect(sentBody.tools).toEqual([{ google_search: {} }]);

    expect(envelope).toEqual({
      source: SEASONAL_ALERTS_SOURCE,
      retrieved_at: "2026-12-17T12:15:00.000Z",
      valid_time: "2026-12-17T12:15:00.000Z",
      geographic_resolution: "municipality",
      status: "available",
      data: {
        model_used: "gemini-2.5-flash",
        alerts: [
          {
            title: "Late Blight Advisory for Winter Tomato",
            summary:
              "Foggy morning humidity increases late blight risk in mid-hill and inner-terai tomato plots; monitor lower leaves closely.",
            citation_url: "https://pqpmc.gov.np/advisories/tomato-blight",
            citation_title:
              "Plant Quarantine and Pesticide Management Centre",
            published_or_retrieved_at: "2026-12-10",
            crop_scope: "Tomato",
            geographic_scope: "Bagmati Province / Chitwan",
            grounding_status: "grounded",
          },
          {
            title: "Unbacked Secondary Blog Note",
            summary: "General winter vegetable care note.",
            citation_url: "https://unverified-example.org/post",
            citation_title: "Unverified Blog",
            published_or_retrieved_at: "2026-12-01",
            crop_scope: "Vegetables",
            geographic_scope: "Nepal",
            grounding_status: "unverified",
          },
        ],
      },
    });
  });

  it("steps down the fallback model chain (2.5-flash -> 4-hydrogen -> 3.8-flash) and records actual model_used", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      // gemini-2.5-flash -> 404 on new account key
      .mockResolvedValueOnce(new Response("Not Found", { status: 404 }))
      // gemini-4-hydrogen -> 503 high demand
      .mockResolvedValueOnce(new Response("Overloaded", { status: 503 }))
      // gemini-3.8-flash -> 200 with empty alerts list
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            modelVersion: "gemini-3.8-flash",
            candidates: [
              {
                content: {
                  parts: [{ text: '{"alerts": []}' }],
                },
                groundingMetadata: { groundingChunks: [] },
              },
            ],
          }),
          { status: 200 }
        )
      );

    const manualArea: ConfirmedArea = {
      mode: "manual_locality",
      district: "Kavrepalanchok",
      municipality: "Panchkhal Municipality",
      ward: "Ward 4",
      confirmed_at: "2026-12-17T12:10:00.000Z",
    };

    const envelope = await fetchSeasonalAlertsContext(manualArea, "Tomato", {
      fetchImpl: fetchMock,
      now: fixedNow,
      env: {
        GEMINI_API_KEYS: "single-key",
        GEMINI_TRIAGE_PRIMARY_MODEL: "gemini-4-hydrogen",
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[0][0]).toContain("gemini-2.5-flash");
    expect(fetchMock.mock.calls[1][0]).toContain("gemini-4-hydrogen");
    expect(fetchMock.mock.calls[2][0]).toContain("gemini-3.8-flash");

    expect(envelope.status).toBe("no_verified_report");
    expect(envelope.data).toEqual({
      model_used: "gemini-3.8-flash",
      alerts: [],
    });
  });

  it("returns explicit unavailable state for visual-only mode, GPS without locality, or exhausted Search quota without leaking keys", async () => {
    const fetchMock = vi.fn<typeof fetch>();

    const visualOnly = await fetchSeasonalAlertsContext(
      { mode: "none" },
      "Tomato",
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: { GEMINI_API_KEYS: "secret-key-xyz" },
      }
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(visualOnly.status).toBe("unavailable");
    expect(visualOnly.geographic_resolution).toBe("none");

    const gpsWithoutDistrict: ConfirmedArea = {
      mode: "precise_gps",
      coordinates: { latitude: 27.7, longitude: 85.3 },
      confirmed_at: "2026-12-17T12:10:00.000Z",
      consent_for_nearby_5km_query: false,
    };
    const noLocalityResult = await fetchSeasonalAlertsContext(
      gpsWithoutDistrict,
      "Tomato",
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: { GEMINI_API_KEYS: "secret-key-xyz" },
      }
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(noLocalityResult.status).toBe("unavailable");

    const all429Fetch = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => new Response("Quota exceeded", { status: 429 }));
    const quotaExhausted = await fetchSeasonalAlertsContext(
      {
        mode: "manual_locality",
        district: "Bardiya",
        municipality: "Rajapur",
        confirmed_at: "2026-12-17T12:10:00.000Z",
      },
      "Tomato",
      {
        fetchImpl: all429Fetch,
        now: fixedNow,
        env: { GEMINI_API_KEYS: "secret-key-1,secret-key-2" },
      }
    );
    // 5 models in search chain * 2 keys = 10 attempts
    expect(all429Fetch).toHaveBeenCalledTimes(10);
    expect(quotaExhausted.status).toBe("unavailable");
    expect(quotaExhausted.data).toBeNull();
    expect(quotaExhausted.error_message).toContain("HTTP 429");
    expect(quotaExhausted.error_message).not.toContain("secret-key");
  });
});

describe("POST /api/research/alerts", () => {
  it("rejects invalid JSON or non-string crop with HTTP 400", async () => {
    const badJson = await POST(
      new Request("http://localhost/api/research/alerts", {
        method: "POST",
        body: "{bad",
      })
    );
    expect(badJson.status).toBe(400);
    expect(badJson.headers.get("Cache-Control")).toBe("no-store");

    const badCrop = await POST(
      new Request("http://localhost/api/research/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: {
            mode: "manual_locality",
            district: "Chitwan",
            municipality: "Bharatpur",
            confirmed_at: "2026-12-17T12:10:00.000Z",
          },
          crop: 12345,
        }),
      })
    );
    expect(badCrop.status).toBe(400);
    expect(await badCrop.json()).toMatchObject({ code: "INVALID_CROP_FIELD" });
  });

  it("requires the farmer's crop instead of silently searching for a pilot crop", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "test-key-1");
    vi.stubEnv("GEMINI_TRIAGE_PRIMARY_MODEL", "gemini-4-hydrogen");

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify(SAMPLE_GEMINI_GROUNDED_RESPONSE), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );

    const response = await POST(
      new Request("http://localhost/api/research/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: {
            mode: "manual_locality",
            district: "Chitwan",
            municipality: "Bharatpur",
            confirmed_at: "2026-12-17T12:10:00.000Z",
          },
        }),
      })
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const payload = await response.json();
    expect(payload.code).toBe("CROP_REQUIRED");

    const validResponse = await POST(
      new Request("http://localhost/api/research/alerts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: {
            mode: "manual_locality",
            district: "Chitwan",
            municipality: "Bharatpur",
            confirmed_at: "2026-12-17T12:10:00.000Z",
          },
          crop: "Potato",
        }),
      })
    );
    expect(validResponse.status).toBe(200);
    expect(validResponse.headers.get("Cache-Control")).toBe("no-store");
    const validPayload = await validResponse.json();
    expect(validPayload.status).toBe("available");
    expect(validPayload.data.model_used).toBe("gemini-2.5-flash");
    expect(validPayload.data.alerts).toHaveLength(2);
    expect(validPayload.data.alerts[0].grounding_status).toBe("grounded");
  });
});
