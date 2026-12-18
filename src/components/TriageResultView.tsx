"use client";

import { useState } from "react";
import { AlertTriangle, Camera, Download, Loader2, RefreshCcw, ShieldCheck } from "lucide-react";
import { t } from "@/data/i18n";
import { downloadEvidencePacketPdf } from "@/lib/summary-pdf";
import type {
  AgricultureContactsContextData,
  ContextEnvelope,
  NearbyReportsContextData,
  WeatherContextData,
} from "@/types/context";
import type {
  CapturedEvidenceFrame,
  EvidenceLedgerEntry,
  Language,
  TranscriptTurn,
  UiConfirmedArea,
} from "@/types/ui";
import type { FinalTriageReport } from "@/types/triage";

interface TriageResultViewProps {
  language: Language;
  area: UiConfirmedArea;
  evidenceFrames: CapturedEvidenceFrame[];
  farmerNotes: string;
  result: FinalTriageReport | null;
  ledger: EvidenceLedgerEntry[];
  transcript: TranscriptTurn[];
  weatherEnvelope: ContextEnvelope<WeatherContextData> | null;
  nearbyReportsEnvelope: ContextEnvelope<NearbyReportsContextData> | null;
  agricultureContactsEnvelope:
    | ContextEnvelope<AgricultureContactsContextData>
    | null;
  pregeneratedPdfPromise?: Promise<Blob> | null;
  onRetakeScan: () => void;
  onStartNewCase: () => void;
}

