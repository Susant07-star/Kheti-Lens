"use client";

import { useState } from "react";
import {
  AlertCircle,
  CameraOff,
  Check,
  ChevronDown,
  Edit3,
  Loader2,
  Mic,
  MicOff,
  PhoneOff,
  Radio,
  RefreshCw,
  Send,
  Sparkles,
  X,
} from "lucide-react";
import { t } from "@/data/i18n";
import type { LiveConnectionState } from "@/types/live";
import type {
  CapturedEvidenceFrame,
  EvidenceLedgerEntry,
  Language,
  TranscriptTurn,
} from "@/types/ui";

interface VoiceQaLedgerStepProps {
  language: Language;
  micMuted: boolean;
  liveState: LiveConnectionState;
  liveModelUsed: string | null;
  liveError: string | null;
  evidenceFrames: CapturedEvidenceFrame[];
  ledger: EvidenceLedgerEntry[];
  transcript: TranscriptTurn[];
  farmerNotes: string;
  productHelpMode: boolean;
  isSubmittingTriage: boolean;
  triageError: string | null;
  onStartLiveVoice: () => void;
  onReconnectLiveVoice: () => void;
  onDisconnectLiveVoice: () => void;
  onSendLiveText: (message: string) => boolean;
  onToggleMute: () => void;
  onFarmerNotesChange: (val: string) => void;
  onAddFarmerFact: (factText: string) => string;
  onRemoveFarmerFact: (entryId: string) => void;
  onEditTranscriptTurn: (turnId: string, updatedText: string) => void;
  onDeleteFrame: (frameId: string) => void;
  onCancelCase: () => void;
  onRunFinalTriage: () => Promise<void>;
  onOpenProductLabelCamera: () => void;
}

const SYMPTOM_CHIPS = [
  { id: "2_3_days", en: "Started 2–3 days ago", ne: "२–३ दिनदेखि देखियो" },
  { id: "few_plants", en: "Only a few plants", ne: "केही बोटमा मात्र" },
  { id: "spreading", en: "Spreading fast", ne: "छिटो फैलिँदैछ" },
  { id: "wet_weather", en: "After rain / heavy dew", ne: "वर्षा वा शीतपछि" },
  { id: "no_spray", en: "No spray used yet", ne: "विषादी छरेको छैन" },
];

