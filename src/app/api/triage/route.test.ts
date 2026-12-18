import { afterEach, describe, expect, it, vi } from "vitest";
import {
  parseFinalTriageRequest,
  runFinalTriage,
} from "@/lib/server/final-triage";
import { POST } from "./route";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

const modelReport = {
  triage_state: "POSSIBLE_ISSUE",
  severity: "LOW_MEDIUM",
  crop_name: "Potato",
  evidence_quality: "SUFFICIENT",
  summary: "Several lower leaves show small dark spots; this needs adviser review.",
  observed_signs: ["Small dark spots on lower leaves"],
  possible_causes: [
    {
      name: "Possible leaf disease",
      rationale: "Spots are visible, but a single image cannot confirm the cause.",
    },
  ],
  uncertainty: "The image does not show enough detail to identify a cause.",
};

function makeTriageInput(overrides: Record<string, unknown> = {}) {
  return {
    language: "en",
    transcript: [
      { speaker: "farmer", text: "I am growing potato.", corrected: false },
    ],
    farmer_notes: "Spots started a few days ago.",
    ledger: [],
    frames: [
      {
        data_url: "data:image/jpeg;base64,/9j/4AAQ",
        requested_part: "leaf_upper",
        captured_at: "2026-12-18T08:00:00.000Z",
        quality_passed: true,
      },
    ],
    ...overrides,
  };
}

describe("final triage request validation", () => {
  it("keeps the coarse area summary and never accepts or forwards coordinates", () => {
    const parsed = parseFinalTriageRequest(
      makeTriageInput({
        area: {
          display_label: "Panchkhal Municipality",
          district: "Kavrepalanchok",
          latitude: 27.6,
          longitude: 85.6,
        },
      })
    );
    expect(parsed.area).toEqual({
      display_label: "Panchkhal Municipality",
      district: "Kavrepalanchok",
    });
    expect(JSON.stringify(parsed)).not.toContain("latitude");
  });

  it("rejects too many frames and any frame that did not pass the client quality gate", () => {
    const frame = makeTriageInput().frames[0];
    expect(() =>
      parseFinalTriageRequest(makeTriageInput({ frames: Array(7).fill(frame) }))
    ).toThrow("At most six evidence frames");
    expect(() =>
      parseFinalTriageRequest(
        makeTriageInput({
          frames: [{ ...frame, quality_passed: false }],
        })
      )
    ).toThrow("quality-passing");
  });
});

describe("runFinalTriage", () => {
  it("returns a deterministic no-image state without calling a model", async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const input = parseFinalTriageRequest(makeTriageInput({ frames: [] }));
    const outcome = await runFinalTriage(input, {
      fetchImpl: fetchMock,
      env: {},
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({
      ok: true,
      report: {
        triage_state: "NEED_CLEARER_IMAGE",
        severity: null,
        evidence_quality: "INSUFFICIENT",
      },
    });
  });

  it("sends a bounded multimodal request and returns only schema-validated results", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            { content: { parts: [{ text: JSON.stringify(modelReport) }] } },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    const input = parseFinalTriageRequest(makeTriageInput());
    const outcome = await runFinalTriage(input, {
      fetchImpl: fetchMock,
      env: { GEMINI_API_KEYS: "server-key" },
    });

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain("/models/gemini-4-hydrogen:generateContent");
    expect(new Headers(init?.headers).get("x-goog-api-key")).toBe("server-key");
    const body = JSON.parse(String(init?.body));
    expect(body.contents[0].parts.some((part: Record<string, unknown>) => "inline_data" in part)).toBe(true);
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(outcome).toMatchObject({
      ok: true,
      report: {
        triage_state: "POSSIBLE_ISSUE",
        severity: "LOW_MEDIUM",
        crop_name: "Potato",
        safe_next_step: "CONTACT_ADVISER_BEFORE_TREATMENT",
        model_used: "gemini-4-hydrogen",
      },
    });
    expect(JSON.stringify(outcome)).not.toContain("server-key");
  });

  it("rejects inconsistent state/severity and unverified numeric treatment directions", async () => {
    const invalidReports = [
      { ...modelReport, severity: "NONE" },
      { ...modelReport, summary: "Mix 5 ml in 10 liters of water." },
      { ...modelReport, summary: "Apply 5 mg per plant." },
      { ...modelReport, summary: "Use a 1:100 dilution." },
    ];
    for (const invalidReport of invalidReports) {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ text: JSON.stringify(invalidReport) }] } },
            ],
          }),
          { status: 200 }
        )
      );
      const outcome = await runFinalTriage(
        parseFinalTriageRequest(makeTriageInput()),
        { fetchImpl: fetchMock, env: { GEMINI_API_KEYS: "server-key" } }
      );
      expect(outcome).toMatchObject({
        ok: false,
        code: "INVALID_TRIAGE_OUTPUT",
        status: 502,
      });
    }
  });

  it("returns an explicit unavailable result on model failure", async () => {
    const outcome = await runFinalTriage(
      parseFinalTriageRequest(makeTriageInput()),
      {
        env: { GEMINI_API_KEYS: "server-key" },
        fetchImpl: vi.fn<typeof fetch>().mockResolvedValue(
          new Response("rate limited", { status: 429 })
        ),
      }
    );
    expect(outcome).toMatchObject({
      ok: false,
      code: "TRIAGE_RATE_LIMITED",
      status: 429,
    });
  });
});

describe("POST /api/triage", () => {
  it("rejects invalid JSON and returns an explicit insufficient-evidence report without images", async () => {
    const invalid = await POST(
      new Request("http://localhost/api/triage", {
        method: "POST",
        body: "{bad",
      })
    );
    expect(invalid.status).toBe(400);

    const response = await POST(
      new Request("http://localhost/api/triage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ language: "ne", frames: [] }),
      })
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toMatchObject({
      report: {
        triage_state: "NEED_CLEARER_IMAGE",
        safe_next_step: "CAPTURE_CLEARER_IMAGE",
      },
    });
  });
});
