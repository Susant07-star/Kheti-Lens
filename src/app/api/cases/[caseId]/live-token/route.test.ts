import { afterEach, describe, expect, it, vi } from "vitest";
import { requireSupabaseUserId } from "@/lib/server/supabase-rest";
import { provisionLiveEphemeralToken } from "@/lib/server/live-token";
import { POST } from "./route";

vi.mock("@/lib/server/supabase-rest", () => ({
  requireSupabaseUserId: vi.fn(),
}));
vi.mock("@/lib/server/live-token", () => ({
  LiveTokenProvisionError: class LiveTokenProvisionError extends Error {
    code = "TOKEN_ERROR";
    statusCode = 503;
  },
  LiveTokenValidationError: class LiveTokenValidationError extends Error {
    code = "TOKEN_INVALID";
  },
  provisionLiveEphemeralToken: vi.fn(),
}));
vi.mock("@/lib/server/env", () => ({
  getSupabaseServerConfig: () => ({ url: "https://supabase.test", anonKey: "anon" }),
}));
vi.mock("@/lib/server/env", () => ({
  getSupabaseServerConfig: () => ({ url: "https://supabase.test", anonKey: "anon" }),
}));

const CASE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SESSION_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

function routeRequest() {
  return POST(new Request(`https://app.test/api/cases/${CASE_ID}/live-token`, {
    method: "POST",
    headers: { Authorization: "Bearer adviser-session" },
    body: JSON.stringify({ session_id: SESSION_ID }),
  }), { params: Promise.resolve({ caseId: CASE_ID }) });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("POST /api/cases/[caseId]/live-token", () => {
  it("requires sign in", async () => {
    vi.mocked(requireSupabaseUserId).mockRejectedValueOnce(new Error("no auth"));
    const response = await routeRequest();
    expect(response.status).toBe(401);
    expect(provisionLiveEphemeralToken).not.toHaveBeenCalled();
  });

  it("rejects farmers before loading or issuing a Live token", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(USER_ID);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValueOnce(
      Response.json([{ account_type: "farmer", access_status: "active" }])
    );
    vi.stubGlobal("fetch", fetchMock);
    const response = await routeRequest();
    expect(response.status).toBe(403);
    expect(provisionLiveEphemeralToken).not.toHaveBeenCalled();
  });

  it("issues a case-bound scribe token only for an active member of the assigned organization", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(USER_ID);
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ account_type: "adviser", access_status: "active" }]))
      .mockResolvedValueOnce(Response.json([{ organization_id: "org-1", farmer_report: { crop_name: "potato", summary: "Leaf spots" }, confirmed_area: { district: "Chitwan", municipality: "Bharatpur" } }]))
      .mockResolvedValueOnce(Response.json([{ organization_id: "org-1" }]))
      .mockResolvedValueOnce(Response.json([{ id: SESSION_ID, mode: "adviser_scribe", ended_at: null }]))
      .mockResolvedValueOnce(Response.json([{ id: SESSION_ID }]));
    vi.stubGlobal("fetch", fetchMock);
    vi.mocked(provisionLiveEphemeralToken).mockResolvedValueOnce({
      token: "auth_tokens/test",
      websocket_url: "wss://example.test",
      model_used: "gemini-4-live",
      expires_at: "2026-01-01T00:00:00.000Z",
      new_session_expires_at: "2026-01-01T00:00:00.000Z",
      setup: {} as never,
    });

    const response = await routeRequest();
    expect(response.status).toBe(200);
    expect(vi.mocked(provisionLiveEphemeralToken)).toHaveBeenCalledWith(expect.objectContaining({
      mode: "adviser_scribe",
      scribe_context: expect.stringContaining("potato"),
    }));
    expect(fetchMock.mock.calls[4][0]).toContain("case_voice_sessions?");
    expect(JSON.parse(String(fetchMock.mock.calls[4][1]?.body))).toMatchObject({
      context_snapshot: expect.stringContaining("potato"),
      prompt_version: "adviser_scribe_v1",
      model_used: "gemini-4-live",
    });
  });

  it("rejects a case outside the adviser's active organization", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(USER_ID);
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ account_type: "adviser", access_status: "active" }]))
      .mockResolvedValueOnce(Response.json([{ organization_id: "org-1", farmer_report: {}, confirmed_area: {} }]))
      .mockResolvedValueOnce(Response.json([{ organization_id: "other-org" }]));
    vi.stubGlobal("fetch", fetchMock);
    const response = await routeRequest();
    expect(response.status).toBe(403);
    expect(provisionLiveEphemeralToken).not.toHaveBeenCalled();
  });
});
