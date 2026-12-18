import type {
  AgricultureContactsContextData,
  ContextEnvelope,
  NearbyReportsContextData,
  WeatherContextData,
} from "@/types/context";
import type {
  CapturedEvidenceFrame,
  EvidenceLedgerEntry,
  TranscriptTurn,
  UiConfirmedArea,
} from "@/types/ui";

export interface EvidencePacketPdfInput {
  area: UiConfirmedArea;
  evidenceFrames: readonly CapturedEvidenceFrame[];
  ledger: readonly EvidenceLedgerEntry[];
  transcript: readonly TranscriptTurn[];
  farmerNotes: string;
  weatherEnvelope: ContextEnvelope<WeatherContextData> | null;
  nearbyReportsEnvelope: ContextEnvelope<NearbyReportsContextData> | null;
  agricultureContactsEnvelope:
    | ContextEnvelope<AgricultureContactsContextData>
    | null;
}

export async function fetchEvidencePacketPdfBlob(
  input: EvidencePacketPdfInput
): Promise<Blob> {
  const compactInput: EvidencePacketPdfInput = {
    ...input,
    evidenceFrames: input.evidenceFrames.slice(0, 6),
    ledger: input.ledger.filter(
      (entry) =>
        entry.type === "FARMER_FACT" || entry.type === "LIVE_OBSERVATION"
    ),
    transcript: [],
  };
  const response = await fetch("/api/reports/summary", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(compactInput),
  });
  if (!response.ok) {
    throw new Error(`Summary PDF generation failed (${response.status})`);
  }
  return response.blob();
}

export async function downloadEvidencePacketPdf(
  input: EvidencePacketPdfInput,
  pregeneratedPromise?: Promise<Blob> | null
) {
  const blob = pregeneratedPromise
    ? await pregeneratedPromise.catch(() => fetchEvidencePacketPdfBlob(input))
    : await fetchEvidencePacketPdfBlob(input);
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "summary.pdf";
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
