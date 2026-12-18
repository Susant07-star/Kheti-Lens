"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Mic } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";
import { LiveVoiceSessionClient } from "@/lib/client/live-voice-client";
import type { LiveConnectionState } from "@/types/live";

type VoiceTurn = { speaker: "farmer" | "assistant"; text: string };
type SavedSession = {
  id: string;
  model_used: string | null;
  prompt_version: string | null;
  context_snapshot: string;
  metadata: { provider?: string; reconnect_count?: number };
  transcript: VoiceTurn[];
  started_at: string;
  ended_at: string | null;
};

const STATE_LABELS: Record<LiveConnectionState, string> = {
  idle: "Ready when you are",
  provisioning_token: "Connecting securely…",
  connecting: "Opening voice session…",
  connected: "Connected · ask about this ticket",
  reconnecting: "Reconnecting…",
  disconnected: "Voice session ended",
  error: "Voice session stopped",
};

function boundedVoiceTurns(turns: VoiceTurn[]) {
  let remaining = 16_000;
  const result: VoiceTurn[] = [];
  for (const turn of turns.slice(-80).reverse()) {
    if (remaining <= 0) break;
    const text = turn.text.slice(-Math.min(4_000, remaining));
    result.push({ speaker: turn.speaker, text });
    remaining -= text.length;
  }
  return result.reverse();
}

