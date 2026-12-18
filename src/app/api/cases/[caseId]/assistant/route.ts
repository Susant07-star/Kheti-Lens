import { NextResponse } from "next/server";
import { getGeminiServerConfig, getSupabaseServerConfig } from "@/lib/server/env";
import { requireSupabaseUserId, supabaseRest } from "@/lib/server/supabase-rest";

const NO_STORE = { "Cache-Control": "no-store" } as const;
const MAX_MESSAGE = 2_000;
const MAX_HISTORY = 12;
const MODEL_URL = "https://generativelanguage.googleapis.com/v1beta/models";

type CaseRow = { id: string; farmer_id: string; farmer_report: unknown };
type AdviserReport = {
  id: string;
  version: number;
  adviser_summary: string;
  medication_decision: "prescribed" | "not_needed" | "more_information_required";
  medication_details: unknown[];
};
type CaseMessage = { sender_type: string; body: string; created_at: string };

function errorResponse(status: number, code: string, error: string) {
  return NextResponse.json({ code, error }, { status, headers: NO_STORE });
}

function validId(value: string) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

async function userRest(path: string, bearer: string, method: string, body?: unknown) {
  const config = getSupabaseServerConfig();
  if (!config) throw new Error("Supabase is not configured.");
  return fetch(`${config.url}/rest/v1/${path}`, {
    method,
    headers: {
      apikey: config.anonKey,
      Authorization: bearer,
      "Content-Type": "application/json",
      ...(method === "POST" ? { Prefer: "return=minimal" } : {}),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    cache: "no-store",
  });
}

async function createGroundedReply(
  message: string,
  history: CaseMessage[],
  farmerReport: unknown,
  adviserReport: AdviserReport
): Promise<string> {
  const config = getGeminiServerConfig();
  const source = JSON.stringify({ farmer_report: farmerReport, adviser_report: adviserReport });
  const prompt = [
    "Answer the farmer in the language used in their latest message.",
    "Use only facts stated in the supplied case report and approved adviser report.",
    "The approved adviser report is authoritative. Never diagnose, infer, add treatment, dosage, frequency, timing, or safety instructions.",
    "Return exactly one short quote copied verbatim from the supplied reports that helps answer the latest question. If none directly answers it, return an empty string.",
    "Conversation is only context for resolving references. Do not use it as evidence.",
    `Same-ticket conversation (latest last): ${JSON.stringify(history.map(({ sender_type, body }) => ({ sender_type, body })))}`,
    `Latest farmer question: ${message}`,
    `Allowed report text: ${source}`,
  ].join("\n\n");
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const response = await fetch(
      `${MODEL_URL}/${config.triagePrimaryModel}:generateContent`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": config.apiKeys[0] },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }] }),
        signal: controller.signal,
        cache: "no-store",
      }
    );
    if (!response.ok) return "";
    const payload = (await response.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string; thought?: boolean }> } }>;
    };
    const quote = payload.candidates?.[0]?.content?.parts
      ?.filter((part) => !part.thought && typeof part.text === "string")
      .map((part) => part.text as string).join("").trim() ?? "";
    return quote && source.includes(quote) ? quote : "";
  } catch {
    return "";
  } finally {
    clearTimeout(timeout);
  }
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ caseId: string }> }
) {
  const { caseId } = await params;
  if (!validId(caseId)) return errorResponse(400, "INVALID_CASE_ID", "Ticket ID is invalid.");
  const authorization = request.headers.get("authorization");
  let farmerId: string;
  try {
    farmerId = await requireSupabaseUserId(authorization);
  } catch {
    return errorResponse(401, "AUTH_REQUIRED", "Sign in to continue.");
  }

  let payload: unknown;
  try { payload = await request.json(); } catch {
    return errorResponse(400, "INVALID_JSON", "Request body must be valid JSON.");
  }
  const message = (payload as { message?: unknown } | null)?.message;
  if (typeof message !== "string" || !message.trim() || message.trim().length > MAX_MESSAGE) {
    return errorResponse(400, "INVALID_MESSAGE", `Message must be 1–${MAX_MESSAGE} characters.`);
  }
  const bearer = authorization as string;

  try {
    const caseResponse = await userRest(
      `farmer_cases?select=id,farmer_id,farmer_report&id=eq.${caseId}&limit=1`, bearer, "GET"
    );
    if (!caseResponse.ok) return errorResponse(503, "CASE_LOOKUP_FAILED", "Could not load this ticket.");
    const cases = await caseResponse.json() as CaseRow[];
    const ticket = cases[0];
    if (!ticket || ticket.farmer_id !== farmerId) {
      return errorResponse(404, "CASE_NOT_FOUND", "Ticket was not found.");
    }

    const reportsResponse = await userRest(
      `adviser_reports?select=id,version,adviser_summary,medication_decision,medication_details&case_id=eq.${caseId}&status=eq.approved&order=version.desc&limit=1`,
      bearer, "GET"
    );
    if (!reportsResponse.ok) return errorResponse(503, "REPORT_LOOKUP_FAILED", "Could not load the approved adviser report.");
    const reports = await reportsResponse.json() as AdviserReport[];

    const historyResponse = await userRest(
      `case_messages?select=sender_type,body,created_at&case_id=eq.${caseId}&order=created_at.desc&limit=${MAX_HISTORY}`,
      bearer, "GET"
    );
    if (!historyResponse.ok) return errorResponse(503, "HISTORY_LOOKUP_FAILED", "Could not load this ticket's conversation.");
    const history = (await historyResponse.json() as CaseMessage[]).reverse();

    const insertFarmer = await userRest("case_messages", bearer, "POST", {
      case_id: caseId, author_id: farmerId, sender_type: "farmer", body: message.trim(),
    });
    if (!insertFarmer.ok) return errorResponse(503, "MESSAGE_SAVE_FAILED", "Could not save your message. Please retry.");

    const report = reports[0];
    let reply: string;
    let replyKind: "waiting_for_adviser" | "approved_report_excerpt" | "adviser_follow_up";
    if (!report) {
      reply = "Your question has been sent to the adviser assigned to this ticket. I’ll be able to explain their guidance after they approve a report.";
      replyKind = "waiting_for_adviser";
    } else if (/medicine|medication|dose|dosage|spray|pesticide|औषधि|मात्रा/i.test(message)) {
      const decisions = {
        prescribed: "The adviser’s approved report lists this medication information:",
        not_needed: "The adviser’s approved report says medication is not needed.",
        more_information_required: "The adviser’s approved report says more information is required before deciding about medication.",
      };
      reply = `${decisions[report.medication_decision]}${report.medication_details.length ? ` ${JSON.stringify(report.medication_details)}` : ""}`;
      replyKind = "approved_report_excerpt";
    } else {
      const quote = await createGroundedReply(message.trim(), history, ticket.farmer_report, report);
      reply = quote || "I can’t find an answer to that in the adviser-approved report. I’ve sent your follow-up to the adviser for this ticket.";
      replyKind = quote ? "approved_report_excerpt" : "adviser_follow_up";
    }

    const aiSave = await supabaseRest("case_messages", {
      method: "POST",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ case_id: caseId, author_id: null, sender_type: "ai", body: reply }),
    });
    if (!aiSave.ok) return errorResponse(503, "REPLY_SAVE_FAILED", "Your message was received, but the reply could not be saved. Reload the ticket to retry.");
    return NextResponse.json({ caseId, reply, replyKind, reportVersion: report?.version ?? null }, { headers: NO_STORE });
  } catch {
    return errorResponse(503, "ASSISTANT_UNAVAILABLE", "Ticket assistant is temporarily unavailable. Please retry.");
  }
}
