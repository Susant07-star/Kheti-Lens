import { afterEach, describe, expect, it, vi } from "vitest";
import { POST } from "./route";

const CASE_ID = "11111111-1111-4111-8111-111111111111";
const FARMER_ID = "22222222-2222-4222-8222-222222222222";
const REPORT = {
  id: "33333333-3333-4333-8333-333333333333",
  version: 2,
  adviser_summary: "Keep the field clean and monitor the affected leaves.",
  medication_decision: "not_needed",
  medication_details: [],
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function setupFetch({ report = true, quote = REPORT.adviser_summary, owner = FARMER_ID } = {}) {
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://supabase.example");
  vi.stubEnv("NEXT_PUBLIC_SUPABASE_ANON_KEY", "anon-test-key");
  vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-test-key");
  vi.stubEnv("GEMINI_API_KEYS", "gemini-test-key");
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchMock = vi.fn<typeof fetch>(async (input, init) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/auth/v1/user")) {
      return Response.json({ id: FARMER_ID });
    }
    if (url.includes("/rest/v1/farmer_cases?")) {
      return Response.json([{ id: CASE_ID, farmer_id: owner, farmer_report: { summary: "Leaf spots were observed." } }]);
    }
    if (url.includes("/rest/v1/adviser_reports?")) {
      return Response.json(report ? [REPORT] : []);
    }
    if (url.includes("/rest/v1/case_messages?")) {
      return Response.json([]);
    }
    if (url.includes("/rest/v1/case_messages")) {
      return new Response(null, { status: 201 });
    }
    if (url.includes(":generateContent")) {
      return Response.json({ candidates: [{ content: { parts: [{ text: quote }] } }] });
    }
    return new Response("unexpected request", { status: 500 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}

function request(message: string) {
  return new Request(`http://localhost/api/cases/${CASE_ID}/assistant`, {
    method: "POST",
    headers: { Authorization: "Bearer farmer-token", "Content-Type": "application/json" },
    body: JSON.stringify({ message }),
  });
}

describe("POST /api/cases/[caseId]/assistant", () => {
  it("answers with an exact quote from this ticket's approved report and stores both messages", async () => {
    const { calls } = setupFetch();
    const response = await POST(request("What should I do?"), { params: Promise.resolve({ caseId: CASE_ID }) });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      caseId: CASE_ID,
      reply: REPORT.adviser_summary,
      replyKind: "approved_report_excerpt",
      reportVersion: 2,
    });
    const messagePosts = calls.filter(({ url, init }) => url.includes("/rest/v1/case_messages") && init?.method === "POST");
    expect(messagePosts).toHaveLength(2);
    expect(JSON.parse(String(messagePosts[0].init?.body))).toMatchObject({ sender_type: "farmer", author_id: FARMER_ID });
    expect(JSON.parse(String(messagePosts[1].init?.body))).toMatchObject({ sender_type: "ai", author_id: null });
    expect(calls.find(({ url }) => url.includes(":generateContent"))).toBeDefined();
  });

  it("refuses model text that is not an exact excerpt from the approved report", async () => {
    setupFetch({ quote: "Apply a new pesticide immediately." });
    const response = await POST(request("What should I do?"), { params: Promise.resolve({ caseId: CASE_ID }) });
    expect((await response.json()).reply).toContain("I can’t find an answer");
  });

  it("uses a waiting response when no adviser report has been approved", async () => {
    setupFetch({ report: false });
    const response = await POST(request("Any update?"), { params: Promise.resolve({ caseId: CASE_ID }) });
    expect(await response.json()).toMatchObject({ replyKind: "waiting_for_adviser", reportVersion: null });
  });

  it("does not reveal a ticket that belongs to another farmer", async () => {
    const { fetchMock } = setupFetch({ owner: "44444444-4444-4444-8444-444444444444" });
    const response = await POST(request("Question"), { params: Promise.resolve({ caseId: CASE_ID }) });
    expect(response.status).toBe(404);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes("/rest/v1/case_messages"))).toBe(false);
  });
});
