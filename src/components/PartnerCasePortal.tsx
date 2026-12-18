"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";

type CaseRow = {
  id: string; ticket_code: string; farmer_name: string; farmer_email: string;
  organization_id: string; status: string; farmer_report: Record<string, unknown>;
  confirmed_area: Record<string, unknown>; consented_pdf_path: string | null;
  created_at: string; last_activity_at: string;
};
type Message = { id: string; author_id: string | null; sender_type: string; body: string; created_at: string };
type AdviserReport = {
  id: string; version: number; status: "draft" | "approved"; adviser_summary: string;
  medication_decision: "prescribed" | "not_needed" | "more_information_required";
  medication_details: Array<Record<string, string>>; created_at: string;
};

export function PartnerCasePortal({
  mode,
  onSignOut,
  onBack,
}: Readonly<{ mode: "farmer" | "adviser"; onSignOut: () => void; onBack?: () => void }>) {
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [selected, setSelected] = useState<CaseRow | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [reports, setReports] = useState<AdviserReport[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [summary, setSummary] = useState("");
  const [medicationDecision, setMedicationDecision] = useState<AdviserReport["medication_decision"]>("more_information_required");
  const [medication, setMedication] = useState({ product_name: "", label_dose: "", unit: "", application: "", frequency: "", label_reference: "" });
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pendingDraftId, setPendingDraftId] = useState<string | null>(null);
  const selectedId = useRef<string | null>(null);

  const loadCases = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data, error } = await client.from("farmer_cases").select("id, ticket_code, farmer_name, farmer_email, organization_id, status, farmer_report, confirmed_area, consented_pdf_path, created_at, last_activity_at").order("last_activity_at", { ascending: false });
    if (error) setNotice("Could not load tickets. Confirm the database migration is applied and your organization is approved.");
    else {
      const rows = (data ?? []) as CaseRow[];
      setCases(rows);
      if (selectedId.current) setSelected(rows.find((item) => item.id === selectedId.current) ?? null);
    }
    const { count } = await client.from("case_notifications").select("id", { count: "exact", head: true }).is("read_at", null);
    setUnread(count ?? 0);
    setLoading(false);
  }, []);

  const loadCase = useCallback(async (item: CaseRow) => {
    selectedId.current = item.id;
    setSelected(item);
    setNotice(null);
    setPdfUrl(null);
    const client = getSupabaseBrowserClient();
    const [messageResult, reportResult] = await Promise.all([
      client.from("case_messages").select("id, author_id, sender_type, body, created_at").eq("case_id", item.id).order("created_at"),
      client.from("adviser_reports").select("id, version, status, adviser_summary, medication_decision, medication_details, created_at").eq("case_id", item.id).order("version", { ascending: false }),
    ]);
    if (messageResult.error || reportResult.error) setNotice("Could not load this ticket conversation.");
    setMessages((messageResult.data ?? []) as Message[]);
    setReports((reportResult.data ?? []) as AdviserReport[]);
    if (item.consented_pdf_path) {
      const { data } = await client.storage.from("case-pdfs").createSignedUrl(item.consented_pdf_path, 300, { download: "summary.pdf" });
      if (data?.signedUrl) setPdfUrl(data.signedUrl);
    }
    await client.from("case_notifications").update({ read_at: new Date().toISOString() }).eq("case_id", item.id).is("read_at", null);
    setUnread((count) => Math.max(0, count - 1));
  }, [loadCases, mode]);

  useEffect(() => { void loadCases(); }, [loadCases]);

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !message.trim()) return;
    setBusy(true); setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data: { user } } = await client.auth.getUser();
    const { error } = await client.from("case_messages").insert({ case_id: selected.id, author_id: user?.id, sender_type: mode, body: message.trim() });
    if (error) setNotice("Message was not sent. Check your case access and try again.");
    else { setMessage(""); await loadCase(selected); await loadCases(); }
    setBusy(false);
  }

  async function saveReport() {
    if (!selected || !summary.trim()) return;
    if (medicationDecision === "prescribed" && Object.values(medication).some((value) => !value.trim())) {
      setNotice("For a prescription, fill every field from the adviser-reviewed product label."); return;
    }
    if (medicationDecision !== "prescribed" && Object.values(medication).some((value) => value.trim())) {
      setNotice("Clear the medication fields unless the decision is ‘prescribed’."); return;
    }
    setBusy(true); setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data: { user } } = await client.auth.getUser();
    let reportId = pendingDraftId;
    if (!reportId) {
      const version = Math.max(0, ...reports.map((report) => report.version)) + 1;
      const details = medicationDecision === "prescribed" ? [medication] : [];
      const { data, error } = await client.from("adviser_reports").insert({
        case_id: selected.id, version, created_by: user?.id, status: "draft", adviser_summary: summary.trim(),
        medication_decision: medicationDecision, medication_details: details,
      }).select("id").single();
      if (error || !data) { setNotice("Could not save adviser report. Check case access and required fields."); setBusy(false); return; }
      reportId = data.id;
      setPendingDraftId(reportId);
    }
    const { error: approvalError } = await client.from("adviser_reports").update({ status: "approved", approved_by: user?.id, approved_at: new Date().toISOString() }).eq("id", reportId);
    if (approvalError) setNotice("Draft saved, but approval did not complete. Retry approval before the farmer relies on it.");
    else {
      setPendingDraftId(null);
      setSummary("");
      setMedicationDecision("more_information_required");
      setMedication({ product_name: "", label_dose: "", unit: "", application: "", frequency: "", label_reference: "" });
      setNotice("Adviser report approved and delivered to the farmer.");
    }
    await loadCase(selected); await loadCases(); setBusy(false);
  }

  const latestApproved = reports.find((report) => report.status === "approved");
  const farmerReport = selected?.farmer_report ?? {};
  const area = selected?.confirmed_area ?? {};

  return <main className="min-h-screen bg-[#F6F4ED] px-4 py-7 sm:px-8"><section className="mx-auto max-w-6xl">
    <header className="flex flex-wrap items-center justify-between gap-4"><div><p className="text-sm font-bold uppercase tracking-[0.16em] text-emerald-800">Kheti Lens · {mode === "farmer" ? "Farmer" : "JTA / partner"}</p><h1 className="mt-2 text-3xl font-extrabold text-stone-900">{mode === "farmer" ? "My crop cases" : "Partner case desk"}</h1><p className="mt-2 text-sm text-stone-600">{unread ? `${unread} new update${unread === 1 ? "" : "s"}` : "Case history and updates"}</p></div><div className="flex gap-2">{onBack && <button onClick={onBack} className="rounded-xl border border-stone-300 bg-white px-4 py-2 font-bold">Back to scan</button>}<button onClick={() => void loadCases()} className="rounded-xl border border-stone-300 bg-white px-4 py-2 font-bold">Refresh</button><button onClick={onSignOut} className="rounded-xl px-4 py-2 font-bold text-emerald-900 hover:bg-emerald-100">Sign out</button></div></header>
    {notice && <p role="status" className="mt-5 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{notice}</p>}
    <div className="mt-6 grid gap-5 lg:grid-cols-[minmax(260px,0.75fr)_minmax(0,1.5fr)]">
      <aside className="space-y-3">{loading && <p role="status" className="text-stone-600">Loading cases…</p>}{!loading && cases.length === 0 && <p className="rounded-2xl bg-white p-5 text-sm text-stone-600">No crop cases yet. Completed scans you share with a verified partner will appear here.</p>}{cases.map((item) => <button key={item.id} type="button" onClick={() => void loadCase(item)} className={`w-full rounded-2xl border p-4 text-left shadow-xs ${selected?.id === item.id ? "border-emerald-800 bg-emerald-50" : "border-stone-200 bg-white"}`}><span className="flex items-center justify-between gap-2"><strong>{item.ticket_code}</strong><span className="rounded-full bg-stone-100 px-2 py-1 text-xs">{item.status.replaceAll("_", " ")}</span></span><span className="mt-2 block text-sm text-stone-600">{mode === "adviser" ? item.farmer_name : String(item.farmer_report.crop_name ?? "Crop report")}</span><span className="mt-1 block text-xs text-stone-500">{String((item.confirmed_area.municipality as string | undefined) ?? "")}, {String((item.confirmed_area.district as string | undefined) ?? "")}</span><span className="mt-1 block text-xs text-stone-400">{new Date(item.last_activity_at).toLocaleString()}</span></button>)}</aside>
      {!selected ? <section className="rounded-2xl bg-white p-7 text-stone-600">Select a ticket to view its report and conversation. Each ticket has a separate history.</section> : <section className="min-w-0 space-y-4">
        <article className="rounded-2xl bg-white p-5 shadow-xs"><div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase tracking-wide text-emerald-800">{selected.ticket_code} · {selected.status.replaceAll("_", " ")}</p><h2 className="mt-1 text-xl font-extrabold">{String(farmerReport.crop_name ?? "Crop report")}</h2><p className="mt-1 text-sm text-stone-600">{String(area.municipality ?? "")}, {String(area.district ?? "")}</p></div>{mode === "adviser" && <div className="text-right text-sm"><p className="font-bold">{selected.farmer_name}</p><a className="text-emerald-800 underline" href={`mailto:${encodeURIComponent(selected.farmer_email)}?subject=${encodeURIComponent(`Kheti Lens ${selected.ticket_code}`)}`}>{selected.farmer_email}</a></div>}</div>
          <p className="mt-4 text-sm leading-6 text-stone-700">{String(farmerReport.summary ?? "")}</p>{typeof farmerReport.farmer_notes === "string" && farmerReport.farmer_notes && <p className="mt-2 rounded-xl bg-stone-50 p-3 text-sm"><strong>Farmer notes:</strong> {farmerReport.farmer_notes}</p>}
          {pdfUrl && <a href={pdfUrl} download="summary.pdf" className="mt-3 inline-block rounded-xl bg-emerald-900 px-4 py-2 font-bold text-white">{mode === "farmer" ? "Download shared Summary PDF" : "Download farmer Summary PDF"}</a>}
        </article>
        {mode === "farmer" && latestApproved && <article className="rounded-2xl border border-emerald-300 bg-emerald-50 p-5"><p className="text-xs font-extrabold uppercase tracking-wide text-emerald-900">JTA-approved report · version {latestApproved.version}</p><p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-emerald-950">{latestApproved.adviser_summary}</p>{latestApproved.medication_decision === "prescribed" ? <div className="mt-4 rounded-xl bg-white p-4"><p className="font-bold">Medication details recorded by the JTA</p>{latestApproved.medication_details.map((detail, index) => <dl key={index} className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">{Object.entries(detail).map(([key, value]) => <div className="contents" key={key}><dt className="capitalize text-stone-500">{key.replaceAll("_", " ")}</dt><dd className="font-semibold text-stone-800">{value}</dd></div>)}</dl>)}<p className="mt-3 text-xs text-stone-600">Show the downloaded Summary PDF and product label to an agriculture adviser or licensed plant-medicine shop before buying or applying.</p></div> : latestApproved.medication_decision === "not_needed" ? <p className="mt-3 rounded-xl bg-white p-3 text-sm font-semibold">The JTA explicitly recorded that no medication is needed for this case.</p> : <p className="mt-3 rounded-xl bg-white p-3 text-sm">The JTA needs more information before giving a recommendation. Reply in this ticket.</p>}</article>}
        {mode === "farmer" && !latestApproved && <p className="rounded-xl bg-amber-50 p-4 text-sm text-amber-950">This ticket is waiting for an adviser-approved response. No treatment or medication recommendation has been made yet.</p>}
        <article className="rounded-2xl bg-white p-5 shadow-xs"><h3 className="font-extrabold">Ticket conversation</h3><div className="mt-3 max-h-72 space-y-3 overflow-y-auto">{messages.length === 0 && <p className="text-sm text-stone-500">No messages yet.</p>}{messages.map((item) => <div key={item.id} className={`rounded-xl p-3 ${item.sender_type === mode ? "ml-6 bg-emerald-50" : "mr-6 bg-stone-50"}`}><p className="text-xs font-bold capitalize text-stone-500">{item.sender_type} · {new Date(item.created_at).toLocaleString()}</p><p className="mt-1 whitespace-pre-wrap text-sm text-stone-800">{item.body}</p></div>)}</div><form onSubmit={(event) => void sendMessage(event)} className="mt-4 flex gap-2"><textarea aria-label="Message" maxLength={5000} value={message} onChange={(event) => setMessage(event.target.value)} placeholder={mode === "farmer" ? "Ask a follow-up question…" : "Ask the farmer for more information or reply…"} className="min-h-12 flex-1 rounded-xl border border-stone-300 p-3 text-sm" required/><button disabled={busy || !message.trim()} className="rounded-xl bg-emerald-900 px-4 font-bold text-white disabled:opacity-50">Send</button></form></article>
        {mode === "adviser" && <article className="rounded-2xl bg-white p-5 shadow-xs"><h3 className="font-extrabold">Adviser report</h3><p className="mt-1 text-sm text-stone-600">Write and check the advice before approving it. The farmer only sees the approved version.</p><label className="mt-4 block text-sm font-semibold">Summary<textarea value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={8000} rows={4} className="mt-2 w-full rounded-xl border border-stone-300 p-3 font-normal" placeholder="Explain findings and next steps in clear language."/></label><label className="mt-3 block text-sm font-semibold">Medication decision<select value={medicationDecision} onChange={(event) => setMedicationDecision(event.target.value as AdviserReport["medication_decision"])} className="mt-2 w-full rounded-xl border border-stone-300 bg-white p-3"><option value="more_information_required">Need more information</option><option value="not_needed">No medication needed</option><option value="prescribed">Medication prescribed</option></select></label>{medicationDecision === "prescribed" && <div className="mt-3 grid gap-2 sm:grid-cols-2">{([ ["product_name", "Product name"], ["label_dose", "Dose exactly as label states"], ["unit", "Unit"], ["application", "Where / how to apply"], ["frequency", "Frequency / timing"], ["label_reference", "Label or source reviewed"]] as const).map(([key, label]) => <input key={key} aria-label={label} placeholder={label} value={medication[key]} onChange={(event) => setMedication({ ...medication, [key]: event.target.value })} className="rounded-xl border border-stone-300 px-3 py-2" />)}</div>}<div className="mt-4 flex flex-wrap gap-2"><button type="button" disabled={busy || !summary.trim()} onClick={() => void saveReport()} className="rounded-xl bg-emerald-900 px-4 py-3 font-bold text-white disabled:opacity-50">{pendingDraftId ? "Retry approval" : "Approve and send to farmer"}</button></div></article>}
      </section>}
    </div>
  </section></main>;
}
