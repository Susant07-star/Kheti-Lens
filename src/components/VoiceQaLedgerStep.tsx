"use client";

import { useState } from "react";
import {
  CameraOff,
  Check,
  ChevronDown,
  Edit3,
  Loader2,
  Mic,
  MicOff,
  Sparkles,
  X,
} from "lucide-react";
import { t } from "@/data/i18n";
import type {
  CapturedEvidenceFrame,
  EvidenceLedgerEntry,
  Language,
  TranscriptTurn,
} from "@/types/ui";

interface VoiceQaLedgerStepProps {
  language: Language;
  micMuted: boolean;
  evidenceFrames: CapturedEvidenceFrame[];
  ledger: EvidenceLedgerEntry[];
  transcript: TranscriptTurn[];
  farmerNotes: string;
  isSubmittingTriage: boolean;
  triageError: string | null;
  onToggleMute: () => void;
  onFarmerNotesChange: (val: string) => void;
  onAddFarmerFact: (factText: string) => void;
  onEditTranscriptTurn: (turnId: string, updatedText: string) => void;
  onDeleteFrame: (frameId: string) => void;
  onCancelCase: () => void;
  onRunFinalTriage: () => Promise<void>;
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
  evidenceFrames,
  ledger,
  transcript,
  farmerNotes,
  isSubmittingTriage,
  triageError,
  onToggleMute,
  onFarmerNotesChange,
  onAddFarmerFact,
  onEditTranscriptTurn,
  onDeleteFrame,
  onCancelCase,
  onRunFinalTriage,
}: VoiceQaLedgerStepProps) {
  const copy = t(language);
  const [selectedChips, setSelectedChips] = useState<string[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [editingTurnId, setEditingTurnId] = useState<string | null>(null);
  const [editingDraft, setEditingDraft] = useState("");

  const toggleChip = (chip: (typeof SYMPTOM_CHIPS)[number]) => {
    if (selectedChips.includes(chip.id)) return;
    setSelectedChips((prev) => [...prev, chip.id]);
    onAddFarmerFact(chip.en);
  };

  return (
    <div className="space-y-4">
      {/* Slim Camera-Off Voice Status Pill */}
      <div className="flex items-center justify-between rounded-2xl bg-[#0F3D2E] px-4 py-3 text-white shadow-sm">
        <div className="flex items-center gap-2.5">
          <CameraOff className="h-4 w-4 text-emerald-300" />
          <div>
            <div className="text-sm font-extrabold">{copy.qaTitle}</div>
            <div className="text-[11px] text-emerald-100/80">{copy.qaSub}</div>
          </div>
        </div>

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
      </div>

      {/* Quick Tap Symptom Chips + Short Note */}
      <section className="rounded-3xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:p-5">
        <div className="text-xs font-extrabold uppercase tracking-wide text-stone-400">
          {language === "ne" ? "तपाईंले के देख्नुभयो?" : "What did you notice?"}
        </div>

        <div className="mt-2.5 flex flex-wrap gap-2">
          {SYMPTOM_CHIPS.map((chip) => {
            const active = selectedChips.includes(chip.id);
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
      </section>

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
            {transcript.map((turn) => (
              <div
                key={turn.id}
                className="rounded-xl bg-white p-2.5 ring-1 ring-stone-200/70"
              >
                <div className="flex items-center justify-between text-[10px] font-bold text-stone-400">
                  <span>{turn.speaker.toUpperCase()}</span>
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

      {triageError && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 ring-1 ring-amber-200"
        >
          {triageError}
        </div>
      )}

      {/* Primary Triage CTA */}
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
    </div>
  );
}
