import { NextResponse } from "next/server";
import { getSupabaseServerConfig } from "@/lib/server/env";
import { requireSupabaseUserId } from "@/lib/server/supabase-rest";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  const mode = (payload as { mode?: unknown } | null)?.mode;
  if (mode !== "farmer_follow_up" && mode !== "adviser_scribe") {
    return fail(400, "INVALID_SESSION_MODE", "Voice session mode is invalid.");
  }

  try {
    const caseResponse = await userRest(
      authorization as string,
      `farmer_cases?select=id,farmer_id&id=eq.${caseId}&limit=1`
    );
    if (!caseResponse.ok) return fail(503, "CASE_LOOKUP_FAILED", "Could not confirm ticket access.");
    const cases = await caseResponse.json() as Array<{ id: string; farmer_id: string }>;
    const ticket = cases[0];
    if (!ticket) return fail(404, "CASE_NOT_FOUND", "Ticket was not found.");
    if ((mode === "farmer_follow_up") !== (ticket.farmer_id === userId)) {
      return fail(403, "SESSION_ACCESS_DENIED", "This voice session mode is not available for your ticket role.");
    }

    const insertResponse = await userRest(
      authorization as string,
      "case_voice_sessions?select=id,started_at",
      {
        method: "POST",
        headers: { Prefer: "return=representation" },
        body: JSON.stringify({ case_id: caseId, user_id: userId, mode }),
      }
    );
    if (!insertResponse.ok) return fail(503, "SESSION_CREATE_FAILED", "Could not save the voice session record.");
    const rows = await insertResponse.json() as Array<{ id: string; started_at: string }>;
    if (!rows[0]) return fail(503, "SESSION_CREATE_FAILED", "Voice session record was not returned.");
    return NextResponse.json(rows[0], { status: 201, headers: NO_STORE });
  } catch {
    return fail(503, "SESSION_CREATE_FAILED", "Could not save the voice session record.");
  }
}
