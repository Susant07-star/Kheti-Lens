import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "./route";

const CASE_ID = "11111111-1111-4111-8111-111111111111";
const FARMER_ID = "22222222-2222-4222-8222-222222222222";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function setupFetch(owner = FARMER_ID) {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test-key");
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (input) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith("/auth/v1/user")) return Response.json({ id: FARMER_ID });
    if (url.includes("/rest/v1/farmer_cases?")) return Response.json([{
      id: CASE_ID,
      ticket_code: "KL-11111111",
      farmer_id: owner,
      organization_id: "33333333-3333-4333-8333-333333333333",
      status: "needs_farmer",
      farmer_report: { triage_state: "POSSIBLE_ISSUE", summary: "Leaf spots observed." },
      confirmed_area: { district: "Kavre", municipality: "Panchkhal" },
      consented_pdf_path: "case/summary.pdf",
      created_at: "2026-12-18T10:00:00Z",
    }]);
    if (url.includes("/rest/v1/partner_organizations?")) return Response.json([{
      id: "33333333-3333-4333-8333-333333333333",
      display_name: "Panchkhal Krishi Gyan Kendra",
      organization_type: "krishi_gyan_kendra",
    }]);
    if (url.includes("/rest/v1/adviser_reports?")) return Response.json([{
      version: 1,
      adviser_summary: "Monitor the affected leaves and contact the office if symptoms spread.",
      medication_decision: "more_information_required",
      medication_details: [],
      approved_at: "2026-12-18T12:00:00Z",
    }]);
    if (url.includes("/rest/v1/case_messages?")) return Response.json([
      { sender_type: "adviser", body: "We are reviewing the crop report.", created_at: "2026-12-18T11:30:00Z" },
      { sender_type: "ai", body: "Your report was sent to Panchkhal Krishi Gyan Kendra.", created_at: "2026-12-18T11:00:00Z" },
    ]);
    if (url.includes("/rest/v1/case_voice_sessions?")) return Response.json([{
      id: "55555555-5555-4555-8555-555555555555",
      model_used: "gemini-4-live",
      prompt_version: "case_follow_up_v1",
      context_snapshot: "{\"latest_approved_adviser_report\":null}",
      metadata: { provider: "gemini_live", audio_saved: false, reconnect_count: 1 },
      transcript: [{ speaker: "farmer", text: "The spots are spreading." }],
      started_at: "2026-12-18T12:00:00Z",
      ended_at: "2026-12-18T12:05:00Z",
    }]);
    return new Response("unexpected request", { status: 500 });
  }));
  return { calls };
}

function request() {
  return new Request(`http://localhost/api/cases/${CASE_ID}/voice-context`, {
    headers: { Authorization: "Bearer farmer-token" },
  });
}

describe("GET /api/cases/[caseId]/voice-context", () => {
  it("loads saved scan, partner, PDF status, approved report, and chat for voice resume", async () => {
    const { calls } = setupFetch();
    const response = await GET(request(), { params: Promise.resolve({ caseId: CASE_ID }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      case_id: CASE_ID,
      ticket_code: "KL-11111111",
      scan_result: { triage_state: "POSSIBLE_ISSUE" },
      shared_pdf_ready: true,
      partner: { display_name: "Panchkhal Krishi Gyan Kendra" },
      latest_approved_adviser_report: { version: 1, medication_decision: "more_information_required" },
      conversation: [{ sender_type: "ai" }, { sender_type: "adviser" }],
      voice_sessions: [{ model_used: "gemini-4-live", transcript: [{ text: "The spots are spreading." }] }],
    });
    expect(calls.find((url) => url.includes("adviser_reports?"))).toContain("status=eq.approved");
    expect(calls.every((url) => !url.includes("service_role"))).toBe(true);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("does not expose another farmer's saved context", async () => {
    const { calls } = setupFetch("44444444-4444-4444-8444-444444444444");
    const response = await GET(request(), { params: Promise.resolve({ caseId: CASE_ID }) });
    expect(response.status).toBe(404);
    expect(calls.some((url) => url.includes("case_messages?"))).toBe(false);
  });
});