export function TriageResultView({
  language,
  area,
  evidenceFrames,
  farmerNotes,
  result,
  ledger,
  transcript,
  weatherEnvelope,
  nearbyReportsEnvelope,
  agricultureContactsEnvelope,
  pregeneratedPdfPromise,
  onRetakeScan,
  onStartNewCase,
}: TriageResultViewProps) {
  const copy = t(language);
  const isNepali = language === "ne";
  const [isDownloadingPdf, setIsDownloadingPdf] = useState(false);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const stateTitle = result
    ? {
        HEALTHY_OR_NO_ISSUE_VISIBLE: isNepali
          ? "स्पष्ट समस्या देखिएन"
          : "No clear issue visible",
        NEED_CLEARER_IMAGE: isNepali
          ? "थप स्पष्ट जानकारी चाहिन्छ"
          : "More evidence needed",
        POSSIBLE_ISSUE: isNepali ? "सम्भावित समस्या" : "Possible issue",
        URGENT_EXPERT_REVIEW: isNepali
          ? "कृषि प्राविधिकसँग छिटो सल्लाह लिनुहोस्"
          : "Prompt expert review recommended",
      }[result.triage_state]
    : isNepali
      ? "प्रमाणित नतिजा उपलब्ध छैन"
      : "No validated result available";
  const nextStep = result
    ? {
        CONFIRM_CROP: isNepali
          ? "पहिले किसानसँग बालीको नाम पुष्टि गर्नुहोस्।"
          : "First confirm the crop with the farmer.",
        OBSERVE: isNepali
          ? "लक्षण देखिएमा हेर्दै जानुहोस् र स्पष्ट फोटो राख्नुहोस्।"
          : "Keep observing and save a clear photo if symptoms appear.",
        CAPTURE_CLEARER_IMAGE: isNepali
          ? "प्रभावित भागको स्पष्ट फोटो खिच्नुहोस् वा स्थानीय कृषि प्राविधिकलाई देखाउनुहोस्।"
          : "Capture a clearer view of the affected part or ask a local agriculture adviser to inspect it.",
        CONTACT_ADVISER_BEFORE_TREATMENT: isNepali
          ? "कुनै उपचार गर्नुअघि स्थानीय JTA वा कृषि प्राविधिकसँग पुष्टि गर्नुहोस्।"
          : "Confirm with a local JTA or agriculture adviser before treatment.",
        CONTACT_ADVISER_PROMPTLY: isNepali
          ? "कृपया छिट्टै स्थानीय JTA वा कृषि प्राविधिकसँग सम्पर्क गर्नुहोस्।"
          : "Please contact a local JTA or agriculture adviser promptly.",
      }[result.safe_next_step]
    : isNepali
      ? "प्रमाणित नतिजा नहुँदा कुनै रोग वा उपचार अनुमान गरिएको छैन।"
      : "No diagnosis or treatment has been inferred without a validated result.";
  const urgent = result?.triage_state === "URGENT_EXPERT_REVIEW";

  return (
    <div className="space-y-4">
      <section
        className={`rounded-3xl p-5 shadow-xs ring-1 ${
          urgent
            ? "bg-rose-50 text-rose-950 ring-rose-200"
            : "bg-emerald-50 text-emerald-950 ring-emerald-200"
        }`}
      >
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide">
          {urgent ? <AlertTriangle className="h-4 w-4" /> : <ShieldCheck className="h-4 w-4" />}
          {result?.triage_state ?? (isNepali ? "नतिजा रोकिएको" : "Result unavailable")}
        </div>
        <h2 className="mt-2 text-lg font-black leading-snug">{stateTitle}</h2>
        <p className="mt-1.5 text-sm leading-relaxed">
          {result?.summary ?? nextStep}
        </p>
        <div className="mt-3 rounded-xl bg-white/70 p-3 text-xs font-semibold">
          <span className="font-extrabold">
            {isNepali ? "अर्को सुरक्षित कदम: " : "Safe next step: "}
          </span>
          {nextStep}
        </div>
        {result?.uncertainty && (
          <p className="mt-2 text-xs leading-relaxed opacity-90">
            <strong>{isNepali ? "अनिश्चितता: " : "Uncertainty: "}</strong>
            {result.uncertainty}
          </p>
        )}
      </section>

      <section className="rounded-3xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:p-5">
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-stone-400">
          <ShieldCheck className="h-4 w-4 text-[#0F3D2E]" />
          {isNepali ? "अन्तिम जाँच विवरण" : "Final triage details"}
        </div>
        <dl className="mt-3 space-y-2 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-stone-500">{isNepali ? "बाली" : "Crop"}</dt>
            <dd className="font-bold text-stone-900">
              {result?.crop_name ?? (isNepali ? "पुष्टि भएन" : "Not confirmed")}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-stone-500">
              {isNepali ? "प्रमाणको गुणस्तर" : "Evidence quality"}
            </dt>
            <dd className="font-bold text-stone-900">
              {result?.evidence_quality ?? (isNepali ? "उपलब्ध छैन" : "Unavailable")}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-stone-500">{isNepali ? "क्षेत्र" : "Area"}</dt>
            <dd className="font-bold text-stone-900">
              {isNepali ? area.displayLabelNe : area.displayLabelEn}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-stone-500">
              {isNepali ? "पास भएका फोटो" : "Passing photos"}
            </dt>
            <dd className="font-bold text-stone-900">{evidenceFrames.length}/6</dd>
          </div>
          {farmerNotes && (
            <div className="flex justify-between gap-2">
              <dt className="text-stone-500">{isNepali ? "टिपोट" : "Notes"}</dt>
              <dd className="max-w-[65%] text-right font-medium text-stone-800">
                {farmerNotes}
              </dd>
            </div>
          )}
        </dl>

        {result && result.observed_signs.length > 0 && (
          <div className="mt-4">
            <h3 className="text-xs font-extrabold text-stone-700">
              {isNepali ? "देखिएका संकेत" : "Observed signs"}
            </h3>
            <ul className="mt-1 list-disc space-y-1 pl-5 text-xs text-stone-700">
              {result.observed_signs.map((sign, index) => (
                <li key={`${index}-${sign}`}>{sign}</li>
              ))}
            </ul>
          </div>
        )}

        {result && result.possible_causes.length > 0 && (
          <div className="mt-4 rounded-xl bg-amber-50 p-3 text-amber-950">
            <h3 className="text-xs font-extrabold">
              {isNepali ? "सम्भावित कारण (पुष्टि होइन)" : "Possible causes (not confirmed)"}
            </h3>
            <ul className="mt-1 space-y-2 text-xs">
              {result.possible_causes.map((cause, index) => (
                <li key={`${index}-${cause.name}`}>
                  <strong>{cause.name}:</strong> {cause.rationale}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {pdfError && (
        <div
          role="alert"
          className="rounded-2xl bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 ring-1 ring-amber-200"
        >
          {pdfError}
        </div>
      )}

      <button
        type="button"
        disabled={isDownloadingPdf}
        onClick={async () => {
          setIsDownloadingPdf(true);
          setPdfError(null);
          try {
            await downloadEvidencePacketPdf(
              {
                area,
                evidenceFrames: evidenceFrames
                  .filter((frame) => frame.quality.passed)
                  .slice(0, 6),
                ledger,
                transcript,
                farmerNotes,
                weatherEnvelope,
                nearbyReportsEnvelope,
                agricultureContactsEnvelope,
              },
              pregeneratedPdfPromise
            );
          } catch {
            setPdfError(
              isNepali
                ? "PDF तयार गर्न सकिएन। कृपया फेरि प्रयास गर्नुहोस्।"
                : "Could not generate the Evidence Packet PDF. Please try again."
            );
          } finally {
            setIsDownloadingPdf(false);
          }
        }}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl bg-emerald-50 text-xs font-extrabold text-[#0F3D2E] ring-1 ring-emerald-200 transition hover:bg-emerald-100 disabled:opacity-50"
      >
        {isDownloadingPdf ? (
          <Loader2 className="h-4 w-4 animate-spin" />
        ) : (
          <Download className="h-4 w-4" />
        )}
        {language === "ne"
          ? "प्रमाण प्याकेट PDF डाउनलोड"
          : "Download Evidence Packet PDF"}
      </button>

      <div className="grid grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={onRetakeScan}
          className="flex h-12 items-center justify-center gap-1.5 rounded-2xl border border-stone-200 bg-white text-xs font-extrabold text-stone-800 transition hover:bg-stone-50"
        >
          <Camera className="h-4 w-4" />
          {copy.retakeBtn}
        </button>
        <button
          type="button"
          onClick={onStartNewCase}
          className="flex h-12 items-center justify-center gap-1.5 rounded-2xl bg-[#0F3D2E] text-xs font-extrabold text-white transition hover:bg-[#175943]"
        >
          <RefreshCcw className="h-4 w-4" />
          {copy.newScan}
        </button>
      </div>
    </div>
  );
}
