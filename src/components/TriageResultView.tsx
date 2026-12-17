"use client";

import { AlertTriangle, Camera, RefreshCcw, ShieldCheck } from "lucide-react";
import { t } from "@/data/i18n";
import type {
  CapturedEvidenceFrame,
  Language,
  UiConfirmedArea,
} from "@/types/ui";

interface TriageResultViewProps {
  language: Language;
  area: UiConfirmedArea;
  evidenceFrames: CapturedEvidenceFrame[];
  farmerNotes: string;
  onRetakeScan: () => void;
  onStartNewCase: () => void;
}

export function TriageResultView({
  language,
  area,
  evidenceFrames,
  farmerNotes,
  onRetakeScan,
  onStartNewCase,
}: TriageResultViewProps) {
  const copy = t(language);

  return (
    <div className="space-y-4">
      <section className="rounded-3xl bg-amber-50 p-5 text-amber-950 shadow-xs ring-1 ring-amber-200">
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-amber-800">
          <AlertTriangle className="h-4 w-4" />
          {language === "ne"
            ? "अन्तिम AI जाँच सेवा प्रतीक्षामा"
            : "Final Triage Backend Pending"}
        </div>
        <h2 className="mt-2 text-lg font-black leading-snug">
          {language === "ne"
            ? "प्रमाण तयार छ — अन्तिम AI निष्कर्ष API जोडिन बाँकी छ।"
            : "Evidence packet ready — final triage API is not connected yet."}
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed text-amber-900/90">
          {language === "ne"
            ? "सुरक्षा नियमअनुसार प्रमाणित ब्याकएन्ड निष्कर्ष बिना अनुमानित रोग पहिचान वा औषधि मात्रा देखाइँदैन। शंका भएमा आफ्नो स्थानीय कृषि ज्ञान केन्द्र वा JTA सँग सल्लाह लिनुहोस्।"
            : "Per safety rules, no fabricated diagnosis or pesticide dosage is shown without a validated server triage response. Please consult your local Krishi Gyan Kendra or Municipal Agriculture Office (JTA) if unsure."}
        </p>
      </section>

      <section className="rounded-3xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:p-5">
        <div className="flex items-center gap-2 text-xs font-extrabold uppercase tracking-wide text-stone-400">
          <ShieldCheck className="h-4 w-4 text-[#0F3D2E]" />
          {language === "ne" ? "तयार प्रमाण प्याकेट" : "Captured Packet Summary"}
        </div>
        <dl className="mt-3 space-y-2 text-xs">
          <div className="flex justify-between gap-2">
            <dt className="text-stone-500">
              {language === "ne" ? "क्षेत्र" : "Area"}
            </dt>
            <dd className="font-bold text-stone-900">
              {language === "ne" ? area.displayLabelNe : area.displayLabelEn}
            </dd>
          </div>
          <div className="flex justify-between gap-2">
            <dt className="text-stone-500">
              {language === "ne" ? "पास भएका फोटो" : "Passing photos"}
            </dt>
            <dd className="font-bold text-stone-900">
              {evidenceFrames.length}/6
            </dd>
          </div>
          {farmerNotes && (
            <div className="flex justify-between gap-2">
              <dt className="text-stone-500">
                {language === "ne" ? "टिपोट" : "Notes"}
              </dt>
              <dd className="max-w-[65%] text-right font-medium text-stone-800">
                {farmerNotes}
              </dd>
            </div>
          )}
        </dl>
      </section>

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
