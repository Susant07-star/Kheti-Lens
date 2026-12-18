import { afterEach, describe, expect, it, vi } from "vitest";
import { requireSupabaseUserId } from "@/lib/server/supabase-rest";
import { PATCH } from "./route";

vi.mock("@/lib/server/supabase-rest", () => ({ requireSupabaseUserId: vi.fn() }));
vi.mock("@/lib/server/env", () => ({
  ALLOWED_GEMINI_LIVE_MODELS: ["gemini-4-live", "gemini-3.8-live"],
  getSupabaseServerConfig: () => ({ url: "https://supabase.test", anonKey: "anon" }),
}));

const CASE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const SESSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const USER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function request(body: unknown) {
  return PATCH(new Request(`https://app.test/api/cases/${CASE_ID}/voice-sessions/${SESSION_ID}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer user-session", "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }), { params: Promise.resolve({ caseId: CASE_ID, sessionId: SESSION_ID }) });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("PATCH /api/cases/[caseId]/voice-sessions/[sessionId]", () => {
  it("saves transcript turns and model metadata to the owned open session", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(USER_ID);
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ id: SESSION_ID, mode: "farmer_follow_up", ended_at: null }]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await request({
      transcript: [{ speaker: "farmer", text: "The spots are spreading." }, { speaker: "assistant", text: "I will use this ticket history." }],
      model_used: "gemini-4-live",
      metadata: { audio_saved: false },
      ended: true,
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ session_id: SESSION_ID, saved_turns: 2, ended: true });
    expect(fetchMock.mock.calls[1][1]?.method).toBe("PATCH");
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({
      model_used: "gemini-4-live",
      transcript: [{ speaker: "farmer" }, { speaker: "assistant" }],
    });
  });

  it("rejects oversized transcripts before writing", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(USER_ID);
    const fetchMock = vi.fn<typeof fetch>();
    vi.stubGlobal("fetch", fetchMock);
    const response = await request({ transcript: [{ speaker: "farmer", text: "x".repeat(4_001) }] });
    expect(response.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not update a session the authenticated user cannot read", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(USER_ID);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([]));
    vi.stubGlobal("fetch", fetchMock);
    const response = await request({ transcript: [], ended: true });
    expect(response.status).toBe(404);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
