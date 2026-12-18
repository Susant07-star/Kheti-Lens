import { afterEach, describe, expect, it, vi } from "vitest";
import { requireSupabaseUserId } from "@/lib/server/supabase-rest";
import { provisionLiveEphemeralToken } from "@/lib/server/live-token";
import { POST } from "./route";

vi.mock("@/lib/server/supabase-rest", () => ({ requireSupabaseUserId: vi.fn() }));
vi.mock("@/lib/server/live-token", () => ({
  LiveTokenProvisionError: class LiveTokenProvisionError extends Error {
    code = "TOKEN_ERROR";
    statusCode = 503;
  },
  provisionLiveEphemeralToken: vi.fn(),
}));
vi.mock("@/lib/server/env", () => ({
  getSupabaseServerConfig: () => ({ url: "https://supabase.test", anonKey: "anon" }),
}));

const CASE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FARMER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SESSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function routeRequest() {
  return POST(new Request(`https://app.test/api/cases/${CASE_ID}/assistant/live-token`, {
    method: "POST",
    headers: { Authorization: "Bearer farmer-session" },
    body: JSON.stringify({ session_id: SESSION_ID }),
  }), { params: Promise.resolve({ caseId: CASE_ID }) });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("POST /api/cases/[caseId]/assistant/live-token", () => {
  it("requires the ticket owner and provisions Live with approved guidance and same-ticket history", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(FARMER_ID);
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{
        id: CASE_ID,
        farmer_id: FARMER_ID,
        farmer_report: { crop_name: "potato", summary: "Leaf spots" },
        confirmed_area: { district: "Kavre", municipality: "Panchkhal" },
      }]))
      .mockResolvedValueOnce(Response.json([{
        version: 2,
        adviser_summary: "Monitor the affected leaves.",
        medication_decision: "more_information_required",
        medication_details: [],
        approved_at: "2026-12-18T12:00:00Z",
      }]))
      .mockResolvedValueOnce(Response.json([
        { sender_type: "farmer", body: "The spots are spreading.", created_at: "2026-12-18T13:00:00Z" },
      ]))
      .mockResolvedValueOnce(Response.json([
        { model_used: "gemini-4-live", started_at: "2026-12-18T12:30:00Z", transcript: [{ speaker: "assistant", text: "I remember the earlier ticket." }] },
      ]))
      .mockResolvedValueOnce(Response.json([{ id: SESSION_ID, mode: "farmer_follow_up", ended_at: null }]))
      .mockResolvedValueOnce(Response.json([{ id: SESSION_ID }]));
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(provisionLiveEphemeralToken).mockResolvedValueOnce({ token: "token", model_used: "gemini-4-live" } as never);

    const response = await routeRequest();
    expect(response.status).toBe(200);
    expect(vi.mocked(provisionLiveEphemeralToken)).toHaveBeenCalledWith(expect.objectContaining({
      mode: "case_follow_up",
      scribe_context: expect.stringContaining("Monitor the affected leaves."),
    }));
    expect(vi.mocked(provisionLiveEphemeralToken).mock.calls[0]?.[0]?.scribe_context).toContain("The spots are spreading.");
    expect(fetchMock.mock.calls[2][0]).toContain(`case_id=eq.${CASE_ID}`);
    expect(fetchMock.mock.calls[3][0]).toContain("case_voice_sessions?");
    expect(JSON.parse(String(fetchMock.mock.calls[5][1]?.body))).toMatchObject({
      context_snapshot: expect.stringContaining("I remember the earlier ticket."),
      prompt_version: "case_follow_up_v1",
      model_used: "gemini-4-live",
    });
    expect(vi.mocked(provisionLiveEphemeralToken).mock.calls[0]?.[0]?.scribe_context).toContain("I remember the earlier ticket.");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("does not issue a token for another farmer's ticket", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(FARMER_ID);
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([{
      id: CASE_ID,
      farmer_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      farmer_report: {},
      confirmed_area: {},
    }])));

    const response = await routeRequest();
    expect(response.status).toBe(404);
    expect(provisionLiveEphemeralToken).not.toHaveBeenCalled();
  });
});
