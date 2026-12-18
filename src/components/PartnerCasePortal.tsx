"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, LogOut, Menu, RefreshCw, Search, UserRound, X } from "lucide-react";
import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";
import { CaseVoiceScribe } from "@/components/CaseVoiceScribe";
import { CaseVoiceFollowUp } from "@/components/CaseVoiceFollowUp";
import { FarmerDashboardControlsProvider } from "@/components/FarmerDashboardControls";
import { t } from "@/data/i18n";
import type { Language } from "@/types/ui";

type CaseRow = {
  id: string;
  ticket_code: string;
  farmer_name: string;
  farmer_email: string;
  organization_id: string;
  status: string;
  farmer_report: Record<string, unknown>;
  confirmed_area: Record<string, unknown>;
  consented_pdf_path: string | null;
  created_at: string;
  last_activity_at: string;
};
type Message = { id: string; author_id: string | null; sender_type: string; body: string; created_at: string };
type VoiceSession = { id: string; mode: string; model_used: string | null; prompt_version: string | null; context_snapshot: string; metadata: { provider?: string; reconnect_count?: number }; transcript: Array<{ speaker: string; text: string }>; started_at: string; ended_at: string | null };
type MedicationDetail = Record<string, string>;
type AdviserReport = {
  id: string;
  version: number;
  status: "draft" | "approved";
  adviser_summary: string;
  medication_decision: "prescribed" | "not_needed" | "more_information_required";
  medication_details: MedicationDetail[];
  created_at: string;
};
type MedicationFields = {
  product_name: string;
  label_dose: string;
  unit: string;
  application: string;
  frequency: string;
  label_reference: string;
};

const EMPTY_MEDICATION: MedicationFields = {
  product_name: "",
  label_dose: "",
  unit: "",
  application: "",
  frequency: "",
  label_reference: "",
};

function isResolved(status: string) {
  return status === "resolved" || status === "closed";
}

function caseMatchesSearch(item: CaseRow, query: string) {
  if (!query) return true;
  const report = item.farmer_report;
  const area = item.confirmed_area;
  return [
    item.ticket_code,
    item.farmer_name,
    item.farmer_email,
    report.crop_name,
    report.summary,
    area.municipality,
    area.district,
    item.status,
  ].some((value) => String(value ?? "").toLowerCase().includes(query));
}

function draftSnapshot(summary: string, decision: AdviserReport["medication_decision"], medication: MedicationFields) {
  return JSON.stringify({ summary: summary.trim(), decision, medication });
}

