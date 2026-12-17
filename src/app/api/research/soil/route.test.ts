import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("POST /api/research/soil", () => {
  it("searches soil information for the selected administrative area and returns sources", async () => {
    vi.stubEnv("TAVILY_API_KEY", "test-tavily-key");

    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({
          answer: "The area includes alluvial and loamy soils.",
          results: [
            {
              title: "Soil survey",
              url: "https://example.gov.np/soil",
              content: "The district has alluvial and loamy soils.",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const response = await POST(
      new Request("http://localhost/api/research/soil", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: {
            mode: "precise_gps",
            coordinates: { latitude: 27.6833, longitude: 84.4333 },
            district: "Chitwan",
            municipality: "Bharatpur",
            confirmed_at: "2026-12-17T14:25:00.000Z",
            consent_for_nearby_5km_query: false,
          },
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");

    const body = await response.json();
    expect(body.location).toBe("Bharatpur, Chitwan, Nepal");
    expect(body.answer).toContain("alluvial and loamy");
    expect(body.sources).toEqual([
      {
        title: "Soil survey",
        url: "https://example.gov.np/soil",
        content: "The district has alluvial and loamy soils.",
      },
    ]);

    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.tavily.com/search");
    const requestBody = JSON.parse(String(init?.body));
    expect(requestBody.api_key).toBe("test-tavily-key");
    expect(requestBody.query).toContain("Bharatpur, Chitwan, Nepal");
    expect(requestBody.query).not.toContain("27.6833");
    expect(requestBody.query).not.toContain("84.4333");
  });

  it("rejects malformed requests and reports a missing server key", async () => {
    const invalidJson = await POST(
      new Request("http://localhost/api/research/soil", {
        method: "POST",
        body: "{invalid",
      })
    );
    expect(invalidJson.status).toBe(400);

    const invalidArea = await POST(
      new Request("http://localhost/api/research/soil", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ area: { mode: "unknown" } }),
      })
    );
    expect(invalidArea.status).toBe(400);

    vi.stubEnv("TAVILY_API_KEY", "");
    const missingKey = await POST(
      new Request("http://localhost/api/research/soil", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          area: {
            mode: "manual_locality",
            district: "Chitwan",
            municipality: "Bharatpur",
            confirmed_at: "2026-12-17T14:25:00.000Z",
          },
        }),
      })
    );
    expect(missingKey.status).toBe(502);
    expect((await missingKey.json()).error).toContain(
      "TAVILY_API_KEY is not configured"
    );
  });
});
