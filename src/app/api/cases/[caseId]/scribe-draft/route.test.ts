import { afterEach, describe, expect, it, vi } from "vitest";
import { requireSupabaseUserId } from "@/lib/server/supabase-rest";
import { getGeminiServerConfig } from "@/lib/server/env";
import { POST } from "./route";

vi.mock("@/lib/server/supabase-rest", () => ({
  requireSupabaseUserId: vi.fn(),
}));
vi.mock("@/lib/server/env", () => ({
  getSupabaseServerConfig: () => ({ url: "https://supabase.test", anonKey: "anon" }),
  getGeminiServerConfig: vi.fn(() => ({ apiKeys: ["test-key"], triagePrimaryModel: "gemini-4-hydrogen" })),
}));

const CASE_ID = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const USER_ID = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

function routeRequest(transcript = "I observed leaf spots and need more information before deciding.") {
  return POST(new Request(`https://app.test/api/cases/${CASE_ID}/scribe-draft`, {
    method: "POST",
    headers: { Authorization: "Bearer adviser-session", "Content-Type": "application/json" },
    body: JSON.stringify({ transcript }),
  }), { params: Promise.resolve({ caseId: CASE_ID }) });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("POST /api/cases/[caseId]/scribe-draft", () => {
  it("requires an authenticated user", async () => {
    vi.mocked(requireSupabaseUserId).mockRejectedValueOnce(new Error("no auth"));
    const response = await routeRequest();
    expect(response.status).toBe(401);
    expect(getGeminiServerConfig).not.toHaveBeenCalled();
  });

  it("creates an editable case-grounded draft for an active assigned adviser", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(USER_ID);
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ account_type: "adviser", access_status: "active" }]))
      .mockResolvedValueOnce(Response.json([{ organization_id: "org-1", farmer_report: { crop_name: "potato", summary: "Spots on leaves" } }]))
      .mockResolvedValueOnce(Response.json([{ organization_id: "org-1" }]))
      .mockResolvedValueOnce(Response.json({ candidates: [{ content: { parts: [{ text: "Observed leaf spots. More information is needed before a recommendation." }] } }] }));
    vi.stubGlobal("fetch", fetchMock);

    const response = await routeRequest();
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ adviser_summary: "Observed leaf spots. More information is needed before a recommendation." });
    const modelRequest = JSON.parse(String(fetchMock.mock.calls[3][1]?.body));
    expect(modelRequest.contents[0].parts[0].text).toContain("Do not add diagnoses");
    expect(modelRequest.contents[0].parts[0].text).toContain("I observed leaf spots");
  });

  it("does not call the model when the active membership is not assigned the case", async () => {
    vi.mocked(requireSupabaseUserId).mockResolvedValueOnce(USER_ID);
    const fetchMock = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json([{ account_type: "adviser", access_status: "active" }]))
      .mockResolvedValueOnce(Response.json([{ organization_id: "org-1", farmer_report: {} }]))
      .mockResolvedValueOnce(Response.json([{ organization_id: "org-2" }]));
    vi.stubGlobal("fetch", fetchMock);

    const response = await routeRequest();
    expect(response.status).toBe(403);
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
