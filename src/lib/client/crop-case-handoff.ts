import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";
import { rankAgricultureContacts } from "@/lib/agriculture-contact-utils";
import { fetchEvidencePacketPdfBlob, type EvidencePacketPdfInput } from "@/lib/summary-pdf";
import type { AgricultureContactItem } from "@/types/context";
import type { FinalTriageReport } from "@/types/triage";
import type { UiConfirmedArea } from "@/types/ui";

const DEMO_CONTACT_MODE = process.env.NEXT_PUBLIC_AGRICULTURE_CONTACTS_MODE === "demo";

export type DashboardPartner = {
  id: string;
  display_name: string;
  organization_type: string;
  district: string;
  municipality: string;
  is_demo: boolean;
};
export type VoiceHandoffHandler = (confirmation: string) => Promise<Record<string, unknown>>;

function normalizedName(value: string): string[] {
  const ignored = new Set(["the", "of", "and", "office", "center", "centre", "kendra", "krishi", "gyan", "agriculture", "section", "municipal"]);
  return Array.from(new Set(value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").match(/[a-z0-9]+/g) ?? []))
    .filter((token) => token.length > 2 && !ignored.has(token));
}

function namesMatch(contactName: string, partnerName: string): boolean {
  const contactTokens = normalizedName(contactName);
  const partnerTokens = normalizedName(partnerName);
  if (contactTokens.length === 0 || partnerTokens.length === 0) return false;
  const overlap = contactTokens.filter((token) => partnerTokens.includes(token)).length;
  return overlap === Math.min(contactTokens.length, partnerTokens.length);
}

export async function findNearestDashboardPartner(
  area: UiConfirmedArea,
  contacts: readonly AgricultureContactItem[]
): Promise<{ partner: DashboardPartner; contact: AgricultureContactItem } | null> {
  if (!area.district || !area.municipality || area.mode === "VISUAL_ONLY") return null;
  const client = getSupabaseBrowserClient();
  let query = client
    .from("partner_organizations")
    .select("id, display_name, organization_type, district, municipality, is_demo")
    .eq("is_active", true)
    .eq("is_demo", DEMO_CONTACT_MODE)
    .eq("district", area.district);
  if (!DEMO_CONTACT_MODE) query = query.eq("municipality", area.municipality);
  const { data, error } = await query.order("display_name");
  if (error) throw new Error("Could not check which local offices can receive a dashboard case.");

  const partners = (data ?? []) as DashboardPartner[];
  for (const { contact } of rankAgricultureContacts(area, contacts)) {
    if (Boolean(contact.is_demo_listing) !== DEMO_CONTACT_MODE) continue;
    const partner = partners.find((candidate) => namesMatch(contact.organization_name, candidate.display_name));
    if (partner) return { partner, contact };
  }
  return null;
}

export async function createCropCaseForPartner(input: {
  partnerId: string;
  area: UiConfirmedArea;
  result: FinalTriageReport;
  farmerNotes: string;
  pdfInput: EvidencePacketPdfInput;
  pdfPromise?: Promise<Blob> | null;
}): Promise<{ caseId: string; ticketCode: string; partnerId: string; pdfUploaded: boolean }> {
  const client = getSupabaseBrowserClient();
  const { data: { user } } = await client.auth.getUser();
  if (!user || user.is_anonymous) throw new Error("Sign in with your verified email before sharing a case.");
  const { data: profile } = await client.from("account_profiles").select("display_name").eq("user_id", user.id).single();
  if (!profile?.display_name || !user.email) throw new Error("Complete your named, verified-email profile before sharing a case.");

  const sharePdfInput: EvidencePacketPdfInput = {
    ...input.pdfInput,
    area: {
      ...input.pdfInput.area,
      latitude: null,
      longitude: null,
      elevationMeters: null,
      elevationSource: null,
      preciseGpsConsentedForQuery: false,
    },
  };
  const pdf = input.pdfPromise
    ? await input.pdfPromise.catch(() => fetchEvidencePacketPdfBlob(sharePdfInput))
    : await fetchEvidencePacketPdfBlob(sharePdfInput);
  if (pdf.size > 8 * 1024 * 1024) throw new Error("The PDF is too large to upload. Download it and try again with fewer photos.");

  const { data: row, error: insertError } = await client
    .from("farmer_cases")
    .insert({
      farmer_id: user.id,
      farmer_name: profile.display_name,
      farmer_email: user.email.toLowerCase(),
      organization_id: input.partnerId,
      status: "open",
      farmer_report: {
        crop_name: input.result.crop_name,
        triage_state: input.result.triage_state,
        summary: input.result.summary,
        observed_signs: input.result.observed_signs,
        possible_causes: input.result.possible_causes,
        uncertainty: input.result.uncertainty,
        safe_next_step: input.result.safe_next_step,
        farmer_notes: input.farmerNotes,
        report_created_at: new Date().toISOString(),
      },
      confirmed_area: {
        mode: input.area.mode,
        district: input.area.district,
        municipality: input.area.municipality,
        ward: input.area.ward,
        locality_label: input.area.displayLabelEn,
        confirmed_at: input.area.confirmedAt,
      },
      share_consent_at: new Date().toISOString(),
    })
    .select("id, ticket_code")
    .single();
  if (insertError || !row) throw new Error("Could not create the case. Check the account database setup and try again.");

  const path = `${row.id}/summary.pdf`;
  const { error: uploadError } = await client.storage.from("case-pdfs").upload(path, pdf, {
    contentType: "application/pdf",
    upsert: false,
  });
  if (uploadError) {
    return { caseId: row.id, ticketCode: row.ticket_code, partnerId: input.partnerId, pdfUploaded: false };
  }
  const { error: linkError } = await client.from("farmer_cases").update({ consented_pdf_path: path }).eq("id", row.id);
  return { caseId: row.id, ticketCode: row.ticket_code, partnerId: input.partnerId, pdfUploaded: !linkError };
}
