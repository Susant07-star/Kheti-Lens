import { NextResponse } from "next/server";
import { getGeminiServerConfig, getSupabaseServerConfig } from "@/lib/server/env";
import { requireSupabaseUserId } from "@/lib/server/supabase-rest";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const MODEL_URL = "https://generativelanguage.googleapis.com/v1beta/models";
const MAX_TRANSCRIPT_LENGTH = 8_000;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PartnerCase = { organization_id: string; farmer_report: Record<string, unknown> };

function fail(status: number, code: string, error: string) {
  return NextResponse.json({ code, error }, { status, headers: NO_STORE });
}

async function userRest(bearer: string, path: string) {
  const config = getSupabaseServerConfig();
  if (!config) throw new Error("Supabase is not configured.");
  return fetch(`${config.url}/rest/v1/${path}`, {
    headers: { apikey: config.anonKey, Authorization: bearer, Accept: "application/json" },
    cache: "no-store",
  });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ caseId: string }> }
) {
  const { caseId } = await params;
  if (!UUID_PATTERN.test(caseId)) return fail(400, "INVALID_CASE_ID", "Ticket ID is invalid.");
  const bearer = request.headers.get("authorization");
  let userId: string;
  try {
    userId = await requireSupabaseUserId(bearer);
  } catch {
    return fail(401, "AUTH_REQUIRED", "Sign in with an approved adviser account.");
  }

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return fail(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  const transcript = (payload as { transcript?: unknown } | null)?.transcript;
  if (typeof transcript !== "string" || !transcript.trim() || transcript.trim().length > MAX_TRANSCRIPT_LENGTH) {
    return fail(400, "INVALID_TRANSCRIPT", `Voice notes must contain 1–${MAX_TRANSCRIPT_LENGTH} characters.`);
  }

  try {
    const profileResponse = await userRest(
      bearer as string,
      `account_profiles?select=account_type,access_status&user_id=eq.${userId}&limit=1`
    );
    if (!profileResponse.ok) return fail(503, "PROFILE_LOOKUP_FAILED", "Could not confirm adviser access.");
    const profiles = await profileResponse.json() as Array<{ account_type: string; access_status: string }>;
    const profile = profiles[0];
    if (!profile || profile.access_status !== "active" || !["adviser", "organization"].includes(profile.account_type)) {
      return fail(403, "ADVISER_ACCESS_REQUIRED", "Only an approved adviser can create a case draft.");
    }

    const caseResponse = await userRest(
      bearer as string,
      `farmer_cases?select=organization_id,farmer_report&id=eq.${caseId}&limit=1`
    );
    if (!caseResponse.ok) return fail(503, "CASE_LOOKUP_FAILED", "Could not load this case.");
    const cases = await caseResponse.json() as PartnerCase[];
    const ticket = cases[0];
    if (!ticket) return fail(404, "CASE_NOT_FOUND", "This case is not assigned to your account.");

    const membershipsResponse = await userRest(
      bearer as string,
      `organization_memberships?select=organization_id&user_id=eq.${userId}&status=eq.active`
    );
    if (!membershipsResponse.ok) return fail(503, "MEMBERSHIP_LOOKUP_FAILED", "Could not confirm organization access.");
    const memberships = await membershipsResponse.json() as Array<{ organization_id: string }>;
    if (!memberships.some((membership) => membership.organization_id === ticket.organization_id)) {
      return fail(403, "CASE_ACCESS_DENIED", "This case is not assigned to your organization.");
    }

    const gemini = getGeminiServerConfig();
    const prompt = [
      "Create a concise editable adviser-report draft from the authenticated adviser's voice transcript and the farmer's report.",
      "The transcript is the source for adviser observations and recommendations. The farmer report is context only; keep farmer claims attributed to the farmer.",
      "Do not add diagnoses, confidence, causes, medication decisions, products, doses, units, application instructions, frequency, PHI, PPE, or safety claims that the adviser did not explicitly say in the transcript.",
      "Preserve uncertainty. If the transcript is unclear or has conflicting details, say that it needs adviser clarification. Do not decide whether medication is needed.",
      "Return only the report text. No title, JSON, or explanation to the adviser. Use the transcript's language unless it clearly mixes Nepali and English.",
      `Farmer report context: ${JSON.stringify(ticket.farmer_report)}`,
      `Adviser's voice transcript: ${transcript.trim()}`,
    ].join("\n\n");
    const response = await fetch(
      `${MODEL_URL}/${gemini.triagePrimaryModel}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": gemini.apiKeys[0] },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }] }),
        cache: "no-store",
        signal: AbortSignal.timeout(20_000),
      }
    );
    if (!response.ok) return fail(503, "DRAFT_MODEL_UNAVAILABLE", "AI could not create the draft. Your voice transcript is still available for manual editing.");
    const result = await response.json() as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const draft = result.candidates?.[0]?.content?.parts
      ?.filter((part) => !part.thought && typeof part.text === "string")
      .map((part) => part.text as string).join("").trim();
    if (!draft || draft.length > 8_000) return fail(503, "INVALID_DRAFT", "AI returned an unusable draft. Your voice transcript is still available for manual editing.");
    return NextResponse.json({ adviser_summary: draft }, { headers: NO_STORE });
  } catch {
    return fail(503, "DRAFT_UNAVAILABLE", "Could not create the draft. Your voice transcript is still available for manual editing.");
  }
}