export function CaseVoiceFollowUp({ caseId }: Readonly<{ caseId: string }>) {
  const [state, setState] = useState<LiveConnectionState>("idle");
  const [turns, setTurns] = useState<VoiceTurn[]>([]);
  const [savedSessions, setSavedSessions] = useState<SavedSession[]>([]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const clientRef = useRef<LiveVoiceSessionClient | null>(null);
  const sessionIdRef = useRef<string | null>(null);
  const authTokenRef = useRef<string | null>(null);
  const turnsRef = useRef<VoiceTurn[]>([]);
  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const reconnectCountRef = useRef(0);

  const loadSavedSessions = useCallback(async (authorizationToken: string) => {
    const response = await fetch(`/api/cases/${caseId}/voice-context`, {
      headers: { Authorization: `Bearer ${authorizationToken}` },
      cache: "no-store",
    });
    const payload = await response.json().catch(() => null) as { voice_sessions?: unknown; error?: unknown } | null;
    if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : "Could not load saved ticket voice sessions.");
    const sessions = Array.isArray(payload?.voice_sessions) ? payload.voice_sessions as SavedSession[] : [];
    setSavedSessions(sessions);
  }, [caseId]);

  useEffect(() => {
    let active = true;
    void (async () => {
      const client = getSupabaseBrowserClient();
      const { data: { session } } = await client.auth.getSession();
      if (!session?.access_token || session.user.is_anonymous) return;
      try {
        await loadSavedSessions(session.access_token);
      } catch (error) {
        if (active) setNotice(error instanceof Error ? error.message : "Could not load saved voice sessions.");
      }
    })();
    return () => {
      active = false;
      clientRef.current?.disconnect();
    };
  }, [loadSavedSessions]);

  const persistSnapshot = useCallback((ended: boolean) => {
    const sessionId = sessionIdRef.current;
    const authorizationToken = authTokenRef.current;
    const voiceClient = clientRef.current;
    if (!sessionId || !authorizationToken) return Promise.reject(new Error("Voice session record is unavailable."));
    const snapshot = turnsRef.current.map((turn) => ({ ...turn }));
    const save = async () => {
      const response = await fetch(`/api/cases/${caseId}/voice-sessions/${sessionId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authorizationToken}` },
        body: JSON.stringify({
          transcript: snapshot,
          model_used: voiceClient?.getModelUsed(),
          metadata: { provider: "gemini_live", audio_saved: false, reconnect_count: reconnectCountRef.current },
          ended,
        }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null) as { error?: unknown } | null;
      if (!response.ok) throw new Error(typeof payload?.error === "string" ? payload.error : "Could not save the ticket voice transcript.");
    };
    const next = saveQueueRef.current.then(save);
    saveQueueRef.current = next.catch(() => undefined);
    return next;
  }, [caseId]);

  async function startVoice() {
    clientRef.current?.disconnect();
    clientRef.current = null;
    sessionIdRef.current = null;
    saveQueueRef.current = Promise.resolve();
    reconnectCountRef.current = 0;
    turnsRef.current = [];
    setTurns([]);
    setNotice(null);
    const authClient = getSupabaseBrowserClient();
    const { data: { session } } = await authClient.auth.getSession();
    if (!session?.access_token || session.user.is_anonymous) {
      setNotice("Sign in again to reopen voice help for this ticket.");
      return;
    }
    authTokenRef.current = session.access_token;
    setBusy(true);
    try {
      const response = await fetch(`/api/cases/${caseId}/voice-sessions`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ mode: "farmer_follow_up" }),
        cache: "no-store",
      });
      const payload = await response.json().catch(() => null) as { id?: unknown; error?: unknown } | null;
      if (!response.ok || typeof payload?.id !== "string") {
        throw new Error(typeof payload?.error === "string" ? payload.error : "Could not create this ticket voice session.");
      }
      sessionIdRef.current = payload.id;

      const voiceClient = new LiveVoiceSessionClient({
        onStateChange: (nextState, detail) => {
          setState(nextState);
          if (nextState === "reconnecting") reconnectCountRef.current += 1;
          if (nextState === "error") {
            setNotice(detail?.error ?? "Voice session could not connect.");
            void persistSnapshot(true).catch(() => undefined);
          }
        },
        onTranscriptChunk: (speaker, text) => {
          const addition = text.trim();
          if (!addition) return;
          const role = speaker === "farmer" ? "farmer" : "assistant";
          const existing = turnsRef.current.at(-1);
          if (existing?.speaker === role) existing.text = `${existing.text} ${addition}`.trim().slice(-4_000);
          else turnsRef.current.push({ speaker: role, text: addition.slice(0, 4_000) });
          turnsRef.current = boundedVoiceTurns(turnsRef.current);
          setTurns(turnsRef.current.map((turn) => ({ ...turn })));
        },
        onTurnBoundary: () => {
          void persistSnapshot(false).catch((error) => setNotice(error instanceof Error ? error.message : "Voice transcript checkpoint failed."));
        },
      });
      clientRef.current = voiceClient;
      await voiceClient.connect({
        language: "ne",
        tokenEndpoint: `/api/cases/${caseId}/assistant/live-token`,
        authorizationToken: session.access_token,
        sessionId: payload.id,
        greetOnConnect: true,
        greetingText: "Greet the farmer briefly in Nepali. You are reopening the same crop support ticket. Use only the saved ticket context and latest adviser-approved report. If the question is not answered there, say so and ask them to send the question to the adviser in this ticket.",
      });
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not start voice help.");
      setState("error");
    } finally {
      setBusy(false);
    }
  }

  async function finishVoice() {
    setBusy(true);
    setNotice(null);
    clientRef.current?.disconnect();
    try {
      await persistSnapshot(true);
      clientRef.current = null;
      sessionIdRef.current = null;
      const client = getSupabaseBrowserClient();
      const { data: { session } } = await client.auth.getSession();
      if (session?.access_token) await loadSavedSessions(session.access_token);
      setState("disconnected");
      setNotice("This ticket’s voice transcript and Live session details are saved with its history.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not save the voice transcript. Keep this ticket open and retry.");
    } finally {
      setBusy(false);
    }
  }

  const connecting = state === "provisioning_token" || state === "connecting" || state === "reconnecting";
  const connected = state === "connected";

  return (
    <section className="rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="font-extrabold text-emerald-950">Talk about this case</h3>
          <p className="mt-1 max-w-2xl text-sm leading-5 text-emerald-900/80">Ask in Nepali or English. Voice help uses this ticket’s crop report, saved conversation, and latest approved adviser response.</p>
        </div>
        <span role="status" className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-emerald-900">{STATE_LABELS[state]}</span>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        {!connected && <button type="button" onClick={() => void startVoice()} disabled={connecting || busy} className="flex min-h-11 items-center gap-2 rounded-xl bg-emerald-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50"><Mic size={17} aria-hidden="true" />{connecting ? "Connecting…" : "Talk to AI again"}</button>}
        {connected && <button type="button" onClick={() => void finishVoice()} disabled={busy} className="min-h-11 rounded-xl border border-emerald-900 px-4 py-2 text-sm font-bold text-emerald-900 disabled:opacity-50">{busy ? "Saving conversation…" : "End and save conversation"}</button>}
      </div>
      <p className="mt-3 text-xs leading-5 text-stone-600">Audio is processed by Gemini Live but is not stored. Spoken transcripts and the model/session details are saved to this ticket. The assistant explains only approved adviser guidance and will refer unanswered questions back to the adviser.</p>
      {turns.length > 0 && <div className="mt-3 max-h-64 space-y-2 overflow-y-auto rounded-xl bg-white p-3">{turns.map((turn, index) => <p key={`${index}-${turn.speaker}`} className="whitespace-pre-wrap text-sm leading-6 text-stone-700"><strong className="capitalize">{turn.speaker}:</strong> {turn.text}</p>)}</div>}
      {savedSessions.length > 0 && <details className="mt-3 rounded-xl bg-white p-3"><summary className="cursor-pointer text-sm font-semibold text-stone-800">Saved voice sessions ({savedSessions.length})</summary><div className="mt-3 max-h-72 space-y-3 overflow-y-auto">{savedSessions.map((saved) => <article key={saved.id} className="border-t border-stone-100 pt-3"><p className="text-xs text-stone-500">{new Date(saved.started_at).toLocaleString()} · {saved.metadata?.provider ?? "gemini_live"} · {saved.model_used ?? "model unavailable"}{saved.prompt_version ? ` · ${saved.prompt_version}` : ""}{typeof saved.metadata?.reconnect_count === "number" ? ` · ${saved.metadata.reconnect_count} reconnects` : ""}{saved.ended_at ? " · complete" : " · interrupted"}</p>{saved.transcript.map((turn, index) => <p key={`${saved.id}-${index}`} className="mt-1 whitespace-pre-wrap text-sm leading-5 text-stone-700"><strong className="capitalize">{turn.speaker}:</strong> {turn.text}</p>)}{saved.context_snapshot && <details className="mt-2 rounded-lg bg-stone-50 p-2"><summary className="cursor-pointer text-xs font-semibold text-stone-700">Case context supplied to Live</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs text-stone-600">{saved.context_snapshot}</pre></details>}</article>)}</div></details>}
      {notice && <p role="status" className="mt-3 rounded-xl bg-white p-3 text-sm leading-5 text-stone-700">{notice}</p>}
    </section>
  );
}
