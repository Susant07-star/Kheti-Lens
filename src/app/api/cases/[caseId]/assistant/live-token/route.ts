import { NextResponse } from "next/server";
import { getSupabaseServerConfig } from "@/lib/server/env";
import { requireSupabaseUserId } from "@/lib/server/supabase-rest";
import {
  LiveTokenProvisionError,
  provisionLiveEphemeralToken,
} from "@/lib/server/live-token";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_HISTORY = 100;
const MAX_CONTEXT_LENGTH = 7_800;

type CaseRow = { id: string; farmer_id: string; farmer_report: unknown; confirmed_area: unknown };
type ApprovedReport = {
  version: number;
  adviser_summary: string;
  medication_decision: string;
  medication_details: unknown[];
  approved_at: string;
};
type CaseMessage = { sender_type: string; body: string; created_at: string };
type VoiceSession = { model_used: string | null; transcript: Array<{ speaker: string; text: string }>; started_at: string };
type ContextTurn = { speaker: string; text: string; occurred_at: string; source: "case_chat" | "live_voice"; model_used?: string | null };

function boundedText(value: unknown, maxLength: number): string | undefined {
  return typeof value === "string" ? value.slice(0, maxLength) : undefined;
}

function boundedList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const items = value
    .filter((item): item is string => typeof item === "string")
    .slice(0, 4)
    .map((item) => item.slice(0, 120));
  return items.length ? items : undefined;
}

function buildCaseContext(base: Record<string, unknown>, messages: CaseMessage[], sessions: VoiceSession[]) {
  const turns: ContextTurn[] = [];
  for (const message of messages) {
    turns.push({
      speaker: message.sender_type,
      text: message.body,
      occurred_at: message.created_at,
      source: "case_chat",
    });
  }
  for (const session of sessions) {
    for (const turn of session.transcript) {
      if (typeof turn?.speaker !== "string" || typeof turn.text !== "string") continue;
      turns.push({
        speaker: turn.speaker,
        text: turn.text,
        occurred_at: session.started_at,
        source: "live_voice",
        model_used: session.model_used,
      });
    }
  }

  const orderedTurns = turns
    .map((turn, index) => ({ turn, index }))
    .sort((left, right) => left.turn.occurred_at.localeCompare(right.turn.occurred_at) || left.index - right.index)
    .map(({ turn }) => turn);
  const includedNewestFirst: ContextTurn[] = [];
  const serialize = (included: ContextTurn[]) => JSON.stringify({
    ...base,
    saved_conversation_and_voice: [...included].reverse(),
  });
  for (const turn of orderedTurns.reverse()) {
    let text = turn.text.slice(-1_200);
    let accepted = false;
    while (text.length > 0) {
      const candidate = [{ ...turn, text }, ...includedNewestFirst];
      if (serialize(candidate).length <= MAX_CONTEXT_LENGTH) {
        includedNewestFirst.unshift({ ...turn, text });
        accepted = true;
        break;
      }
      if (text.length === 1) break;
      text = text.slice(0, Math.floor(text.length * 0.75));
    }
    if (!accepted && serialize(includedNewestFirst).length >= MAX_CONTEXT_LENGTH) break;
  }
  return serialize(includedNewestFirst);
}

function fail(status: number, code: string, error: string) {
  return NextResponse.json({ code, error }, { status, headers: NO_STORE });
}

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

