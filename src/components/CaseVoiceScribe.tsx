"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";
import { LiveVoiceSessionClient } from "@/lib/client/live-voice-client";
import type { LiveConnectionState } from "@/types/live";

type Props = Readonly<{
  caseId: string;
  onDraftReady: (summary: string) => void;
}>;

const LIVE_STATES: Record<LiveConnectionState, string> = {
  idle: "Ready when you are",
  provisioning_token: "Connecting securely…",
  connecting: "Opening voice session…",
  connected: "Connected · describe your findings",
  reconnecting: "Reconnecting…",
  disconnected: "Voice session ended",
  error: "Voice session stopped",
};

function boundedVoiceTurns(turns: Array<{ speaker: "adviser" | "assistant"; text: string }>) {
  let remaining = 16_000;
  const result: Array<{ speaker: "adviser" | "assistant"; text: string }> = [];
  for (const turn of turns.slice(-80).reverse()) {
    if (remaining <= 0) break;
    const text = turn.text.slice(-Math.min(4_000, remaining));
    result.push({ speaker: turn.speaker, text });
    remaining -= text.length;
  }
  return result.reverse();
}

export function CaseVoiceScribe({ caseId, onDraftReady }: Props) {
  const [connectionState, setConnectionState] = useState<LiveConnectionState>("idle");
  const [transcript, setTranscript] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const clientRef = useRef<LiveVoiceSessionClient | null>(null);
  const transcriptRef = useRef("");
  const voiceTurnsRef = useRef<Array<{ speaker: "adviser" | "assistant"; text: string }>>([]);
  const voiceSessionIdRef = useRef<string | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const reconnectCountRef = useRef(0);

  useEffect(() => () => clientRef.current?.disconnect(), []);

  async function startScribe() {
    clientRef.current?.disconnect();
    clientRef.current = null;
    setNotice(null);
    setTranscript("");
    transcriptRef.current = "";
    voiceTurnsRef.current = [];
    voiceSessionIdRef.current = null;
    saveQueueRef.current = Promise.resolve();
    reconnectCountRef.current = 0;
    const client = getSupabaseBrowserClient();
    const { data: { session } } = await client.auth.getSession();
    if (!session?.access_token || session.user.is_anonymous) {
      setNotice("Sign in again with your approved adviser account to start the scribe.");
      return;
    }
    authTokenRef.current = session.access_token;
    try {
      const response = await fetch(`/api/cases/${caseId}/voice-sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ mode: "adviser_scribe" }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null) as { id?: unknown; error?: unknown } | null;
      if (!response.ok || typeof payload?.id !== "string") {
        throw new Error(typeof payload?.error === "string" ? payload.error : "Could not create a private voice session record.");
      }
      voiceSessionIdRef.current = payload.id;
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save the voice session.");
      return;
    }

    const saveVoiceSession = (ended: boolean) => {
      const sessionId = voiceSessionIdRef.current;
      const accessToken = authTokenRef.current;
      const voiceClient = clientRef.current;
      if (!sessionId || !accessToken) return Promise.reject(new Error("Voice session record is unavailable."));
      const snapshot = voiceTurnsRef.current.map((turn) => ({ ...turn }));
      const save = async () => {
        const response = await fetch(`/api/cases/${caseId}/voice-sessions/${sessionId}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
          body: JSON.stringify({
            transcript: snapshot,
            model_used: voiceClient?.getModelUsed(),
            metadata: { provider: "gemini_live", session_mode: "adviser_scribe", audio_saved: false, reconnect_count: reconnectCountRef.current },
            ended,
          }),
          cache: "no-store",
        });
        const payload = await response.json().catch(() => null) as { error?: unknown } | null;
        if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : "Could not save the voice transcript.");
      };
      const next = saveQueueRef.current.then(save);
      saveQueueRef.current = next.catch(() => undefined);
      return next;
    };

    const sessionClient = new LiveVoiceSessionClient({
      onStateChange: (state, detail) => {
        setConnectionState(state);
        if (state === "reconnecting") reconnectCountRef.current += 1;
        if (state === "error") {
          setNotice(detail?.error ?? "Voice session could not connect.");
          void saveVoiceSession(true).catch(() => undefined);
        }
      },
      onTranscriptChunk: (speaker, text) => {
        const role = speaker === "farmer" ? "adviser" : "assistant";
        const existing = voiceTurnsRef.current.at(-1);
        if (existing?.speaker === role) existing.text = `${existing.text} ${text.trim()}`.trim().slice(-4_000);
        else voiceTurnsRef.current.push({ speaker: role, text: text.trim().slice(0, 4_000) });
        voiceTurnsRef.current = boundedVoiceTurns(voiceTurnsRef.current);
        if (speaker !== "farmer") return;
        const addition = text.trim();
        if (!addition) return;
        transcriptRef.current = `${transcriptRef.current}${transcriptRef.current ? " " : ""}${addition}`.slice(0, 8_000);
        setTranscript(transcriptRef.current);
      },
      onTurnBoundary: () => {
        void saveVoiceSession(false).catch((error) => setNotice(error instanceof Error ? error.message : "Voice transcript checkpoint failed."));
      },
    });
    clientRef.current = sessionClient;
    await sessionClient.connect({
      language: "ne",
      tokenEndpoint: `/api/cases/${caseId}/live-token`,
      authorizationToken: session.access_token,
      sessionId: voiceSessionIdRef.current ?? undefined,
      greetOnConnect: true,
      greetingText: "Greet the agricultural adviser briefly, explain that you are only taking notes for a draft, and ask them to describe their observations. Do not suggest a diagnosis or treatment.",
    });
  }

  async function finishAndPrepareDraft() {
    const capturedTranscript = transcriptRef.current.trim();
    const voiceClient = clientRef.current;
    voiceClient?.disconnect();
    setBusy(true);
    setNotice(null);
    try {
      const sessionId = voiceSessionIdRef.current;
      const accessTokenForSave = authTokenRef.current;
      if (!sessionId || !accessTokenForSave) throw new Error("The voice session record is unavailable. Start a new session and try again.");
      await saveQueueRef.current;
      const saveResponse = await fetch(`/api/cases/${caseId}/voice-sessions/${sessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessTokenForSave}` },
        body: JSON.stringify({
          transcript: voiceTurnsRef.current,
          model_used: voiceClient?.getModelUsed(),
          metadata: { provider: "gemini_live", session_mode: "adviser_scribe", audio_saved: false, reconnect_count: reconnectCountRef.current },
          ended: true,
        }),
        cache: "no-store",
      });
      const savePayload = await saveResponse.json().catch(() => null) as { error?: unknown } | null;
      if (!saveResponse.ok) throw new Error(typeof savePayload?.error === "string" ? savePayload.error : "Could not save the voice transcript.");
      clientRef.current = null;
      voiceSessionIdRef.current = null;
      if (!capturedTranscript) {
        setNotice("No adviser speech was transcribed. The empty voice session was saved; try again or write the report manually.");
        return;
      }

      const client = getSupabaseBrowserClient();
      const { data: { session } } = await client.auth.getSession();
      if (!session?.access_token) throw new Error("Sign in again to prepare this draft.");
      const response = await fetch(`/api/cases/${caseId}/scribe-draft`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ transcript: capturedTranscript }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null) as { adviser_summary?: unknown; error?: unknown } | null;
      if (!response.ok || typeof payload?.adviser_summary !== "string") {
        throw new Error(typeof payload?.error === "string" ? payload.error : "Could not prepare the draft. You can still edit the transcript below.");
      }
      onDraftReady(payload.adviser_summary);
      setNotice("Draft prepared below. It has not been sent to the farmer; review and edit it before saving or approving.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not prepare the draft.");
    } finally {
      setBusy(false);
    }
  }

  const isConnecting = connectionState === "provisioning_token" || connectionState === "connecting" || connectionState === "reconnecting";
  const isConnected = connectionState === "connected";

  return (
    <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-extrabold text-emerald-950">AI voice scribe</h3>
          <p className="mt-1 max-w-2xl text-sm leading-5 text-emerald-900/80">
            Talk through your own findings. The scribe can ask questions, then prepare an editable draft. It does not make the diagnosis, decide on medicine, or send a report.
          </p>
        </div>
        <span role="status" className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-emerald-900">
          {LIVE_STATES[connectionState]}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {!isConnected && (
          <button type="button" onClick={() => void startScribe()} disabled={isConnecting || busy} className="min-h-11 rounded-xl bg-emerald-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {isConnecting ? "Connecting…" : "Start voice scribe"}
          </button>
        )}
        {isConnected && (
          <button type="button" onClick={() => void finishAndPrepareDraft()} disabled={busy} className="min-h-11 rounded-xl bg-emerald-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
            {busy ? "Preparing draft…" : "Finish and prepare draft"}
          </button>
        )}
      </div>

      <p className="mt-3 text-xs leading-5 text-stone-600">
        Audio streams to Gemini Live and is not saved by Kheti Lens. Voice transcripts, the Live model, and case context are saved privately with this ticket for history and draft preparation. Only a report you approve is delivered to the farmer.
      </p>
      {transcript && (
        <details className="mt-3 rounded-xl bg-white p-3">
          <summary className="cursor-pointer text-sm font-semibold text-stone-800">Review voice transcript</summary>
          <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-stone-700">{transcript}</p>
        </details>
      )}
      {notice && <p role="status" className="mt-3 rounded-xl bg-white p-3 text-sm leading-5 text-stone-700">{notice}</p>}
    </section>
  );
}
