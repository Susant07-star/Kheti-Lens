"use client";

import { useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";
import { fetchEvidencePacketPdfBlob, type EvidencePacketPdfInput } from "@/lib/summary-pdf";
import type { FinalTriageReport } from "@/types/triage";

const DEMO_CONTACT_MODE = process.env.NEXT_PUBLIC_AGRICULTURE_CONTACTS_MODE === "demo";

type Partner = { id: string; display_name: string; organization_type: string; district: string; municipality: string };

export function ShareCropCase({
  pdfInput,
  area,
  result,
  farmerNotes,
}: Readonly<{
  pdfInput: EvidencePacketPdfInput;
  area: EvidencePacketPdfInput["area"];
  result: FinalTriageReport | null;
  farmerNotes: string;
}>) {
  const [open, setOpen] = useState(false);
  const [partners, setPartners] = useState<Partner[]>([]);
  const [partnerId, setPartnerId] = useState("");
  const [consented, setConsented] = useState(false);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [ticketCode, setTicketCode] = useState<string | null>(null);
  const [ticketCreated, setTicketCreated] = useState(false);

  useEffect(() => {
    if (!open || !area.district || !area.municipality) return;
    let active = true;
    setLoading(true);
    const client = getSupabaseBrowserClient();
    let directoryQuery = client
      .from("partner_organizations")
      .select("id, display_name, organization_type, district, municipality")
      .eq("is_active", true)
      .eq("is_demo", DEMO_CONTACT_MODE)
      .eq("district", area.district);
    if (!DEMO_CONTACT_MODE) directoryQuery = directoryQuery.eq("municipality", area.municipality);
    void directoryQuery.order("display_name").then(({ data, error }) => {
        if (!active) return;
        if (error) setNotice("Partner directory is unavailable. Try again later.");
        else setPartners((data ?? []) as Partner[]);
        setLoading(false);
      });
    return () => { active = false; };
  }, [open, area.district, area.municipality]);

  async function submit() {
    if (!partnerId || !consented || !result) return;
    setBusy(true);
    setNotice(null);
    try {
      const client = getSupabaseBrowserClient();
      const { data: { user } } = await client.auth.getUser();
      if (!user || user.is_anonymous) throw new Error("Sign in with your verified email before sharing a case.");
      const { data: profile } = await client.from("account_profiles").select("display_name").eq("user_id", user.id).single();
      if (!profile?.display_name || !user.email) throw new Error("Complete your named, verified-email profile before sharing a case.");

      // Generate before creating the ticket and strip exact coordinates before the PDF request.
      const sharePdfInput: EvidencePacketPdfInput = {
        ...pdfInput,
        area: {
          ...pdfInput.area,
          latitude: null,
          longitude: null,
          elevationMeters: null,
          elevationSource: null,
          preciseGpsConsentedForQuery: false,
        },
      };
      const pdf = await fetchEvidencePacketPdfBlob(sharePdfInput);
      if (pdf.size > 8 * 1024 * 1024) throw new Error("The PDF is too large to upload. Download it and try again with fewer photos.");
      const { data: row, error: insertError } = await client
        .from("farmer_cases")
        .insert({
          farmer_id: user.id,
          farmer_name: profile.display_name,
          farmer_email: user.email.toLowerCase(),
          organization_id: partnerId,
          status: "open",
          farmer_report: {
            crop_name: result.crop_name,
            triage_state: result.triage_state,
            summary: result.summary,
            observed_signs: result.observed_signs,
            possible_causes: result.possible_causes,
            uncertainty: result.uncertainty,
            safe_next_step: result.safe_next_step,
            farmer_notes: farmerNotes,
            report_created_at: new Date().toISOString(),
          },
          confirmed_area: {
            mode: area.mode,
            district: area.district,
            municipality: area.municipality,
            ward: area.ward,
            locality_label: area.displayLabelEn,
            confirmed_at: area.confirmedAt,
          },
          share_consent_at: new Date().toISOString(),
        })
        .select("id, ticket_code")
        .single();
      if (insertError || !row) throw new Error("Could not create the case. Check the account database setup and try again.");
      setTicketCode(row.ticket_code);
      setTicketCreated(true);

      const path = `${row.id}/summary.pdf`;
      const { error: uploadError } = await client.storage.from("case-pdfs").upload(path, pdf, {
        contentType: "application/pdf",
        upsert: false,
      });
      if (uploadError) {
        setTicketCode(row.ticket_code);
        setNotice(`Ticket ${row.ticket_code} was created, but its PDF could not be uploaded. The JTA can still read the case details. Download the PDF for your records.`);
        return;
      }
      const { error: linkError } = await client.from("farmer_cases").update({ consented_pdf_path: path }).eq("id", row.id);
      if (linkError) setNotice(`Ticket ${row.ticket_code} was created, but PDF access could not be linked. The JTA can still read the case details.`);
      else setNotice(`Ticket ${row.ticket_code} sent. You can find updates in My crop cases.`);
      setConsented(false);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not send this case.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-2xl border border-emerald-200 bg-white p-4 shadow-xs">
      <h3 className="font-extrabold text-stone-900">Ask a local agriculture adviser</h3>
      <p className="mt-1 text-sm leading-6 text-stone-600">{DEMO_CONTACT_MODE ? "Choose the Kheti Lens demo partner for this test. The report and PDF go to its assigned in-app adviser account." : "Choose a verified partner in your confirmed locality. Nothing is shared until you consent and send."}</p>
      {!open ? <button type="button" onClick={() => { setOpen(true); setNotice(null); }} className="mt-3 rounded-xl bg-emerald-900 px-4 py-3 text-sm font-bold text-white">Choose an adviser</button> : <div className="mt-4 space-y-3">
        {(!area.district || !area.municipality || area.mode === "VISUAL_ONLY") ? <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">Confirm a district and municipality before choosing a partner.</p> : loading ? <p role="status" className="text-sm text-stone-600">Loading {DEMO_CONTACT_MODE ? "demo partners" : "verified partners"}…</p> : partners.length === 0 ? <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">No {DEMO_CONTACT_MODE ? "demo partner" : "verified partner"} is listed for {area.municipality}, {area.district}. Your report has not been sent.</p> : <label className="block text-sm font-semibold text-stone-800">{DEMO_CONTACT_MODE ? "Demo partner organization" : "Partner organization"}<select value={partnerId} onChange={(event) => setPartnerId(event.target.value)} className="mt-2 w-full rounded-xl border border-stone-300 bg-white px-3 py-3"><option value="">Select a partner</option>{partners.map((partner) => <option key={partner.id} value={partner.id}>{DEMO_CONTACT_MODE ? "DEMO · " : ""}{partner.display_name} · {partner.organization_type.replaceAll("_", " ")}</option>)}</select></label>}
        {partners.length > 0 && <label className="flex items-start gap-3 rounded-xl bg-emerald-50 p-3 text-sm leading-6 text-emerald-950"><input type="checkbox" checked={consented} onChange={(event) => setConsented(event.target.checked)} className="mt-1 h-4 w-4 accent-emerald-900" /><span>I agree to share my name and email, confirmed area, crop report, and Summary PDF with the selected organization so it can respond to me.</span></label>}
        <div className="flex flex-wrap gap-2"><button type="button" disabled={busy || loading || !partnerId || !consented || !result || ticketCreated} onClick={() => void submit()} className="rounded-xl bg-emerald-900 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? "Sending…" : ticketCreated ? "Ticket created" : "Send case and PDF"}</button><button type="button" disabled={busy} onClick={() => setOpen(false)} className="rounded-xl border border-stone-300 px-4 py-3 text-sm font-bold text-stone-700">{ticketCreated ? "Close" : "Cancel"}</button></div>
      </div>}
      {notice && <p role="status" className="mt-3 rounded-xl bg-stone-50 p-3 text-sm text-stone-700">{notice}</p>}
      {ticketCode && <p className="mt-2 text-sm font-bold text-emerald-900">Ticket: {ticketCode}</p>}
    </section>
  );
}
