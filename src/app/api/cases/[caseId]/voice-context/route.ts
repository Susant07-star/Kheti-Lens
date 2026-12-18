import { NextResponse } from "next/server";
import { getSupabaseServerConfig } from "@/lib/server/env";
import { requireSupabaseUserId } from "@/lib/server/supabase-rest";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const MAX_HISTORY = 20;

type CaseRow = {
  id: string;
  ticket_code: string;
  farmer_id: string;
  organization_id: string;
  status: string;
  farmer_report: unknown;
  confirmed_area: unknown;
  consented_pdf_path: string | null;
  created_at: string;
};
type ApprovedReport = {
  version: number;
  adviser_summary: string;
  medication_decision: string;
  medication_details: unknown[];
  approved_at: string;
};
type CaseMessage = {
  sender_type: "farmer" | "adviser" | "ai" | "system";
  body: string;
  created_at: string;
};
type VoiceSession = {
  id: string;
  model_used: string | null;
  prompt_version: string | null;
  context_snapshot: string;
  metadata: Record<string, unknown>;
  transcript: Array<{ speaker: string; text: string }>;
  started_at: string;
  ended_at: string | null;
};

function fail(status: number, code: string, error: string) {
  return NextResponse.json({ code, error }, { status, headers: NO_STORE });
}

function validId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

async function userRest(path: string, bearer: string) {
  const config = getSupabaseServerConfig();
  if (!config) throw new Error("Supabase is not configured.");
  return fetch(`${config.url}/rest/v1/${path}`, {
    headers: { apikey: config.anonKey, Authorization: bearer },
    cache: "no-store",
  });
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ caseId: string }> }
) {
  const { caseId } = await params;
  if (!validId(caseId)) return fail(400, "INVALID_CASE_ID", "Ticket ID is invalid.");

  const authorization = request.headers.get("authorization");
  let farmerId: string;
  try {
    farmerId = await requireSupabaseUserId(authorization);
  } catch {
    return fail(401, "AUTH_REQUIRED", "Sign in to reopen this conversation.");
  }

  try {
    const bearer = authorization as string;
    const caseResponse = await userRest(
      `farmer_cases?select=id,ticket_code,farmer_id,organization_id,status,farmer_report,confirmed_area,consented_pdf_path,created_at&id=eq.${caseId}&limit=1`,
      bearer
    );
    if (!caseResponse.ok) return fail(503, "CASE_LOOKUP_FAILED", "Could not load this ticket.");
    const cases = await caseResponse.json() as CaseRow[];
    const ticket = cases[0];
    if (!ticket || ticket.farmer_id !== farmerId) {
      return fail(404, "CASE_NOT_FOUND", "Ticket was not found.");
    }

    const [organizationResponse, reportsResponse, historyResponse, voiceSessionsResponse] = await Promise.all([
      userRest(
        `partner_organizations?select=id,display_name,organization_type&id=eq.${ticket.organization_id}&limit=1`,
        bearer
      ),
      userRest(
        `adviser_reports?select=version,adviser_summary,medication_decision,medication_details,approved_at&case_id=eq.${caseId}&status=eq.approved&order=version.desc&limit=1`,
        bearer
      ),
      userRest(
        `case_messages?select=sender_type,body,created_at&case_id=eq.${caseId}&order=created_at.desc&limit=${MAX_HISTORY}`,
        bearer
      ),
      userRest(
        `case_voice_sessions?select=id,model_used,prompt_version,context_snapshot,metadata,transcript,started_at,ended_at&case_id=eq.${caseId}&mode=eq.farmer_follow_up&order=started_at.desc&limit=10`,
        bearer
      ),
    ]);
    if (!organizationResponse.ok) return fail(503, "PARTNER_LOOKUP_FAILED", "Could not load the selected agriculture office.");
    if (!reportsResponse.ok) return fail(503, "REPORT_LOOKUP_FAILED", "Could not load the approved adviser response.");
    if (!historyResponse.ok) return fail(503, "HISTORY_LOOKUP_FAILED", "Could not load this ticket's conversation.");
    if (!voiceSessionsResponse.ok) return fail(503, "VOICE_HISTORY_LOOKUP_FAILED", "Could not load saved voice sessions.");

    const [organizations, reports, messages, voiceSessions] = await Promise.all([
      organizationResponse.json() as Promise<Array<{ id: string; display_name: string; organization_type: string }>>,
      reportsResponse.json() as Promise<ApprovedReport[]>,
      historyResponse.json() as Promise<CaseMessage[]>,
      voiceSessionsResponse.json() as Promise<VoiceSession[]>,
    ]);
    const organization = organizations[0];
    if (!organization) return fail(503, "PARTNER_NOT_FOUND", "The selected agriculture office is unavailable.");

    return NextResponse.json({
      case_id: ticket.id,
      ticket_code: ticket.ticket_code,
      case_status: ticket.status,
      created_at: ticket.created_at,
      scan_result: ticket.farmer_report,
      confirmed_area: ticket.confirmed_area,
      shared_pdf_ready: Boolean(ticket.consented_pdf_path),
      partner: organization,
      latest_approved_adviser_report: reports[0] ?? null,
      conversation: messages.reverse(),
      voice_sessions: voiceSessions.reverse(),
      context_limits: [
        "Use these saved case facts and conversation only; do not add a diagnosis or recommendation.",
        "Only latest_approved_adviser_report is adviser guidance. If it is null, say the adviser has not approved a response yet.",
        "If the answer is not stated in this context, say you do not know and offer to send a follow-up to this case's adviser.",
      ],
    }, { headers: NO_STORE });
  } catch {
    return fail(503, "VOICE_CONTEXT_UNAVAILABLE", "Saved case context is temporarily unavailable.");
  }
}