export async function POST(
  request: Request,
  { params }: { params: Promise<{ caseId: string }> }
) {
  const { caseId } = await params;
  if (!UUID_PATTERN.test(caseId)) return fail(400, "INVALID_CASE_ID", "Ticket ID is invalid.");
  const bearer = request.headers.get("authorization");
  let farmerId: string;
  try {
    farmerId = await requireSupabaseUserId(bearer);
  } catch {
    return fail(401, "AUTH_REQUIRED", "Sign in to reopen this ticket.");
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
    const caseResponse = await userRest(
      bearer as string,
      `farmer_cases?select=id,farmer_id,farmer_report,confirmed_area&id=eq.${caseId}&limit=1`
    );
    if (!caseResponse.ok) return fail(503, "CASE_LOOKUP_FAILED", "Could not load this ticket.");
    const cases = await caseResponse.json() as CaseRow[];
    const ticket = cases[0];
    if (!ticket || ticket.farmer_id !== farmerId) return fail(404, "CASE_NOT_FOUND", "Ticket was not found.");

    const [reportsResponse, historyResponse, voiceSessionsResponse, currentSessionResponse] = await Promise.all([
      userRest(
        bearer as string,
        `adviser_reports?select=version,adviser_summary,medication_decision,medication_details,approved_at&case_id=eq.${caseId}&status=eq.approved&order=version.desc&limit=1`
      ),
      userRest(
        bearer as string,
        `case_messages?select=sender_type,body,created_at&case_id=eq.${caseId}&order=created_at.desc&limit=${MAX_HISTORY}`
      ),
      userRest(
        bearer as string,
        `case_voice_sessions?select=model_used,transcript,started_at&case_id=eq.${caseId}&mode=eq.farmer_follow_up&order=started_at.desc&limit=10`
      ),
      userRest(
        bearer as string,
        `case_voice_sessions?select=id,mode,ended_at&case_id=eq.${caseId}&id=eq.${sessionId}&user_id=eq.${farmerId}&limit=1`
      ),
    ]);
    if (!reportsResponse.ok) return fail(503, "REPORT_LOOKUP_FAILED", "Could not load approved adviser guidance.");
    if (!historyResponse.ok) return fail(503, "HISTORY_LOOKUP_FAILED", "Could not load this ticket's conversation.");
    if (!voiceSessionsResponse.ok) return fail(503, "VOICE_HISTORY_LOOKUP_FAILED", "Could not load this ticket's saved voice sessions.");
    if (!currentSessionResponse.ok) return fail(503, "SESSION_LOOKUP_FAILED", "Could not confirm this voice session.");

    const [reports, history, voiceSessions, currentSessions] = await Promise.all([
      reportsResponse.json() as Promise<ApprovedReport[]>,
      historyResponse.json() as Promise<CaseMessage[]>,
      voiceSessionsResponse.json() as Promise<VoiceSession[]>,
      currentSessionResponse.json() as Promise<Array<{ id: string; mode: string; ended_at: string | null }>>,
    ]);
    if (!currentSessions[0] || currentSessions[0].mode !== "farmer_follow_up") {
      return fail(404, "SESSION_NOT_FOUND", "Voice session was not found.");
    }
    if (currentSessions[0].ended_at) return fail(409, "SESSION_ALREADY_ENDED", "This voice session is already complete.");
    const report = ticket.farmer_report && typeof ticket.farmer_report === "object"
      ? ticket.farmer_report as Record<string, unknown>
      : {};
    const area = ticket.confirmed_area && typeof ticket.confirmed_area === "object"
      ? ticket.confirmed_area as Record<string, unknown>
      : {};
    const approved = reports[0];
    const baseContext = {
      farmer_report: {
        crop_name: boundedText(report.crop_name, 120),
        triage_state: boundedText(report.triage_state, 80),
        summary: boundedText(report.summary, 500),
        observed_signs: boundedList(report.observed_signs),
        possible_causes: boundedList(report.possible_causes),
        uncertainty: boundedText(report.uncertainty, 300),
      },
      confirmed_area: {
        municipality: boundedText(area.municipality, 120),
        district: boundedText(area.district, 100),
      },
      latest_approved_adviser_report: approved ? {
        version: approved.version,
        adviser_summary: approved.adviser_summary.slice(0, 1_000),
        medication_decision: approved.medication_decision,
        medication_details: JSON.stringify(approved.medication_details).slice(0, 800),
        approved_at: approved.approved_at,
      } : null,
    };
    const context = buildCaseContext(baseContext, history, voiceSessions);

    const token = await provisionLiveEphemeralToken({
      language: "ne",
      mode: "case_follow_up",
      scribe_context: context,
    });
    const contextSaveResponse = await userRest(
      bearer as string,
      `case_voice_sessions?select=id&case_id=eq.${caseId}&id=eq.${sessionId}&user_id=eq.${farmerId}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ context_snapshot: context, prompt_version: "case_follow_up_v1", model_used: token.model_used }),
      }
    );
    if (!contextSaveResponse.ok) return fail(503, "CONTEXT_SAVE_FAILED", "Could not save the ticket context for this voice session.");
    const savedContext = await contextSaveResponse.json() as Array<{ id: string }>;
    if (!savedContext[0]) return fail(409, "SESSION_ALREADY_ENDED", "This voice session is already complete.");
    return NextResponse.json(token, { headers: NO_STORE });
  } catch (error) {
    if (error instanceof LiveTokenProvisionError) return fail(error.statusCode, error.code, error.message);
    return fail(503, "FOLLOW_UP_TOKEN_UNAVAILABLE", "Could not start ticket voice follow-up. Please retry.");
  }
}
