import { afterEach, describe, expect, it, vi } from "vitest";
import { buildLiveBidiSetup, provisionLiveEphemeralToken } from "@/lib/server/live-token";
import { POST } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

describe("provisionLiveEphemeralToken", () => {
  const fixedNow = () => new Date("2026-12-17T16:40:00.000Z");

  it("builds a case scribe setup without farmer crop tools or approval capability", () => {
    const setup = buildLiveBidiSetup({
      model: "gemini-4-live",
      language: "ne",
      mode: "adviser_scribe",
      scribeContext: "Farmer reported leaf spots.",
    });
    expect(setup.tools).toEqual([]);
    expect(setup.systemInstruction.parts[0].text).toContain("must not diagnose");
    expect(setup.systemInstruction.parts[0].text).toContain("Do not send, save, or approve anything");
    expect(setup.systemInstruction.parts[0].text).toContain("Farmer reported leaf spots.");
  });

  it("builds a ticket-follow-up setup grounded only in approved case context", () => {
    const setup = buildLiveBidiSetup({
      model: "gemini-4-live",
      language: "ne",
      mode: "case_follow_up",
      scribeContext: '{"latest_approved_adviser_report":null}',
    });
    const instruction = setup.systemInstruction.parts[0].text;
    expect(setup.tools).toEqual([]);
    expect(instruction).toContain("Only the latest approved adviser response is adviser guidance");
    expect(instruction).toContain("Never add a diagnosis, medication decision");
    expect(instruction).toContain("do not claim to have sent it");
    expect(instruction).toContain("latest_approved_adviser_report");
  });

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
    const declarations =
      sentBody.bidiGenerateContentSetup.tools[0].functionDeclarations;
    expect(declarations.map((tool: { name: string }) => tool.name)).toEqual([
      "capture_evidence_frame",
      "stop_camera_scan",
      "enter_product_help",
      "capture_product_label",
      "research_product_label",
      "calculate_label_mix",
      "resume_crop_triage",
      "request_final_triage",
      "send_case_to_nearest_jta",
    ]);
    expect(declarations[0].parameters.properties.plant_part_id.enum).toEqual([
      "whole_plant",
      "leaf_upper",
      "leaf_underside",
      "stem_crown",
    ]);
    const labelCapture = declarations.find(
      (tool: { name: string }) => tool.name === "capture_product_label"
    );
    expect(labelCapture.parameters.properties.panel.enum).toEqual([
      "front",
      "directions",
      "safety",
    ]);
    const mixCalculator = declarations.find(
      (tool: { name: string }) => tool.name === "calculate_label_mix"
    );
    expect(mixCalculator.parameters.required).toEqual([
      "label_rate_amount",
      "label_rate_unit",
      "label_rate_basis_liters",
      "sprayer_water_liters",
    ]);
    const liveInstruction =
      sentBody.bidiGenerateContentSetup.systemInstruction.parts[0].text;
    expect(liveInstruction).toContain("treat that as a request to take a photo");
    expect(liveInstruction).toContain("A single clear affected-leaf photo is enough");
    expect(liveInstruction).not.toContain("two distinct guided views");
    expect(liveInstruction).toContain("Never exceed six accepted crop frames");
    expect(liveInstruction).toContain("same voice session");
    expect(liveInstruction).toContain("photographed product label");
    expect(liveInstruction).toContain("Do not create or submit crop-triage/PDF output");
    expect(liveInstruction).toContain("unverified references");
    expect(liveInstruction).toContain("use calculate_label_mix");
    expect(liveInstruction).toContain("ask how many liters of water");
    expect(liveInstruction).toContain("Do not treat this as permission to share anything");
    expect(liveInstruction).toContain("Only after an explicit affirmative answer");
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
    const liveInstruction =
      body1.bidiGenerateContentSetup.systemInstruction.parts[0].text;
    expect(liveInstruction).toContain("Start every conversation in natural, clear Nepali");
    expect(liveInstruction).toContain("use English only when the farmer speaks English");
    expect(liveInstruction).toContain("Begin by asking which crop the farmer is growing");
    expect(liveInstruction).not.toContain("Pilot crop under discussion: Tomato");
    expect(body2.bidiGenerateContentSetup.model).toBe("models/gemini-4-live");
    expect(body3.bidiGenerateContentSetup.model).toBe("models/gemini-3.8-live");
    expect(result.model_used).toBe("gemini-3.8-live");
  });
});

describe("POST /api/live/token", () => {
  it.each(["adviser_scribe", "case_follow_up"])("rejects %s mode outside the case-authorized route", async (mode) => {
    const response = await POST(new Request("http://localhost/api/live/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, scribe_context: "arbitrary context" }),
    }));
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: "USE_CASE_SCRIBE_ROUTE" });
  });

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