export function PartnerCasePortal({
  mode,
  onSignOut,
  onBack,
  onProfileUpdated,
  dashboardContent,
}: Readonly<{ mode: "farmer" | "adviser"; onSignOut: () => void; onBack?: () => void; onProfileUpdated?: (name: string) => void; dashboardContent?: React.ReactNode }>) {
  const [cases, setCases] = useState<CaseRow[]>([]);
  const [selected, setSelected] = useState<CaseRow | null>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [voiceSessions, setVoiceSessions] = useState<VoiceSession[]>([]);
  const [reports, setReports] = useState<AdviserReport[]>([]);
  const [partnerNames, setPartnerNames] = useState<string[]>([]);
  const [unreadCaseIds, setUnreadCaseIds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [showResolved, setShowResolved] = useState(false);
  const [message, setMessage] = useState("");
  const [summary, setSummary] = useState("");
  const [medicationDecision, setMedicationDecision] = useState<AdviserReport["medication_decision"]>("more_information_required");
  const [medication, setMedication] = useState<MedicationFields>(EMPTY_MEDICATION);
  const [pdfUrl, setPdfUrl] = useState<string | null>(null);
  const [pdfLoading, setPdfLoading] = useState(false);
  const [pendingDraftId, setPendingDraftId] = useState<string | null>(null);
  const [savedDraftSnapshot, setSavedDraftSnapshot] = useState("");
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileName, setProfileName] = useState("");
  const [savedProfileName, setSavedProfileName] = useState("");
  const [profileEmail, setProfileEmail] = useState("");
  const [signOutConfirmationOpen, setSignOutConfirmationOpen] = useState(false);
  const [dashboardLanguage, setDashboardLanguage] = useState<Language>(mode === "farmer" ? "ne" : "en");
  const selectedId = useRef<string | null>(null);
  const caseRequestId = useRef(0);

  const loadCases = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data: userResult } = await client.auth.getUser();
    const userId = userResult.user?.id;
    const [caseResult, notificationResult] = await Promise.all([
      client.from("farmer_cases").select("id, ticket_code, farmer_name, farmer_email, organization_id, status, farmer_report, confirmed_area, consented_pdf_path, created_at, last_activity_at").order("last_activity_at", { ascending: false }),
      client.from("case_notifications").select("case_id").is("read_at", null),
    ]);

    if (caseResult.error) {
      setNotice("Could not load cases. Confirm your account is active and the case database setup is complete.");
    } else {
      const rows = (caseResult.data ?? []) as CaseRow[];
      setCases(rows);
      if (selectedId.current) setSelected(rows.find((item) => item.id === selectedId.current) ?? null);
    }
    if (notificationResult.error) setUnreadCaseIds([]);
    else setUnreadCaseIds(Array.from(new Set((notificationResult.data ?? []).map((row) => row.case_id as string))));

    if (mode === "adviser" && userId) {
      const { data: memberships } = await client
        .from("organization_memberships")
        .select("organization_id")
        .eq("user_id", userId)
        .eq("status", "active");
      const organizationIds = (memberships ?? []).map((item) => item.organization_id as string);
      if (organizationIds.length > 0) {
        const { data: organizations } = await client
          .from("partner_organizations")
          .select("display_name")
          .in("id", organizationIds);
        setPartnerNames((organizations ?? []).map((item) => item.display_name as string));
      } else {
        setPartnerNames([]);
      }
    }
    setLoading(false);
  }, [mode]);

  const loadCase = useCallback(async (item: CaseRow) => {
    const requestId = ++caseRequestId.current;
    selectedId.current = item.id;
    setSelected(item);
    setNotice(null);
    setMessages([]);
    setVoiceSessions([]);
    setReports([]);
    setPendingDraftId(null);
    setSummary("");
    setPdfUrl(null);
    setPdfLoading(Boolean(item.consented_pdf_path));
    const client = getSupabaseBrowserClient();
    const [messageResult, reportResult, voiceSessionResult] = await Promise.all([
      client.from("case_messages").select("id, author_id, sender_type, body, created_at").eq("case_id", item.id).order("created_at"),
      client.from("adviser_reports").select("id, version, status, adviser_summary, medication_decision, medication_details, created_at").eq("case_id", item.id).order("version", { ascending: false }),
      client.from("case_voice_sessions").select("id, mode, model_used, prompt_version, context_snapshot, metadata, transcript, started_at, ended_at").eq("case_id", item.id).order("started_at", { ascending: false }).limit(10),
    ]);
    if (requestId !== caseRequestId.current) return;
    if (messageResult.error || reportResult.error) setNotice("Could not load this ticket conversation.");
    const nextReports = (reportResult.data ?? []) as AdviserReport[];
    setMessages((messageResult.data ?? []) as Message[]);
    setVoiceSessions((voiceSessionResult.data ?? []) as VoiceSession[]);
    setReports(nextReports);

    if (mode === "adviser") {
      const draft = nextReports.find((report) => report.status === "draft");
      setPendingDraftId(draft?.id ?? null);
      setSummary(draft?.adviser_summary ?? "");
      setMedicationDecision(draft?.medication_decision ?? "more_information_required");
      setMedication({ ...EMPTY_MEDICATION, ...(draft?.medication_details[0] ?? {}) });
      setSavedDraftSnapshot(draft ? draftSnapshot(draft.adviser_summary, draft.medication_decision, { ...EMPTY_MEDICATION, ...(draft.medication_details[0] ?? {}) }) : "");
    } else {
      setPendingDraftId(null);
      setSummary("");
      setMedicationDecision("more_information_required");
      setMedication(EMPTY_MEDICATION);
    }

    if (item.consented_pdf_path) {
      const { data, error } = await client.storage.from("case-pdfs").createSignedUrl(item.consented_pdf_path, 300);
      if (requestId !== caseRequestId.current) return;
      if (data?.signedUrl) setPdfUrl(data.signedUrl);
      else if (error) setNotice("The shared PDF could not be opened. Check private case file access.");
    }
    setPdfLoading(false);
    await client.from("case_notifications").update({ read_at: new Date().toISOString() }).eq("case_id", item.id).is("read_at", null);
    setUnreadCaseIds((current) => current.filter((caseId) => caseId !== item.id));
  }, [mode]);

  useEffect(() => { void loadCases(); }, [loadCases]);

  useEffect(() => {
    if (!mobileNavigationOpen) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMobileNavigationOpen(false);
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [mobileNavigationOpen]);

  async function openProfile() {
    setProfileOpen(true);
    setProfileLoading(true);
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data: { user }, error: userError } = await client.auth.getUser();
    if (userError || !user) {
      setNotice(t(dashboardLanguage).dashboard.accountLoadError);
      setProfileLoading(false);
      return;
    }
    const { data, error } = await client.from("account_profiles").select("display_name, email").eq("user_id", user.id).single();
    if (error || !data) setNotice(t(dashboardLanguage).dashboard.profileLoadError);
    else {
      setProfileName(data.display_name);
      setSavedProfileName(data.display_name.trim().replace(/\s+/g, " "));
      setProfileEmail(data.email);
    }
    setProfileLoading(false);
  }

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const displayName = profileName.trim().replace(/\s+/g, " ");
    if (displayName.length < 2 || displayName.length > 120) {
      setNotice(t(dashboardLanguage).dashboard.nameLengthError);
      return;
    }
    setProfileSaving(true);
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) {
      setNotice(t(dashboardLanguage).dashboard.sessionExpired);
      setProfileSaving(false);
      return;
    }
    const { error } = await client.from("account_profiles").update({ display_name: displayName }).eq("user_id", user.id);
    if (error) setNotice(t(dashboardLanguage).dashboard.profileSaveError);
    else {
      setProfileName(displayName);
      setSavedProfileName(displayName);
      onProfileUpdated?.(displayName);
      await loadCases();
      setNotice(t(dashboardLanguage).dashboard.profileSaved);
    }
    setProfileSaving(false);
  }

  async function sendMessage(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected || !message.trim()) return;
    setBusy(true);
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data: { user } } = await client.auth.getUser();
    const { error } = await client.from("case_messages").insert({ case_id: selected.id, author_id: user?.id, sender_type: mode, body: message.trim() });
    if (error) setNotice("Message was not sent. Check your case access and try again.");
    else {
      setMessage("");
      await loadCase(selected);
      await loadCases();
    }
    setBusy(false);
  }

  async function saveReportDraft() {
    if (!selected || !summary.trim()) return;
    if (medicationDecision === "prescribed" && Object.values(medication).some((value) => !value.trim())) {
      setNotice("For a medication record, fill each field from the adviser's verified source or product label.");
      return;
    }
    if (medicationDecision !== "prescribed" && Object.values(medication).some((value) => value.trim())) {
      setNotice("Clear the medication fields unless the decision is ‘prescribed’.");
      return;
    }
    const snapshot = draftSnapshot(summary, medicationDecision, medication);
    if (pendingDraftId && snapshot === savedDraftSnapshot) {
      setNotice("This draft is already saved. You can approve it or make an edit and save a new draft version.");
      return;
    }
    setBusy(true);
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data: { user } } = await client.auth.getUser();
    const version = Math.max(0, ...reports.map((report) => report.version)) + 1;
    const details = medicationDecision === "prescribed" ? [medication] : [];
    const draftFields = {
      adviser_summary: summary.trim(),
      medication_decision: medicationDecision,
      medication_details: details,
    };
    const draftQuery = pendingDraftId
      ? client.from("adviser_reports").update(draftFields).eq("id", pendingDraftId)
      : client.from("adviser_reports").insert({
          case_id: selected.id,
          version,
          created_by: user?.id,
          status: "draft",
          ...draftFields,
        });
    const { data, error } = await draftQuery.select("id").single();
    if (error || !data) {
      setNotice("Could not save this private draft. Confirm migration 005 is applied, then retry.");
      setBusy(false);
      return;
    }
    setPendingDraftId(data.id);
    setSavedDraftSnapshot(snapshot);
    setNotice("Draft saved privately. It is not visible to the farmer until you approve and send it.");
    await loadCase(selected);
    await loadCases();
    setBusy(false);
  }

  async function approveReport() {
    if (!selected || !pendingDraftId) {
      setNotice("Save the adviser report as a draft before approving it.");
      return;
    }
    if (draftSnapshot(summary, medicationDecision, medication) !== savedDraftSnapshot) {
      setNotice("Save your latest edits as a new draft version before approving.");
      return;
    }
    setBusy(true);
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data: { user } } = await client.auth.getUser();
    const { error } = await client.from("adviser_reports").update({
      status: "approved",
      approved_by: user?.id,
      approved_at: new Date().toISOString(),
    }).eq("id", pendingDraftId);
    if (error) {
      setNotice("The draft is saved, but approval did not complete. It remains private; retry after checking your access.");
    } else {
      setPendingDraftId(null);
      setSavedDraftSnapshot("");
      setNotice("Adviser report approved and delivered to this farmer.");
    }
    await loadCase(selected);
    await loadCases();
    setBusy(false);
  }

  async function markResolved() {
    if (!selected || mode !== "adviser") return;
    setBusy(true);
    setNotice(null);
    const { error } = await getSupabaseBrowserClient().from("farmer_cases").update({ status: "resolved", resolved_at: new Date().toISOString() }).eq("id", selected.id);
    if (error) setNotice("Could not mark this case solved. Check your organization access.");
    else {
      setNotice("Case marked solved and moved to the solved history.");
      await loadCases();
      const resolvedCase = { ...selected, status: "resolved" };
      setSelected(resolvedCase);
      selectedId.current = resolvedCase.id;
    }
    setBusy(false);
  }

  function applyVoiceDraft(text: string) {
    setSummary(text);
    setMedicationDecision("more_information_required");
    setMedication(EMPTY_MEDICATION);
  }

  const normalizedSearch = search.trim().toLowerCase();
  const filteredCases = useMemo(() => cases.filter((item) => caseMatchesSearch(item, normalizedSearch)), [cases, normalizedSearch]);
  const activeCases = filteredCases.filter((item) => !isResolved(item.status));
  const resolvedCases = filteredCases.filter((item) => isResolved(item.status));
  const latestApproved = reports.find((report) => report.status === "approved");
  const farmerReport = selected?.farmer_report ?? {};
  const area = selected?.confirmed_area ?? {};
  const profileNameChanged = profileName.trim().replace(/\s+/g, " ") !== savedProfileName;
  const dashboardCopy = t(dashboardLanguage).dashboard;

  function selectCase(item: CaseRow) {
    setProfileOpen(false);
    setMobileNavigationOpen(false);
    void loadCase(item);
  }

  function navigation(idPrefix: "desktop" | "mobile") {
    return (
    <CaseNavigation
      copy={dashboardCopy}
      idPrefix={idPrefix}
      mode={mode}
      search={search}
      onSearch={setSearch}
      loading={loading}
      activeCases={activeCases}
      resolvedCases={resolvedCases}
      showResolved={showResolved}
      onToggleResolved={() => setShowResolved((open) => !open)}
      selectedId={selected?.id ?? null}
      unreadCaseIds={unreadCaseIds}
      onSelect={selectCase}
    />
    );
  }

  if (mode === "farmer" && dashboardContent && !selected && !profileOpen) {
    return (
      <FarmerDashboardControlsProvider value={{
        language: dashboardLanguage,
        onLanguageChange: setDashboardLanguage,
        onOpenCases: () => setMobileNavigationOpen(true),
        onOpenProfile: () => void openProfile(),
      }}>
        <div className="flex min-h-screen bg-[#F3F5EF]">
          <aside aria-label="Crop case history" className="sticky top-0 hidden h-screen w-72 shrink-0 overflow-y-auto border-r border-emerald-950/10 bg-[#E9EEE6] p-4 lg:block xl:w-80">
            <div className="mb-5 flex items-center gap-3 border-b border-emerald-950/10 pb-4">
              <Image src="/icon.svg" alt="" width={38} height={38} priority className="rounded-xl" />
              <div><p className="text-sm font-extrabold text-stone-900">{t(dashboardLanguage).appName}</p><p className="text-xs text-stone-600">{dashboardCopy.cropCases}</p></div>
            </div>
            <h2 className="mb-3 px-1 text-sm font-bold text-stone-800">{dashboardCopy.caseHistory}</h2>
            {navigation("desktop")}
          </aside>
          <div className="min-w-0 flex-1">{dashboardContent}</div>
          {mobileNavigationOpen && <div className="fixed inset-0 z-50 lg:hidden"><button type="button" aria-label="Close crop case menu" onClick={() => setMobileNavigationOpen(false)} className="absolute inset-0 bg-stone-950/40" /><aside role="dialog" aria-modal="true" aria-label={dashboardCopy.caseHistory} className="absolute inset-y-0 left-0 flex w-[min(88vw,22rem)] flex-col overflow-y-auto bg-[#F3F5EF] p-4 shadow-2xl"><div className="mb-5 border-b border-emerald-950/10 pb-4"><div className="flex items-center justify-between gap-3"><div className="flex items-center gap-3"><Image src="/icon.svg" alt="" width={38} height={38} className="rounded-xl" /><div><p className="text-sm font-extrabold text-stone-900">{t(dashboardLanguage).appName}</p><p className="text-xs text-stone-600">{dashboardCopy.cropCases}</p></div></div><button type="button" autoFocus aria-label="Close crop case menu" onClick={() => setMobileNavigationOpen(false)} className="grid size-11 place-items-center rounded-xl border border-stone-300 bg-white text-stone-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-900"><X size={19} /></button></div><div className="mt-5"><p className="text-sm font-bold text-stone-800">{dashboardCopy.caseHistory}</p><p className="mt-1 text-xs text-stone-600">{dashboardCopy.menuHint}</p></div></div>{navigation("mobile")}</aside></div>}
        </div>
      </FarmerDashboardControlsProvider>
    );
  }

  return (
    <main className="min-h-screen bg-[#F3F5EF] px-3 py-3 sm:px-6 sm:py-5">
      <section className="mx-auto max-w-[1500px]">
        <header className="flex items-center justify-between gap-3 border-b border-emerald-950/10 pb-4">
          <div className="flex min-w-0 items-center gap-3">
            {mode === "farmer" && <button type="button" aria-label={profileOpen ? "Back to dashboard" : "Open crop case menu"} aria-expanded={profileOpen ? undefined : mobileNavigationOpen} onClick={() => { if (profileOpen) { setSelected(null); selectedId.current = null; setProfileOpen(false); onBack?.(); } else setMobileNavigationOpen(true); }} className={`grid size-11 shrink-0 place-items-center rounded-xl border border-stone-300 bg-white text-emerald-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900 ${profileOpen ? "" : "lg:hidden"}`}>{profileOpen ? <ArrowLeft size={20} /> : <Menu size={20} />}</button>}
            {mode === "adviser" && selected && <button type="button" aria-label="Back to case desk" onClick={() => { setSelected(null); selectedId.current = null; }} className="grid size-11 shrink-0 place-items-center rounded-xl border border-stone-300 bg-white text-emerald-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900"><ArrowLeft size={20} /></button>}
            <Image src="/icon.svg" alt="Kheti Lens leaf logo" width={40} height={40} priority className="rounded-xl" />
            <div className="min-w-0">
              <h1 className="truncate text-lg font-extrabold text-stone-900 sm:text-xl">{profileOpen ? dashboardCopy.yourProfile : mode === "farmer" ? dashboardCopy.cropCases : t("en").appName}</h1>
              {mode === "adviser" && <p className="max-w-56 truncate text-xs text-stone-600">{`${partnerNames.join(" · ") || "Organization"} case desk`}</p>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            {(onBack || dashboardContent) && !profileOpen && <button onClick={() => { setSelected(null); selectedId.current = null; setProfileOpen(false); onBack?.(); }} className="min-h-10 rounded-xl border border-stone-300 bg-white px-2 py-2 text-xs font-bold sm:px-3 sm:text-sm">{dashboardCopy.backToDashboard}</button>}
            {mode === "farmer" ? !profileOpen && <button type="button" onClick={() => void openProfile()} aria-label="Open your profile" className="grid size-11 place-items-center rounded-xl border border-stone-300 bg-white text-emerald-950 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900"><UserRound size={19} /></button> : <>
              <button type="button" aria-label="Refresh cases" title="Refresh cases" onClick={() => void loadCases()} className="grid size-10 place-items-center rounded-xl border border-stone-300 bg-white text-stone-700 hover:bg-stone-50"><RefreshCw size={17} /></button>
              <button type="button" aria-label={dashboardCopy.signOut} title={dashboardCopy.signOut} onClick={() => setSignOutConfirmationOpen(true)} className="grid size-10 place-items-center rounded-xl text-emerald-900 hover:bg-emerald-100"><LogOut size={17} /></button>
            </>}
          </div>
        </header>

        {notice && <p role="status" className="mt-4 rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{notice}</p>}

        {profileOpen ? (
          <section aria-labelledby="profile-heading" className="mx-auto mt-7 max-w-2xl rounded-3xl bg-white p-5 shadow-sm ring-1 ring-stone-200 sm:mt-10 sm:p-8">
            <div className="flex items-center gap-4">
              <div className="grid size-14 place-items-center rounded-2xl bg-[#E8F0E7] text-emerald-950"><UserRound size={25} /></div>
              <div><p className="text-sm font-semibold text-emerald-800">{dashboardCopy.accountSettings}</p><h2 id="profile-heading" className="text-2xl font-extrabold text-stone-900">{dashboardCopy.yourProfile}</h2></div>
            </div>
            {profileLoading ? <p role="status" className="mt-7 rounded-xl bg-stone-50 p-4 text-sm text-stone-600">{dashboardCopy.loadingProfile}</p> : <form onSubmit={(event) => void saveProfile(event)} className="mt-7 space-y-5">
              <label className="block text-sm font-bold text-stone-800" htmlFor="farmer-profile-name">{dashboardCopy.fullName}<input id="farmer-profile-name" autoComplete="name" maxLength={120} minLength={2} required value={profileName} onChange={(event) => setProfileName(event.target.value)} className="mt-2 min-h-12 w-full rounded-xl border border-stone-300 px-4 text-base font-normal focus:border-emerald-800 focus:outline-none focus:ring-2 focus:ring-emerald-100" /></label>
              <div><label className="block text-sm font-bold text-stone-800" htmlFor="farmer-profile-email">{dashboardCopy.emailAddress}</label><input id="farmer-profile-email" type="email" value={profileEmail} readOnly className="mt-2 min-h-12 w-full rounded-xl border border-stone-200 bg-stone-50 px-4 text-base text-stone-600" /><p className="mt-1.5 text-xs leading-5 text-stone-500">{dashboardCopy.verifiedEmailHint}</p></div>
              <div className="flex flex-wrap gap-2 border-t border-stone-100 pt-5"><button type="submit" disabled={profileSaving || profileLoading || !profileNameChanged} className="min-h-12 rounded-xl bg-emerald-950 px-5 py-3 text-sm font-bold text-white hover:bg-emerald-900 disabled:cursor-not-allowed disabled:opacity-40">{dashboardCopy.save}</button><button type="button" onClick={() => setSignOutConfirmationOpen(true)} className="min-h-12 rounded-xl px-4 py-3 text-sm font-bold text-emerald-900 hover:bg-emerald-50 sm:ml-auto">{dashboardCopy.signOut}</button></div>
            </form>}
          </section>
        ) : mode === "adviser" && !selected ? (
          <div className="mt-4">
            <label className="relative block w-full max-w-xl sm:max-w-2xl lg:max-w-4xl xl:max-w-5xl 2xl:max-w-6xl" htmlFor="case-desk-search"><span className="sr-only">Search cases</span><Search size={17} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" /><input id="case-desk-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search cases by farmer, ticket, or crop" className="min-h-11 w-full rounded-xl border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-100" /></label>
            <div className="mt-4 grid items-start gap-4 lg:grid-cols-[24rem_minmax(0,1fr)] xl:grid-cols-[25rem_minmax(0,1fr)]">
              <aside aria-label="Case history" className="min-w-0 rounded-3xl bg-[#E9EEE6] p-3 sm:p-4">{navigation("desktop")}</aside>
              <section className="flex min-h-72 flex-col justify-center rounded-3xl bg-white p-6 text-sm leading-6 text-stone-600 shadow-sm ring-1 ring-stone-200/80 sm:min-h-80 sm:p-10">
                <h2 className="text-2xl font-extrabold text-stone-900">{loading ? dashboardCopy.loadingCases : cases.length ? dashboardCopy.chooseCase : dashboardCopy.noCases}</h2>
                {!loading && cases.length === 0 && <p className="mt-2 max-w-lg">{dashboardCopy.sharedCasesHint}</p>}
              </section>
            </div>
          </div>
        ) : <div className={`mt-4 grid min-h-[calc(100vh-110px)] items-start gap-4 ${mode === "farmer" ? "lg:grid-cols-[19rem_minmax(0,1fr)]" : "grid-cols-1"}`}>
          {mode === "farmer" && <aside aria-label="Crop case navigation" className="sticky top-4 hidden max-h-[calc(100vh-140px)] min-w-0 overflow-y-auto rounded-3xl bg-[#E9EEE6] p-3 lg:block">{navigation("desktop")}</aside>}

          {!selected ? (
            <section className="flex min-h-72 flex-col justify-center rounded-3xl bg-white p-6 text-sm leading-6 text-stone-600 shadow-sm ring-1 ring-stone-200/80 sm:p-10">
              <h2 className="text-2xl font-extrabold text-stone-900">{loading ? dashboardCopy.loadingCases : cases.length ? dashboardCopy.chooseCase : dashboardCopy.noCases}</h2>
              {!loading && cases.length === 0 && <p className="mt-2 max-w-lg">{dashboardCopy.sharedCasesHint}</p>}
            </section>
          ) : (
            <section className="min-w-0 space-y-4">
              <article className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-bold uppercase tracking-wide text-emerald-800">{selected.ticket_code} · {selected.status.replaceAll("_", " ")}</p>
                    <h2 className="mt-1 break-words text-xl font-extrabold text-stone-900">{String(farmerReport.crop_name ?? dashboardCopy.cropReport)}</h2>
                    <p className="mt-1 text-sm text-stone-600">{String(area.municipality ?? "")}{area.district ? `, ${String(area.district)}` : ""}</p>
                  </div>
                  {mode === "adviser" && <div className="min-w-0 text-left text-sm sm:text-right"><p className="font-bold text-stone-900">{selected.farmer_name}</p><a className="break-all text-emerald-800 underline" href={`mailto:${encodeURIComponent(selected.farmer_email)}?subject=${encodeURIComponent(`Kheti Lens ${selected.ticket_code}`)}`}>{selected.farmer_email}</a></div>}
                </div>
                <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-stone-700">{String(farmerReport.summary ?? "")}</p>
                {typeof farmerReport.farmer_notes === "string" && farmerReport.farmer_notes && <p className="mt-2 whitespace-pre-wrap rounded-xl bg-stone-50 p-3 text-sm leading-6"><strong>Farmer notes:</strong> {farmerReport.farmer_notes}</p>}
                {mode === "adviser" && !isResolved(selected.status) && <button type="button" disabled={busy} onClick={() => void markResolved()} className="mt-4 min-h-10 rounded-xl border border-stone-300 px-3 py-2 text-sm font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50">Mark case solved</button>}
              </article>

              <article className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div><h3 className="font-extrabold text-stone-900">Farmer’s shared PDF</h3><p className="mt-1 text-xs text-stone-500">This private file is available to the farmer and assigned organization.</p></div>
                  {pdfUrl && <div className="flex gap-2"><a href={pdfUrl} target="_blank" rel="noopener noreferrer" className="min-h-9 rounded-lg border border-stone-300 px-3 py-2 text-xs font-bold text-stone-700">Open PDF</a><a href={pdfUrl} download="summary.pdf" className="min-h-9 rounded-lg bg-emerald-900 px-3 py-2 text-xs font-bold text-white">Download</a></div>}
                </div>
                {pdfLoading && <p role="status" className="mt-3 rounded-xl bg-stone-50 p-4 text-sm text-stone-600">Opening the private PDF…</p>}
                {!pdfLoading && pdfUrl && <iframe title={`Farmer PDF for ${selected.ticket_code}`} src={pdfUrl} loading="lazy" className="mt-4 h-[420px] w-full rounded-xl border border-stone-200 bg-stone-100 sm:h-[620px]" />}
                {!pdfLoading && !pdfUrl && <p className="mt-3 rounded-xl bg-stone-50 p-4 text-sm text-stone-600">No shared PDF is attached to this case.</p>}
              </article>

              {mode === "farmer" && latestApproved && <ApprovedReport report={latestApproved} />}
              {mode === "farmer" && !latestApproved && <p className="rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-950">This case is waiting for an adviser-approved response. No treatment or medication recommendation has been sent.</p>}
              {mode === "farmer" && <CaseVoiceFollowUp key={selected.id} caseId={selected.id} />}

              <article className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:p-5">
                <h3 className="font-extrabold text-stone-900">Case history and updates</h3>
                <div className="mt-3 max-h-80 space-y-3 overflow-y-auto">
                  {messages.length === 0 && <p className="text-sm text-stone-500">No updates yet.</p>}
                  {messages.map((item) => <div key={item.id} className={`rounded-xl p-3 ${item.sender_type === mode ? "ml-4 bg-emerald-50 sm:ml-8" : "mr-4 bg-stone-50 sm:mr-8"}`}><p className="text-xs font-bold capitalize text-stone-500">{item.sender_type} · {new Date(item.created_at).toLocaleString()}</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-stone-800">{item.body}</p></div>)}
                </div>
                {mode === "adviser" && voiceSessions.length > 0 && <details className="mt-3 rounded-xl border border-stone-200 bg-stone-50 p-3"><summary className="cursor-pointer text-sm font-semibold text-stone-800">Saved voice session transcripts ({voiceSessions.length})</summary><div className="mt-3 max-h-72 space-y-3 overflow-y-auto">{voiceSessions.map((saved) => <article key={saved.id} className="border-t border-stone-200 pt-3"><p className="text-xs text-stone-500">{saved.mode === "adviser_scribe" ? "Adviser scribe" : "Farmer follow-up"} · {new Date(saved.started_at).toLocaleString()} · {saved.metadata?.provider ?? "gemini_live"} · {saved.model_used ?? "model unavailable"}{saved.prompt_version ? ` · ${saved.prompt_version}` : ""}{typeof saved.metadata?.reconnect_count === "number" ? ` · ${saved.metadata.reconnect_count} reconnects` : ""}{saved.ended_at ? " · complete" : " · interrupted"}</p>{saved.transcript.map((turn, index) => <p key={`${saved.id}-${index}`} className="mt-1 whitespace-pre-wrap text-sm leading-5 text-stone-700"><strong className="capitalize">{turn.speaker}:</strong> {turn.text}</p>)}{saved.context_snapshot && <details className="mt-2 rounded-lg bg-white p-2"><summary className="cursor-pointer text-xs font-semibold text-stone-700">Case context supplied to Live</summary><pre className="mt-2 max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs text-stone-600">{saved.context_snapshot}</pre></details>}</article>)}</div></details>}
                <form onSubmit={(event) => void sendMessage(event)} className="mt-4 flex flex-col gap-2 sm:flex-row">
                  <textarea aria-label="Case message" maxLength={5000} value={message} onChange={(event) => setMessage(event.target.value)} placeholder={mode === "farmer" ? "Ask a follow-up question…" : "Ask the farmer for more information or send an update…"} className="min-h-12 flex-1 rounded-xl border border-stone-300 p-3 text-sm" required />
                  <button disabled={busy || !message.trim()} className="min-h-11 rounded-xl bg-emerald-900 px-4 py-3 text-sm font-bold text-white disabled:opacity-50">Send update</button>
                </form>
              </article>

              {mode === "adviser" && (
                <div className="space-y-4">
                  <CaseVoiceScribe key={selected.id} caseId={selected.id} onDraftReady={applyVoiceDraft} />
                  <article className="rounded-2xl bg-white p-4 shadow-xs ring-1 ring-stone-200/80 sm:p-5">
                    <h3 className="font-extrabold text-stone-900">Adviser report draft</h3>
                    <p className="mt-1 text-sm leading-5 text-stone-600">Review every detail. Saving keeps a private draft. The farmer sees it only after you approve and send it.</p>
                    <label className="mt-4 block text-sm font-semibold text-stone-800">Summary<textarea value={summary} onChange={(event) => setSummary(event.target.value)} maxLength={8000} rows={6} className="mt-2 w-full rounded-xl border border-stone-300 p-3 text-sm font-normal leading-6" placeholder="Write your findings, uncertainty, and next steps in your own words." /></label>
                    <label className="mt-3 block text-sm font-semibold text-stone-800">Medication decision<select value={medicationDecision} onChange={(event) => setMedicationDecision(event.target.value as AdviserReport["medication_decision"])} className="mt-2 min-h-11 w-full rounded-xl border border-stone-300 bg-white px-3 text-sm"><option value="more_information_required">Need more information</option><option value="not_needed">No medication needed</option><option value="prescribed">Medication prescribed</option></select></label>
                    {medicationDecision === "prescribed" && <div className="mt-3 grid gap-2 sm:grid-cols-2">{([ ["product_name", "Product name"], ["label_dose", "Dose exactly as verified label states"], ["unit", "Unit"], ["application", "Where / how to apply"], ["frequency", "Frequency / timing"], ["label_reference", "Label or source reviewed"]] as const).map(([key, label]) => <input key={key} aria-label={label} placeholder={label} value={medication[key]} onChange={(event) => setMedication({ ...medication, [key]: event.target.value })} className="min-h-11 rounded-xl border border-stone-300 px-3 text-sm" />)}</div>}
      {pendingDraftId && <p className="mt-3 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">A private draft is saved. Save any edits before approving.</p>}
                    <div className="mt-4 flex flex-wrap gap-2"><button type="button" disabled={busy || !summary.trim()} onClick={() => void saveReportDraft()} className="min-h-11 rounded-xl border border-emerald-900 px-4 py-2 text-sm font-bold text-emerald-900 disabled:opacity-50">Save draft</button><button type="button" disabled={busy || !pendingDraftId} onClick={() => void approveReport()} className="min-h-11 rounded-xl bg-emerald-900 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Approve and send to farmer</button></div>
                  </article>
                </div>
              )}
            </section>
          )}
        </div>}
      </section>
      {mobileNavigationOpen && mode === "farmer" && <div className="fixed inset-0 z-50 lg:hidden"><button type="button" aria-label="Close crop case menu" onClick={() => setMobileNavigationOpen(false)} className="absolute inset-0 bg-stone-950/40" /><aside role="dialog" aria-modal="true" aria-label="Crop case menu" className="absolute inset-y-0 left-0 flex w-[min(88vw,22rem)] flex-col overflow-y-auto bg-[#F3F5EF] p-4 shadow-2xl"><div className="mb-4 flex items-center justify-between"><p className="text-lg font-extrabold text-stone-900">Crop cases</p><button type="button" autoFocus aria-label="Close crop case menu" onClick={() => setMobileNavigationOpen(false)} className="grid size-11 place-items-center rounded-xl border border-stone-300 bg-white text-stone-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-emerald-900"><X size={19} /></button></div>{navigation("mobile")}</aside></div>}
      {signOutConfirmationOpen && <div className="fixed inset-0 z-[60] grid place-items-center bg-stone-950/45 p-4"><button type="button" aria-label={dashboardCopy.cancel} onClick={() => setSignOutConfirmationOpen(false)} className="absolute inset-0" /><section role="alertdialog" aria-modal="true" aria-labelledby="sign-out-title" aria-describedby="sign-out-description" className="relative w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl"><h2 id="sign-out-title" className="text-lg font-extrabold text-stone-900">{dashboardCopy.confirmSignOut}</h2><p id="sign-out-description" className="mt-2 text-sm leading-6 text-stone-600">{dashboardCopy.signOutPrompt}</p><div className="mt-5 flex justify-end gap-2"><button type="button" autoFocus onClick={() => setSignOutConfirmationOpen(false)} className="min-h-11 rounded-xl border border-stone-300 px-4 py-2 text-sm font-bold text-stone-700 hover:bg-stone-50">{dashboardCopy.cancel}</button><button type="button" onClick={onSignOut} className="min-h-11 rounded-xl bg-emerald-950 px-4 py-2 text-sm font-bold text-white hover:bg-emerald-900">{dashboardCopy.signOut}</button></div></section></div>}
    </main>
  );
}

type DashboardCopy = ReturnType<typeof t>["dashboard"];

function CaseNavigation({ idPrefix, mode, search, onSearch, loading, activeCases, resolvedCases, showResolved, onToggleResolved, selectedId, unreadCaseIds, onSelect, copy }: Readonly<{
  idPrefix: "desktop" | "mobile";
  copy: DashboardCopy;
  mode: "farmer" | "adviser";
  search: string;
  onSearch: (value: string) => void;
  loading: boolean;
  activeCases: CaseRow[];
  resolvedCases: CaseRow[];
  showResolved: boolean;
  onToggleResolved: () => void;
  selectedId: string | null;
  unreadCaseIds: string[];
  onSelect: (item: CaseRow) => void;
}>) {
  return <div className="space-y-5">
    {(mode !== "adviser" || idPrefix === "mobile") && <label className="relative block" htmlFor={`${idPrefix}-case-search`}><span className="sr-only">{copy.searchCases}</span><Search size={17} aria-hidden="true" className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" /><input id={`${idPrefix}-case-search`} type="search" value={search} onChange={(event) => onSearch(event.target.value)} placeholder={copy.searchCases} className="min-h-11 w-full rounded-xl border border-stone-300 bg-white py-2 pl-9 pr-3 text-sm outline-none focus:border-emerald-800 focus:ring-2 focus:ring-emerald-100" /></label>}
    <section aria-labelledby={`${idPrefix}-active-cases-heading`} className="space-y-2.5"><div className="flex items-center justify-between px-1"><h2 id={`${idPrefix}-active-cases-heading`} className="text-sm font-bold text-stone-800">{copy.recentCases}</h2><span className="rounded-full bg-white px-2.5 py-1 text-xs font-bold text-emerald-900">{activeCases.length}</span></div>{loading && <p role="status" className="rounded-xl bg-white p-4 text-sm text-stone-600">{copy.loadingCases}</p>}{!loading && activeCases.length === 0 && <p className="rounded-xl bg-white p-4 text-sm leading-6 text-stone-600">{search ? copy.noSearchResults : copy.noOpenCases}</p>}{activeCases.map((item) => <CaseCard key={item.id} item={item} mode={mode} copy={copy} selected={selectedId === item.id} unread={unreadCaseIds.includes(item.id)} onSelect={() => onSelect(item)} />)}</section>
    {resolvedCases.length > 0 && <section className="overflow-hidden rounded-xl border border-stone-200/80 bg-white"><button type="button" aria-expanded={showResolved} onClick={onToggleResolved} className="flex min-h-12 w-full items-center justify-between px-3 text-left"><span className="text-sm font-bold text-stone-700">{copy.pastCases}</span><span className="text-xs font-semibold text-stone-500">{resolvedCases.length} {showResolved ? "−" : "+"}</span></button>{showResolved && <div className="space-y-2 border-t border-stone-100 p-2">{resolvedCases.map((item) => <CaseCard key={item.id} item={item} mode={mode} copy={copy} selected={selectedId === item.id} unread={unreadCaseIds.includes(item.id)} onSelect={() => onSelect(item)} />)}</div>}</section>}
  </div>;
}

function CaseCard({
  item,
  mode,
  copy,
  selected,
  unread,
  onSelect,
}: Readonly<{ item: CaseRow; mode: "farmer" | "adviser"; copy: DashboardCopy; selected: boolean; unread: boolean; onSelect: () => void }>) {
  const caseStatus = copy.caseStatuses[item.status as keyof typeof copy.caseStatuses] ?? item.status.replaceAll("_", " ");
  return (
    <button type="button" onClick={onSelect} className={`w-full rounded-2xl border p-4 text-left shadow-xs transition hover:border-emerald-700 ${selected ? "border-emerald-800 bg-emerald-50" : "border-stone-200 bg-white"}`}>
      <span className="flex items-center justify-between gap-2"><strong className="text-sm text-stone-900">{mode === "farmer" ? item.ticket_code : item.farmer_name}</strong>{unread ? <span className="rounded-full bg-rose-100 px-2 py-1 text-[10px] font-extrabold tracking-wide text-rose-800">{copy.newUpdate}</span> : <span className="rounded-full bg-stone-100 px-2 py-1 text-xs text-stone-700">{caseStatus}</span>}</span>
      <span className="mt-2 flex items-start justify-between gap-2"><span className="text-sm font-semibold text-emerald-950">{String(item.farmer_report.crop_name ?? copy.cropReport)}</span><span className="text-xs font-semibold text-stone-500">{item.ticket_code}</span></span>
      <span className="mt-1 block text-xs text-stone-600">{String(item.confirmed_area.municipality ?? "")}{item.confirmed_area.district ? `, ${String(item.confirmed_area.district)}` : ""}</span>
      <span className="mt-2 block text-xs text-stone-400">{mode === "adviser" ? copy.updated : copy.lastUpdate} · {new Date(item.last_activity_at).toLocaleString()}</span>
    </button>
  );
}

function ApprovedReport({ report }: Readonly<{ report: AdviserReport }>) {
  return (
    <article className="rounded-2xl border border-emerald-300 bg-emerald-50 p-4 sm:p-5">
      <p className="text-xs font-extrabold uppercase tracking-wide text-emerald-900">JTA-approved report · version {report.version}</p>
      <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-emerald-950">{report.adviser_summary}</p>
      {report.medication_decision === "prescribed" ? <div className="mt-4 rounded-xl bg-white p-4"><p className="font-bold">Medication details recorded by the JTA</p>{report.medication_details.map((detail, index) => <dl key={index} className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm">{Object.entries(detail).map(([key, value]) => <div className="contents" key={key}><dt className="capitalize text-stone-500">{key.replaceAll("_", " ")}</dt><dd className="font-semibold text-stone-800">{value}</dd></div>)}</dl>)}<p className="mt-3 text-xs text-stone-600">Show the downloaded Summary PDF and product label to an agriculture adviser or licensed plant-medicine shop before buying or applying.</p></div> : report.medication_decision === "not_needed" ? <p className="mt-3 rounded-xl bg-white p-3 text-sm font-semibold">The JTA explicitly recorded that no medication is needed for this case.</p> : <p className="mt-3 rounded-xl bg-white p-3 text-sm">The JTA needs more information before giving a recommendation. Reply in this ticket.</p>}
    </article>
  );
}
