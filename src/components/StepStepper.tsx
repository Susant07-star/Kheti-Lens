"use client";

import { Check } from "lucide-react";
import { t } from "@/data/i18n";
import type { Language, WorkflowStage } from "@/types/ui";

interface StepStepperProps {
  currentStage: WorkflowStage;
  language: Language;
  canNavigateTo: (stage: WorkflowStage) => boolean;
  onSelectStage: (stage: WorkflowStage) => void;
}

const STAGES: WorkflowStage[] = ["AREA", "SCAN", "QA_LEDGER", "RESULT"];

export function StepStepper({
  currentStage,
  language,
  canNavigateTo,
  onSelectStage,
}: StepStepperProps) {
  const copy = t(language);
  const currentIdx = STAGES.indexOf(currentStage);

  return (
    <nav
      aria-label="Steps"
      className="mx-auto w-full max-w-lg px-4 pt-3 sm:max-w-2xl"
    >
      <div className="grid grid-cols-4 gap-1.5 rounded-2xl bg-white/80 p-1.5 shadow-xs ring-1 ring-stone-200/80">
        {STAGES.map((stage, idx) => {
          const isActive = stage === currentStage;
          const isDone = idx < currentIdx;
          const clickable = canNavigateTo(stage);

          return (
            <button
              key={stage}
              type="button"
              disabled={!clickable}
              aria-current={isActive ? "step" : undefined}
              onClick={() => clickable && onSelectStage(stage)}
              className={`flex h-9 items-center justify-center gap-1.5 rounded-xl text-xs font-bold transition ${
                isActive
                  ? "bg-[#0F3D2E] text-white shadow-xs"
                  : isDone
                    ? "bg-emerald-50 text-emerald-900"
                    : clickable
                      ? "text-stone-600 hover:bg-stone-100"
                      : "cursor-not-allowed text-stone-400"
              }`}
            >
              {isDone ? (
                <Check className="h-3.5 w-3.5 shrink-0 text-emerald-700" />
              ) : (
                <span className="text-[11px] opacity-75">{idx + 1}</span>
              )}
              <span className="truncate">{copy.steps[idx]}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
