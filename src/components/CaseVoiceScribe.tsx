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

export function CaseVoiceScribe({ caseId, onDraftReady }: Props) {
  const [connectionState, setConnectionState] = useState<LiveConnectionState>("idle");
  const [transcript, setTranscript] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const clientRef = useRef<LiveVoiceSessionClient | null>(null);
  const transcriptRef = useRef("");

  useEffect(() => () => clientRef.current?.disconnect(), []);

  async function startScribe() {
    clientRef.current?.disconnect();
    clientRef.current = null;
    setNotice(null);
    setTranscript("");
    transcriptRef.current = "";
    const client = getSupabaseBrowserClient();
    const { data: { session } } = await client.auth.getSession();
    if (!session?.access_token || session.user.is_anonymous) {
      setNotice("Sign in again with your approved adviser account to start the scribe.");
      return;
    }

    const sessionClient = new LiveVoiceSessionClient({
      onStateChange: (state, detail) => {
        setConnectionState(state);
        if (state === "error") setNotice(detail?.error ?? "Voice session could not connect.");
      },
      onTranscriptChunk: (speaker, text) => {
        if (speaker !== "farmer") return;
        const addition = text.trim();
        if (!addition) return;
        transcriptRef.current = `${transcriptRef.current}${transcriptRef.current ? " " : ""}${addition}`.slice(0, 8_000);
        setTranscript(transcriptRef.current);
      },
    });
    clientRef.current = sessionClient;
    await sessionClient.connect({
      language: "ne",
      tokenEndpoint: `/api/cases/${caseId}/live-token`,
      authorizationToken: session.access_token,
      greetOnConnect: true,
      greetingText: "Greet the agricultural adviser briefly, explain that you are only taking notes for a draft, and ask them to describe their observations. Do not suggest a diagnosis or treatment.",
    });
  }

  async function finishAndPrepareDraft() {
    const capturedTranscript = transcriptRef.current.trim();
    clientRef.current?.disconnect();
    clientRef.current = null;
    if (!capturedTranscript) {
      setNotice("No adviser speech was transcribed. Try again or write the report manually.");
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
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
        Audio streams to Gemini Live and is not saved by Kheti Lens. The transcript is sent to prepare the draft. Only a report you approve is delivered to the farmer.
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
