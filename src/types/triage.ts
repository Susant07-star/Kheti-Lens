export const FINAL_TRIAGE_STATES = [
  "HEALTHY_OR_NO_ISSUE_VISIBLE",
  "NEED_CLEARER_IMAGE",
  "POSSIBLE_ISSUE",
  "URGENT_EXPERT_REVIEW",
] as const;

export type FinalTriageState = (typeof FINAL_TRIAGE_STATES)[number];
export type FinalTriageSeverity = "HIGH" | "LOW_MEDIUM" | null;
export type EvidenceQuality = "SUFFICIENT" | "LIMITED" | "INSUFFICIENT";

export type SafeNextStep =
  | "CONFIRM_CROP"
  | "OBSERVE"
  | "CAPTURE_CLEARER_IMAGE"
  | "CONTACT_ADVISER_BEFORE_TREATMENT"
  | "CONTACT_ADVISER_PROMPTLY";

export interface PossibleCause {
  name: string;
  rationale: string;
}

export interface FinalTriageReport {
  triage_state: FinalTriageState;
  severity: FinalTriageSeverity;
  crop_name: string | null;
  evidence_quality: EvidenceQuality;
  summary: string;
  observed_signs: string[];
  possible_causes: PossibleCause[];
  uncertainty: string;
  safe_next_step: SafeNextStep;
  model_used: string | null;
}
