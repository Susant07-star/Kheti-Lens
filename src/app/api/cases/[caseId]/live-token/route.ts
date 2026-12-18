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

async function userRest(bearer: string, path: string) {
  const config = getSupabaseServerConfig();
  if (!config) throw new Error("Supabase is not configured.");
  return fetch(`${config.url}/rest/v1/${path}`, {
    headers: { apikey: config.anonKey, Authorization: bearer, Accept: "application/json" },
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
    return NextResponse.json(token, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof LiveTokenValidationError) return fail(400, error.code, error.message);
    if (error instanceof LiveTokenProvisionError) return fail(error.statusCode, error.code, error.message);
    return fail(503, "SCRIBE_TOKEN_UNAVAILABLE", "Could not start the private case scribe. Please retry.");
  }
}
