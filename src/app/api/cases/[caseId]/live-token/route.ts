import { NextResponse } from "next/server";
import { getSupabaseServerConfig } from "@/lib/server/env";
import { requireSupabaseUserId } from "@/lib/server/supabase-rest";
import {
  LiveTokenProvisionError,
  LiveTokenValidationError,
  provisionLiveEphemeralToken,
} from "@/lib/server/live-token";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type PartnerCase = {
  organization_id: string;
  farmer_report: Record<string, unknown>;
  confirmed_area: Record<string, unknown>;
};

async function userRest(bearer: string, path: string, init: RequestInit = {}) {
  const config = getSupabaseServerConfig();
  if (!config) throw new Error("Supabase is not configured.");
  return fetch(`${config.url}/rest/v1/${path}`, {
    ...init,
    headers: {
      apikey: config.anonKey,
      Authorization: bearer,
      Accept: "application/json",
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
    cache: "no-store",
  });
}

function fail(status: number, code: string, error: string) {
  return NextResponse.json({ code, error }, { status, headers: NO_STORE });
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
  const sessionId = (payload as { session_id?: unknown } | null)?.session_id;
  if (typeof sessionId !== "string" || !UUID_PATTERN.test(sessionId)) {
    return fail(400, "INVALID_SESSION_ID", "A valid voice session ID is required.");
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
      return fail(403, "ADVISER_ACCESS_REQUIRED", "Only an approved adviser can start a case scribe.");
    }

    const caseResponse = await userRest(
      bearer as string,
      `farmer_cases?select=organization_id,farmer_report,confirmed_area&id=eq.${caseId}&limit=1`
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

    const sessionResponse = await userRest(
      bearer as string,
      `case_voice_sessions?select=id,mode,ended_at&case_id=eq.${caseId}&id=eq.${sessionId}&user_id=eq.${userId}&limit=1`
    );
    if (!sessionResponse.ok) return fail(503, "SESSION_LOOKUP_FAILED", "Could not confirm this voice session.");
    const sessionRows = await sessionResponse.json() as Array<{ id: string; mode: string; ended_at: string | null }>;
    if (!sessionRows[0] || sessionRows[0].mode !== "adviser_scribe") {
      return fail(404, "SESSION_NOT_FOUND", "Voice session was not found.");
    }
    if (sessionRows[0].ended_at) return fail(409, "SESSION_ALREADY_ENDED", "This voice session is already complete.");

    const report = ticket.farmer_report;
    const caseContext = JSON.stringify({
      crop: report.crop_name,
      triage_state: report.triage_state,
      farmer_summary: report.summary,
      observed_signs: report.observed_signs,
      possible_causes: report.possible_causes,
      uncertainty: report.uncertainty,
      farmer_notes: report.farmer_notes,
      confirmed_area: {
        municipality: ticket.confirmed_area.municipality,
        district: ticket.confirmed_area.district,
      },
    }).slice(0, 3_500);
    const token = await provisionLiveEphemeralToken({
      language: "ne",
      mode: "adviser_scribe",
      scribe_context: caseContext,
    });
    const contextSaveResponse = await userRest(
      bearer as string,
      `case_voice_sessions?select=id&case_id=eq.${caseId}&id=eq.${sessionId}&user_id=eq.${userId}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ context_snapshot: caseContext, prompt_version: "adviser_scribe_v1", model_used: token.model_used }),
      }
    );
    if (!contextSaveResponse.ok) return fail(503, "CONTEXT_SAVE_FAILED", "Could not save the case context for this voice session.");
    const savedContext = await contextSaveResponse.json() as Array<{ id: string }>;
    if (!savedContext[0]) return fail(409, "SESSION_ALREADY_ENDED", "This voice session is already complete.");
    return NextResponse.json(token, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof LiveTokenValidationError) return fail(400, error.code, error.message);
    if (error instanceof LiveTokenProvisionError) return fail(error.statusCode, error.code, error.message);
    return fail(503, "SCRIBE_TOKEN_UNAVAILABLE", "Could not start the private case scribe. Please retry.");
  }
}
