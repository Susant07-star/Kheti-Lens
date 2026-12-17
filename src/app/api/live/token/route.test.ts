import { afterEach, describe, expect, it, vi } from "vitest";
import { provisionLiveEphemeralToken } from "@/lib/server/live-token";
import { POST } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("provisionLiveEphemeralToken", () => {
  const fixedNow = () => new Date("2026-12-17T16:40:00.000Z");

  it("provisions a constrained v1beta ephemeral token without exposing server API keys and omits thinkingLevel", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          name: "auth_tokens/ephemeral-demo-token-123",
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const result = await provisionLiveEphemeralToken(
      {
        language: "ne",
        crop: "Tomato",
        area_label: "Panchkhal Municipality, Kavrepalanchok",
        resumption_handle: "resume-handle-abc",
      },
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: {
          GEMINI_API_KEYS: "super-secret-master-key",
        },
      }
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, init] = fetchMock.mock.calls[0];
    expect(calledUrl).toBe(
      "https://generativelanguage.googleapis.com/v1beta/auth_tokens"
    );
    expect(
      (init?.headers as Record<string, string>)["x-goog-api-key"]
    ).toBe("super-secret-master-key");

    const sentBody = JSON.parse(String(init?.body));
    expect(sentBody.uses).toBe(2);
    expect(sentBody.bidiGenerateContentSetup.model).toBe(
      "models/gemini-4-live"
    );
    expect(sentBody.bidiGenerateContentSetup.generationConfig).toEqual({
      responseModalities: ["AUDIO"],
    });
    expect(sentBody.bidiGenerateContentSetup).not.toHaveProperty(
      "thinkingConfig"
    );
    expect(
      sentBody.bidiGenerateContentSetup.generationConfig
    ).not.toHaveProperty("thinkingLevel");
    expect(
      sentBody.bidiGenerateContentSetup.contextWindowCompression
    ).toEqual({ slidingWindow: {} });
    expect(sentBody.bidiGenerateContentSetup.sessionResumption).toEqual({
      handle: "resume-handle-abc",
    });

    const serializedResult = JSON.stringify(result);
    expect(serializedResult).not.toContain("super-secret-master-key");
    expect(result.model_used).toBe("gemini-4-live");
    expect(result.token).toBe("auth_tokens/ephemeral-demo-token-123");
    expect(result.websocket_url).toContain(
      "BidiGenerateContentConstrained?access_token=auth_tokens%2Fephemeral-demo-token-123"
    );
  });

  it("rotates keys on the same Live model first, then falls back to gemini-3.8-live when primary fails across all keys", async () => {
    const fetchMock = vi
      .fn<typeof fetch>()
      // gemini-4-live key-1 -> 429
      .mockResolvedValueOnce(new Response("Rate limit", { status: 429 }))
      // gemini-4-live key-2 -> 503
      .mockResolvedValueOnce(new Response("Overloaded", { status: 503 }))
      // gemini-3.8-live key-1 -> 200
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ name: "auth_tokens/fallback-live-token" }),
          { status: 200 }
        )
      );

    const result = await provisionLiveEphemeralToken(
      { language: "en" },
      {
        fetchImpl: fetchMock,
        now: fixedNow,
        env: {
          GEMINI_API_KEYS: "key-1,key-2",
        },
      }
    );

    expect(fetchMock).toHaveBeenCalledTimes(3);
    const body1 = JSON.parse(String(fetchMock.mock.calls[0][1]?.body));
    const body2 = JSON.parse(String(fetchMock.mock.calls[1][1]?.body));
    const body3 = JSON.parse(String(fetchMock.mock.calls[2][1]?.body));

    expect(body1.bidiGenerateContentSetup.model).toBe("models/gemini-4-live");
    expect(body2.bidiGenerateContentSetup.model).toBe("models/gemini-4-live");
    expect(body3.bidiGenerateContentSetup.model).toBe("models/gemini-3.8-live");
    expect(result.model_used).toBe("gemini-3.8-live");
  });
});

describe("POST /api/live/token", () => {
  it("returns 400 for invalid JSON or unsupported language, and 503 when server keys are missing", async () => {
    const badJson = await POST(
      new Request("http://localhost/api/live/token", {
        method: "POST",
        body: "{bad",
      })
    );
    expect(badJson.status).toBe(400);
    expect(badJson.headers.get("Cache-Control")).toBe("no-store");

    const badLanguage = await POST(
      new Request("http://localhost/api/live/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: "fr" }),
      })
    );
    expect(badLanguage.status).toBe(400);
    expect(await badLanguage.json()).toMatchObject({
      code: "INVALID_LANGUAGE",
    });

    vi.stubEnv("GEMINI_API_KEYS", "");
    const missingKeys = await POST(
      new Request("http://localhost/api/live/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: "en" }),
      })
    );
    expect(missingKeys.status).toBe(503);
    expect(await missingKeys.json()).toMatchObject({
      code: "MISSING_SERVER_CREDENTIALS",
    });
  });

  it("returns 200 with no-store header and constrained token payload", async () => {
    vi.stubEnv("GEMINI_API_KEYS", "live-test-key");
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(
        JSON.stringify({ name: "auth_tokens/ephemeral-xyz" }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );

    const response = await POST(
      new Request("http://localhost/api/live/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: "en", crop: "Tomato" }),
      })
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const payload = await response.json();
    expect(payload.model_used).toBe("gemini-4-live");
    expect(payload.token).toBe("auth_tokens/ephemeral-xyz");
  });
});
