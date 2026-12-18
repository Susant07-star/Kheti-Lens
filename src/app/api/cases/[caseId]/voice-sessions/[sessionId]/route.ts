import { NextResponse } from "next/server";
import { ALLOWED_GEMINI_LIVE_MODELS, getSupabaseServerConfig } from "@/lib/server/env";
import { requireSupabaseUserId } from "@/lib/server/supabase-rest";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_TRANSCRIPT_CHARS = 16_000;
const VALID_SPEAKERS = new Set(["farmer", "adviser", "assistant"]);
type TranscriptTurn = { speaker: string; text: string };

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

function parseTranscript(value: unknown): TranscriptTurn[] | null {
  if (!Array.isArray(value) || value.length > 80) return null;
  let total = 0;
  const turns: TranscriptTurn[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") return null;
    const turn = item as { speaker?: unknown; text?: unknown };
    if (typeof turn.speaker !== "string" || !VALID_SPEAKERS.has(turn.speaker)) return null;
    if (typeof turn.text !== "string" || !turn.text.trim() || turn.text.length > 4_000) return null;
    total += turn.text.length;
    if (total > MAX_TRANSCRIPT_CHARS) return null;
    turns.push({ speaker: turn.speaker, text: turn.text.trim() });
  }
  return turns;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ caseId: string; sessionId: string }> }
) {
  const { caseId, sessionId } = await params;
  if (!UUID_PATTERN.test(caseId) || !UUID_PATTERN.test(sessionId)) {
    return fail(400, "INVALID_SESSION_ID", "Ticket or voice session ID is invalid.");
  }
  const authorization = request.headers.get("authorization");
  let userId: string;
  try {
    userId = await requireSupabaseUserId(authorization);
  } catch {
    return fail(401, "AUTH_REQUIRED", "Sign in to save this voice session.");
  }

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return fail(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  const body = payload as { transcript?: unknown; model_used?: unknown; metadata?: unknown; ended?: unknown } | null;
  const transcript = parseTranscript(body?.transcript);
  if (!transcript) return fail(400, "INVALID_TRANSCRIPT", "Voice transcript is invalid or too long.");
  if (body?.model_used !== undefined && (typeof body.model_used !== "string" || !ALLOWED_GEMINI_LIVE_MODELS.includes(body.model_used as (typeof ALLOWED_GEMINI_LIVE_MODELS)[number]))) {
    return fail(400, "INVALID_MODEL", "Live model metadata is invalid.");
  }
  const rawMetadata = body?.metadata === undefined ? {} : body.metadata;
  if (!rawMetadata || typeof rawMetadata !== "object" || Array.isArray(rawMetadata)) {
    return fail(400, "INVALID_METADATA", "Voice session metadata is invalid.");
  }
  const metadataInput = rawMetadata as Record<string, unknown>;
  const allowedMetadataKeys = new Set(["provider", "session_mode", "audio_saved", "reconnect_count"]);
  if (Object.keys(metadataInput).some((key) => !allowedMetadataKeys.has(key))) {
    return fail(400, "INVALID_METADATA", "Voice session metadata contains unsupported fields.");
  }
  if (metadataInput.provider !== undefined && metadataInput.provider !== "gemini_live") {
    return fail(400, "INVALID_METADATA", "Voice provider metadata is invalid.");
  }
  if (metadataInput.session_mode !== undefined && metadataInput.session_mode !== "farmer_follow_up" && metadataInput.session_mode !== "adviser_scribe") {
    return fail(400, "INVALID_METADATA", "Voice session mode metadata is invalid.");
  }
  if (metadataInput.audio_saved !== undefined && metadataInput.audio_saved !== false) {
    return fail(400, "INVALID_METADATA", "Audio data is not accepted for session storage.");
  }
  if (metadataInput.reconnect_count !== undefined && (!Number.isInteger(metadataInput.reconnect_count) || Number(metadataInput.reconnect_count) < 0 || Number(metadataInput.reconnect_count) > 20)) {
    return fail(400, "INVALID_METADATA", "Reconnect count metadata is invalid.");
  }
  const metadata = metadataInput;
  if (body?.ended !== undefined && typeof body.ended !== "boolean") {
    return fail(400, "INVALID_END_STATE", "Voice session end state is invalid.");
  }

  try {
    const sessionResponse = await userRest(
      authorization as string,
      `case_voice_sessions?select=id,mode,ended_at&case_id=eq.${caseId}&id=eq.${sessionId}&user_id=eq.${userId}&limit=1`
    );
    if (!sessionResponse.ok) return fail(503, "SESSION_LOOKUP_FAILED", "Could not load the voice session record.");
    const sessions = await sessionResponse.json() as Array<{ id: string; mode: string; ended_at: string | null }>;
    if (!sessions[0]) return fail(404, "SESSION_NOT_FOUND", "Voice session was not found.");
    if (sessions[0].ended_at) return fail(409, "SESSION_ALREADY_ENDED", "This voice session is already complete.");
    if (typeof metadataInput.session_mode === "string" && metadataInput.session_mode !== sessions[0].mode) {
      return fail(400, "INVALID_METADATA", "Voice session mode metadata does not match the saved session.");
    }

    const patchResponse = await userRest(
      authorization as string,
      `case_voice_sessions?case_id=eq.${caseId}&id=eq.${sessionId}&user_id=eq.${userId}`,
      {
        method: "PATCH",
        headers: { Prefer: "return=minimal" },
        body: JSON.stringify({
          transcript,
          ...(typeof body?.model_used === "string" ? { model_used: body.model_used } : {}),
          metadata,
          ...(body?.ended === true ? { ended_at: new Date().toISOString() } : {}),
        }),
      }
    );
    if (!patchResponse.ok) return fail(503, "SESSION_SAVE_FAILED", "Could not save this voice transcript.");
    return NextResponse.json({ session_id: sessionId, saved_turns: transcript.length, ended: body?.ended === true }, { headers: NO_STORE });
  } catch {
    return fail(503, "SESSION_SAVE_FAILED", "Could not save this voice transcript.");
  }
}