export function VoiceQaLedgerStep({
  language,
  micMuted,
  liveState,
  liveModelUsed,
  liveError,
  evidenceFrames,
  ledger,
  transcript,
  farmerNotes,
  productHelpMode,
  isSubmittingTriage,
  triageError,
  onStartLiveVoice,
  onReconnectLiveVoice,
  onDisconnectLiveVoice,
  onSendLiveText,
  onToggleMute,
  onFarmerNotesChange,
  onAddFarmerFact,
  onRemoveFarmerFact,
  onEditTranscriptTurn,
  onDeleteFrame,
  onCancelCase,
  onRunFinalTriage,
  onOpenProductLabelCamera,
}: VoiceQaLedgerStepProps) {
  const copy = t(language);
  const [selectedChipLedgerIds, setSelectedChipLedgerIds] = useState<
    Record<string, string>
  >({});
  const [showLog, setShowLog] = useState(true);
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState("");
  const [liveTextInput, setLiveTextInput] = useState("");

  const isConnecting =
    liveState === "provisioning_token" ||
    liveState === "connecting" ||
    liveState === "reconnecting";
  const isConnected = liveState === "connected";

  const toggleChip = (chip: (typeof SYMPTOM_CHIPS)[number]) => {
    const entryId = selectedChipLedgerIds[chip.id];
    if (entryId) {
      onRemoveFarmerFact(entryId);
      setSelectedChipLedgerIds((prev) => {
        const next = { ...prev };
        delete next[chip.id];
        return next;
      });
      return;
    }

    const newEntryId = onAddFarmerFact(chip.en);
    setSelectedChipLedgerIds((prev) => ({ ...prev, [chip.id]: newEntryId }));
  };

  const handleSendTextSubmit = () => {
    const trimmed = liveTextInput.trim();
    if (!trimmed) return;
    if (onSendLiveText(trimmed)) {
      setLiveTextInput("");
    }
  };

  const statusSubtitle = (() => {
    if (liveState === "provisioning_token" || liveState === "connecting") {
      return language === "ne"
        ? "सुरक्षित टोकनबाट Gemini Live आवाज जोडिँदै..."
        : "Connecting voice-only Gemini Live session...";
    }
    if (liveState === "reconnecting") {
      return language === "ne"
        ? "सत्र पुनः जडान हुँदैछ..."
        : "Reconnecting Live voice session...";
    }
    if (isConnected) {
      return language === "ne"
        ? `आवाज सक्रिय (${liveModelUsed ?? "Live"}) · क्यामेरा बन्द`
        : `Voice live (${liveModelUsed ?? "Live"}) · Camera streaming off`;
    }
    return copy.qaSub;
  })();

  return (
    <div className="space-y-4">
      {/* Voice-Only Gemini Live Session Control Card */}
      <div className="rounded-2xl bg-[#0F3D2E] p-4 text-white shadow-sm">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-2.5">
            {isConnected ? (
              <span className="relative flex h-3 w-3 shrink-0">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-300 opacity-75" />
                <span className="relative inline-flex h-3 w-3 rounded-full bg-emerald-400" />
              </span>
            ) : isConnecting ? (
              <Loader2 className="h-4 w-4 shrink-0 animate-spin text-emerald-300" />
            ) : (
              <CameraOff className="h-4 w-4 shrink-0 text-emerald-300" />
            )}
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold">
                {copy.qaTitle}
              </div>
              <div className="truncate text-[11px] text-emerald-100/85">
                {statusSubtitle}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {isConnected ? (
              <>
                <button
                  type="button"
                  onClick={onToggleMute}
                  aria-label={micMuted ? "Unmute microphone" : "Mute microphone"}
                  className={`flex h-10 w-10 items-center justify-center rounded-xl transition ${
                    micMuted ? "bg-rose-600 text-white" : "bg-white/15 text-white"
                  }`}
                >
                  {micMuted ? (
                    <MicOff className="h-4 w-4" />
                  ) : (
                    <Mic className="h-4 w-4 text-emerald-300" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={onDisconnectLiveVoice}
                  aria-label="End Live voice session"
                  className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 text-rose-200 transition hover:bg-rose-600 hover:text-white"
                >
                  <PhoneOff className="h-4 w-4" />
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={isConnecting}
                onClick={
                  liveState === "error" ? onReconnectLiveVoice : onStartLiveVoice
                }
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-emerald-400 px-3.5 text-xs font-extrabold text-[#0F3D2E] transition hover:bg-emerald-300 disabled:opacity-50"
              >
                {isConnecting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : liveState === "error" ? (
                  <RefreshCw className="h-3.5 w-3.5" />
                ) : (
                  <Radio className="h-3.5 w-3.5" />
                )}
                {liveState === "error"
                  ? language === "ne"
                    ? "पुनः जोड्नुहोस्"
                    : "Reconnect"
                  : language === "ne"
                    ? "आवाज सुरु गर्नुहोस्"
                    : "Start Voice"}
              </button>
            )}
          </div>
        </div>

        {/* Optional text message into active Live voice session (handy in noisy rooms or without mic) */}
        {isConnected && (
          <div className="mt-3 flex items-center gap-2 border-t border-white/10 pt-3">
            <input
              type="text"
              value={liveTextInput}
              onChange={(e) => setLiveTextInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  handleSendTextSubmit();
                }
              }}
              placeholder={
                language === "ne"
                  ? "बोल्नुहोस् वा यहाँ टाइप गरी पठाउनुहोस्..."
                  : "Speak into your mic, or type to ask Live voice..."
              }
              className="h-9 flex-1 rounded-xl bg-white/10 px-3 text-xs text-white placeholder:text-emerald-100/60 focus:bg-white/15 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleSendTextSubmit}
              disabled={!liveTextInput.trim()}
              aria-label="Send message to Live session"
              className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-400 text-[#0F3D2E] disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>

      {/* Visible Live Voice Connection Error State */}
      {liveError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-3 rounded-2xl bg-rose-50 px-4 py-3 text-xs text-rose-950 ring-1 ring-rose-200"
        >
          <div className="flex items-start gap-2">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
            <div>
              <div className="font-extrabold">
                {language === "ne"
                  ? "Live आवाज जडान समस्या"
                  : "Live Voice Connection Issue"}
              </div>
              <p className="mt-0.5 text-[11px] text-rose-800">{liveError}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onReconnectLiveVoice}
            className="shrink-0 rounded-xl bg-rose-700 px-3 py-1.5 text-[11px] font-bold text-white hover:bg-rose-800"
          >
            {language === "ne" ? "फेरि प्रयास" : "Retry"}
          </button>
        </div>
      )}

      {/* Quick Tap Symptom Chips + Short Note */}
      {!productHelpMode && <section className="rounded-3xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:p-5">
        <div className="text-xs font-extrabold uppercase tracking-wide text-stone-400">
          {language === "ne" ? "तपाईंले के देख्नुभयो?" : "What did you notice?"}
        </div>

        <div className="mt-2.5 flex flex-wrap gap-2">
          {SYMPTOM_CHIPS.map((chip) => {
            const active = Boolean(selectedChipLedgerIds[chip.id]);
            return (
              <button
                key={chip.id}
                type="button"
                aria-pressed={active}
                onClick={() => toggleChip(chip)}
                className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition active:scale-95 ${
                  active
                    ? "bg-[#0F3D2E] text-white shadow-xs"
                    : "bg-stone-100 text-stone-700 hover:bg-stone-200/70"
                }`}
              >
                {active && <Check className="h-3.5 w-3.5 text-emerald-300" />}
                {language === "ne" ? chip.ne : chip.en}
              </button>
            );
          })}
        </div>

        <input
          type="text"
          value={farmerNotes}
          onChange={(e) => onFarmerNotesChange(e.target.value)}
          placeholder={
            language === "ne"
              ? "थप केही भन्नु छ? (ऐच्छिक)..."
              : "Anything else to note? (Optional)..."
          }
          className="mt-3.5 h-11 w-full rounded-xl border border-stone-200 bg-stone-50 px-3.5 text-xs font-medium text-stone-900 focus:border-[#0F3D2E] focus:bg-white focus:outline-none"
        />
      </section>}

      {/* Captured Photos Strip */}
      <section className="flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3 shadow-xs ring-1 ring-stone-200/80">
        {evidenceFrames.length > 0 ? (
          <div className="flex items-center gap-2 overflow-x-auto">
            {evidenceFrames.map((f) => (
              <div
                key={f.id}
                className="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl"
              >
                <img
                  src={f.dataUrl}
                  alt={f.requestedPart}
                  className="h-full w-full object-cover"
                />
                <button
                  type="button"
                  aria-label={`Remove ${f.requestedPart}`}
                  onClick={() => onDeleteFrame(f.id)}
                  className="absolute top-0.5 right-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-black/70 text-white"
                >
                  <X className="h-2.5 w-2.5" />
                </button>
              </div>
            ))}
            <span className="text-xs font-bold text-stone-500">
              {evidenceFrames.length}/6{" "}
              {language === "ne" ? "फोटो" : "photos"}
            </span>
          </div>
        ) : (
          <span className="text-xs font-medium text-stone-500">
            {language === "ne" ? "कुनै फोटो छानिएको छैन" : "0 photos attached"}
          </span>
        )}

        <button
          type="button"
          onClick={onCancelCase}
          className="shrink-0 text-xs font-bold text-rose-700 hover:underline"
        >
          {language === "ne" ? "रद्द" : "Reset"}
        </button>
      </section>

      {/* Collapsible Transcript & Evidence Log */}
      <div className="overflow-hidden rounded-2xl bg-white shadow-xs ring-1 ring-stone-200/80">
        <button
          type="button"
          aria-expanded={showLog}
          onClick={() => setShowLog((v) => !v)}
          className="flex w-full items-center justify-between px-4 py-3 text-xs font-bold text-stone-600 hover:bg-stone-50"
        >
          <span>
            {language === "ne"
              ? `वार्तालाप र प्रमाण रेकर्ड (${transcript.length + ledger.length})`
              : `Transcript & Evidence Log (${transcript.length + ledger.length})`}
          </span>
          <ChevronDown
            className={`h-4 w-4 transition-transform ${
              showLog ? "rotate-180" : ""
            }`}
          />
        </button>

        {showLog && (
          <div className="max-h-60 space-y-2 overflow-y-auto border-t border-stone-100 bg-stone-50/60 p-3 text-xs">
            {transcript.length === 0 && ledger.length === 0 && (
              <p className="py-2 text-center text-[11px] text-stone-400">
                {language === "ne"
                  ? "आवाज वार्तालाप सुरु भएपछि ट्रान्सक्रिप्ट यहाँ देखिनेछ।"
                  : "Live voice transcripts will appear here once you start speaking."}
              </p>
            )}

            {transcript.map((turn) => (
              <div
                key={turn.id}
                className="rounded-xl bg-white p-2.5 ring-1 ring-stone-200/70"
              >
                <div className="flex items-center justify-between text-[10px] font-bold text-stone-400">
                  <span>
                    {turn.speaker.toUpperCase()}
                    {turn.corrected ? " · EDITED" : ""}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditingTurnId(turn.id);
                      setEditingDraft(turn.text);
                    }}
                    className="inline-flex items-center gap-1 text-emerald-800"
                  >
                    <Edit3 className="h-3 w-3" /> Edit
                  </button>
                </div>
                {editingTurnId === turn.id ? (
                  <div className="mt-1.5 flex gap-1.5">
                    <input
                      value={editingDraft}
                      onChange={(e) => setEditingDraft(e.target.value)}
                      className="flex-1 rounded-lg border border-stone-300 px-2 py-1 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        onEditTranscriptTurn(
                          turn.id,
                          editingDraft.trim() || turn.text
                        );
                        setEditingTurnId(null);
                      }}
                      className="rounded-lg bg-[#0F3D2E] px-2.5 py-1 text-[11px] font-bold text-white"
                    >
                      Save
                    </button>
                  </div>
                ) : (
                  <p className="mt-1 text-stone-800">{turn.text}</p>
                )}
              </div>
            ))}

            {ledger.slice(0, 10).map((item) => (
              <div
                key={item.id}
                className="flex items-start justify-between gap-2 rounded-xl bg-white/80 px-2.5 py-2 text-[11px] text-stone-600 ring-1 ring-stone-200/50"
              >
                <span className="truncate font-medium">{item.label}</span>
                <span className="shrink-0 font-mono text-[10px] text-stone-400">
                  {new Date(item.timestamp).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      {!productHelpMode && triageError && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 ring-1 ring-amber-200"
        >
          {triageError}
        </div>
      )}

      {productHelpMode ? (
        <section className="space-y-3 rounded-3xl bg-amber-50 p-4 ring-1 ring-amber-200">
          <div>
            <h3 className="text-sm font-extrabold text-amber-950">
              {language === "ne" ? "विषादीको लेबल सहायता" : "Product label help"}
            </h3>
            <p className="mt-1 text-xs leading-5 text-amber-900">
              {language === "ne"
                ? "लेबलको अर्को भाग देखाउन क्यामेरा खोल्नुहोस्। Live आवाज सत्र जारी रहनेछ।"
                : "Open the camera to show another part of the label. Your Live voice session will continue."}
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenProductLabelCamera}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-[#0F3D2E] px-4 text-sm font-extrabold text-white"
          >
            {language === "ne" ? "लेबल क्यामेरामा देखाउनुहोस्" : "Show label to camera"}
          </button>
        </section>
      ) : (
        <button
          type="button"
          disabled={isSubmittingTriage}
          onClick={() => void onRunFinalTriage()}
          className="flex h-14 w-full items-center justify-center gap-2 rounded-2xl bg-[#0F3D2E] text-base font-extrabold text-white shadow-lg shadow-[#0F3D2E]/20 transition active:scale-99 hover:bg-[#175943] disabled:opacity-50"
        >
          {isSubmittingTriage ? (
            <>
              <Loader2 className="h-5 w-5 animate-spin" />
              {copy.analyzing}
            </>
          ) : (
            <>
              <Sparkles className="h-5 w-5" />
              {copy.runTriage}
            </>
          )}
        </button>
      )}
    </div>
  );
}
