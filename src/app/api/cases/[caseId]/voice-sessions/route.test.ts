import { afterEach, describe, expect, it, vi } from "vitest";
import { requireSupabaseUserId } from "@/lib/server/supabase-rest";
import { POST } from "./route";

vi.mock("@/lib/server/supabase-rest", () => ({ requireSupabaseUserId: vi.fn() }));
vi.mock("@/lib/server/env", () => ({ getSupabaseServerConfig: () => ({ url: "https://supabase.test", anonKey: "anon" }) }));

const CASE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const FARMER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function request(mode: string) {
  return POST(new Request(`https://app.test/api/cases/${CASE_ID}/voice-sessions`, {
    method: "POST",
    headers: { Authorization: "Bearer farmer-session", "Content-Type": "application/json" },
    body: JSON.stringify({ mode }),
  }), { params: Promise.resolve({ caseId: CASE_ID }) });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("POST /api/cases/[caseId]/voice-sessions", () => {
  it("creates a farmer voice session scoped to the authenticated farmer's case", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(FARMER_ID);
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ id: CASE_ID, farmer_id: FARMER_ID }]))
      .mockResolvedValueOnce(Response.json([{ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", started_at: "2026-12-19T00:00:00Z" }]));
    vi.stubGlobal("fetch", fetchMock);

    const response = await request("farmer_follow_up");
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" });
    expect(JSON.parse(String(fetchMock.mock.calls[1][1]?.body))).toMatchObject({ case_id: CASE_ID, user_id: FARMER_ID, mode: "farmer_follow_up" });
  });

  it("does not allow a farmer to create an adviser scribe session", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(FARMER_ID);
    vi.stubGlobal("fetch", vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([{ id: CASE_ID, farmer_id: FARMER_ID }])));

    const response = await request("adviser_scribe");
    expect(response.status).toBe(403);
  });
});
