"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";

const DEMO_CONTACT_MODE = process.env.NEXT_PUBLIC_AGRICULTURE_CONTACTS_MODE === "demo";

type PendingAccount = {
  user_id: string;
  email: string;
  display_name: string;
  account_type: "adviser" | "organization";
  requested_organization: string;
  created_at: string;
};
type PartnerOrg = {
  id: string;
  display_name: string;
  organization_type: string;
  district: string;
  municipality: string;
  verified_source_url: string | null;
  is_demo: boolean;
};

export function OrganizationAdminReview({
  onSignOut,
}: Readonly<{ onSignOut: () => void }>) {
  const [accounts, setAccounts] = useState<PendingAccount[]>([]);
  const [organizations, setOrganizations] = useState<PartnerOrg[]>([]);
  const [selectedOrg, setSelectedOrg] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [noticeKind, setNoticeKind] = useState<"error" | "success">("success");
  const [partnerDirectoryOpen, setPartnerDirectoryOpen] = useState(false);
  const [orgForm, setOrgForm] = useState({ display_name: "", organization_type: "krishi_gyan_kendra", district: "", municipality: "", verified_source_url: "", phone_display: "", website_url: "", latitude: "", longitude: "" });

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const [accountsResult, orgsResult] = await Promise.all([
      client.from("account_profiles").select("user_id, email, display_name, account_type, requested_organization, created_at").eq("access_status", "pending_review").order("created_at", { ascending: true }),
      client.from("partner_organizations").select("id, display_name, organization_type, district, municipality, verified_source_url, is_demo").eq("is_active", true).eq("is_demo", DEMO_CONTACT_MODE).order("display_name"),
    ]);
    if (accountsResult.error || orgsResult.error) {
      setNoticeKind("error");
      setNotice("Could not load admin data. Check that the case-loop SQL is applied and this account is listed as a platform admin.");
    } else {
      const rows = (accountsResult.data ?? []) as PendingAccount[];
      const orgRows = (orgsResult.data ?? []) as PartnerOrg[];
      setAccounts(rows);
      setOrganizations(orgRows);
      setSelectedOrg((current) => {
        const next = { ...current };
        for (const account of rows) {
          if (!next[account.user_id]) {
            const match = orgRows.find((org) => org.display_name.trim().toLowerCase() === account.requested_organization.trim().toLowerCase());
            if (match) next[account.user_id] = match.id;
          }
        }
        return next;
      });
    }
    setLoading(false);
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function createPartner(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy("partner");
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) {
      setNoticeKind("error");
      setNotice("Sign in again before adding a partner.");
      setBusy(null);
      return;
    }
    const { error } = await client.from("partner_organizations").insert({
      display_name: orgForm.display_name.trim(),
      organization_type: orgForm.organization_type,
      district: orgForm.district.trim(),
      municipality: orgForm.municipality.trim(),
      service_area: `${orgForm.municipality.trim()}, ${orgForm.district.trim()}`,
      verified_source_url: DEMO_CONTACT_MODE ? null : orgForm.verified_source_url.trim(),
      is_demo: DEMO_CONTACT_MODE,
      phone_display: orgForm.phone_display.trim() || null,
      website_url: orgForm.website_url.trim() || null,
      latitude: DEMO_CONTACT_MODE ? Number(orgForm.latitude) : null,
      longitude: DEMO_CONTACT_MODE ? Number(orgForm.longitude) : null,
      is_active: true,
      created_by: user.id,
    });
    if (error) {
      setNoticeKind("error");
      setNotice(DEMO_CONTACT_MODE
        ? "Demo partner was not added. Check the map coordinates are within Nepal and complete the required fields."
        : "Partner was not added. Use a verified HTTPS organization source and complete every required field.");
    }
    else {
      setOrgForm({ display_name: "", organization_type: "krishi_gyan_kendra", district: "", municipality: "", verified_source_url: "", phone_display: "", website_url: "", latitude: "", longitude: "" });
      await load();
      setPartnerDirectoryOpen(false);
      setNoticeKind("success");
      setNotice(DEMO_CONTACT_MODE
        ? "Demo partner added. Approve and assign a registered adviser account to let it receive farmer cases."
        : "Partner added. Select it on the JTA request below to assign access.");
    }
    setBusy(null);
  }

  async function review(account: PendingAccount, decision: "active" | "rejected") {
    setBusy(account.user_id);
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) {
      setNoticeKind("error");
      setNotice("Sign in again before reviewing an account.");
      setBusy(null);
      return;
    }
    if (decision === "active") {
      const organizationId = selectedOrg[account.user_id];
      if (!organizationId) {
        setNoticeKind("error");
        setNotice("Choose an active verified organization before approving this account.");
        setBusy(null);
        return;
      }
      const reviewedAt = new Date().toISOString();
      const { error: membershipError } = await client.from("organization_memberships").upsert({
        organization_id: organizationId,
        user_id: account.user_id,
        member_role: account.account_type === "organization" ? "manager" : "adviser",
        status: "active",
        reviewed_by: user.id,
        reviewed_at: reviewedAt,
      }, { onConflict: "organization_id,user_id" });
      if (membershipError) {
        setNoticeKind("error");
        setNotice("The organization assignment did not save, so the account remains pending.");
        setBusy(null);
        return;
      }
    }
    const { error } = await client.from("account_profiles").update({
      access_status: decision,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
    }).eq("user_id", account.user_id).eq("access_status", "pending_review");
    if (error) {
      await load();
      setNoticeKind("error");
      setNotice("Profile review did not complete. The account remains pending and cannot access cases; retry the review.");
      setBusy(null);
      return;
    }
    await load();
    setNoticeKind("success");
    setNotice(decision === "active" ? "JTA approved and assigned. They can now access cases for this organization." : "Account request declined.");
    setBusy(null);
  }

  return (
    <main className="min-h-screen bg-[#F6F4ED] px-3 py-4 sm:px-6 sm:py-8">
      <section className="mx-auto max-w-4xl">
        <header className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.14em] text-emerald-800 sm:text-sm">Kheti Lens · Platform</p>
            <h1 className="mt-1 text-2xl font-extrabold text-stone-900 sm:mt-2 sm:text-3xl">Admin review</h1>
            <p className="mt-1 max-w-xl text-sm leading-5 text-stone-600">Review JTA access and link each adviser to a verified partner.</p>
          </div>
          <button type="button" onClick={onSignOut} className="min-h-11 shrink-0 rounded-lg px-3 text-sm font-bold text-emerald-900 hover:bg-emerald-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900 sm:px-4">Sign out</button>
        </header>

        <details className="mt-4 rounded-xl border border-emerald-950/10 bg-[#EAF1E9] px-4 py-3 text-sm text-stone-800 sm:mt-6">
          <summary className="min-h-8 cursor-pointer font-bold text-emerald-950">How access approval works</summary>
          <ol className="mt-3 space-y-2 pl-5 leading-5 marker:font-bold marker:text-emerald-800">
            <li>Check the JTA’s affiliation with the requested office outside this app.</li>
            <li>If it is missing from the list, add it below. Live mode requires an official source; demo mode uses a clearly labeled in-app listing.</li>
            <li>Select the correct partner, then choose <strong>Approve and assign</strong>. This grants access to that partner’s cases.</li>
          </ol>
          <p className="mt-3 border-t border-emerald-950/10 pt-3 leading-5">Approval does not publish an adviser report. Each report still needs its own explicit approval before the farmer can see it.</p>
        </details>

        <section aria-labelledby="requests-heading" className="mt-4 rounded-xl border border-emerald-950/10 bg-white p-4 sm:mt-6 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="requests-heading" className="text-lg font-extrabold text-stone-900 sm:text-xl">JTA access requests</h2>
              <p className="mt-1 text-sm leading-5 text-stone-600">Verify the person and requested organization before assigning access.</p>
            </div>
            <button type="button" onClick={() => void load()} disabled={loading || busy !== null} className="min-h-10 rounded-lg px-3 text-sm font-semibold text-emerald-900 underline underline-offset-2 disabled:opacity-50">Refresh</button>
          </div>

          {loading && <p className="mt-4 rounded-lg bg-stone-50 p-3 text-sm text-stone-600" role="status">Loading requests…</p>}
          {!loading && accounts.length === 0 && <p className="mt-4 rounded-lg bg-stone-50 p-4 text-sm text-stone-600">No adviser or organization requests are waiting.</p>}
          {!loading && accounts.length > 0 && organizations.length === 0 && (
            <div className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm leading-5 text-amber-950">
              Add the verified partner organization first. Then it will appear in each request’s assignment list.
              <button type="button" onClick={() => setPartnerDirectoryOpen(true)} className="mt-2 block min-h-10 font-bold underline underline-offset-2">Add a partner organization</button>
            </div>
          )}

          <div className="mt-4 space-y-3">
            {accounts.map((account) => <article key={account.user_id} className="rounded-lg border border-stone-200 p-3.5 sm:p-4">
              <div className="min-w-0">
                <p className="break-words font-bold text-stone-900">{account.display_name}<span className="font-normal text-stone-600"> · {account.account_type === "adviser" ? "JTA / adviser" : "Organization"}</span></p>
                <p className="mt-1 break-all text-sm text-stone-600">{account.email}</p>
                <p className="mt-2 text-sm leading-5 text-stone-700"><span className="font-semibold">Requested:</span> {account.requested_organization}</p>
              </div>
              <div className="mt-3 space-y-2.5">
                <label className="block text-sm font-semibold text-stone-800" htmlFor={`organization-${account.user_id}`}>Assign to verified partner
                  <select id={`organization-${account.user_id}`} value={selectedOrg[account.user_id] ?? ""} onChange={(e) => setSelectedOrg({ ...selectedOrg, [account.user_id]: e.target.value })} disabled={organizations.length === 0 || busy !== null} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 bg-white px-3 text-base font-normal text-stone-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-900 disabled:bg-stone-100">
                    <option value="">Choose an organization</option>
                    {organizations.map((org) => <option key={org.id} value={org.id}>{org.display_name} · {org.municipality}, {org.district}</option>)}
                  </select>
                </label>
                <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
                  <button type="button" disabled={busy !== null || !selectedOrg[account.user_id]} onClick={() => void review(account, "active")} className="min-h-12 w-full rounded-lg bg-emerald-900 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-45">{busy === account.user_id ? "Saving…" : "Approve and assign"}</button>
                  <button type="button" disabled={busy !== null} onClick={() => void review(account, "rejected")} className="min-h-12 w-full rounded-lg border border-stone-300 px-4 py-3 text-sm font-bold text-stone-700 hover:bg-stone-50 disabled:opacity-50 sm:w-auto">Decline request</button>
                </div>
              </div>
            </article>)}
          </div>
          {notice && <p className={`mt-4 rounded-lg border p-3 text-sm leading-5 ${noticeKind === "error" ? "border-rose-300 bg-rose-50 text-rose-950" : "border-emerald-200 bg-emerald-50 text-emerald-950"}`} role={noticeKind === "error" ? "alert" : "status"}>{notice}</p>}
        </section>

        <details open={partnerDirectoryOpen} onToggle={(event) => setPartnerDirectoryOpen(event.currentTarget.open)} className="mt-4 rounded-xl border border-emerald-950/10 bg-white p-4 sm:mt-5 sm:p-6">
          <summary className="min-h-8 cursor-pointer text-base font-extrabold text-stone-900 sm:text-lg">Partner directory · add an organization</summary>
          {DEMO_CONTACT_MODE ? (
            <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm leading-5 text-amber-950">Demo-only directory is active. This listing will be marked as demo, will replace Tavily contacts in the app, and its phone number will not be callable. Use a demo phone number and a map pin you can explain.</p>
          ) : (
            <p className="mt-2 text-sm leading-5 text-stone-600">Use an official government source. Farmers can select a partner after an adviser is assigned to it.</p>
          )}
          <form onSubmit={createPartner} className="mt-4 grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold text-stone-800">Organization name
              <input aria-label="Organization name" placeholder="For example, Krishi Gyan Kendra" required maxLength={160} value={orgForm.display_name} onChange={(e) => setOrgForm({ ...orgForm, display_name: e.target.value })} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 px-3 text-base font-normal" />
            </label>
            <label className="text-sm font-semibold text-stone-800">Organization type
              <select aria-label="Organization type" value={orgForm.organization_type} onChange={(e) => setOrgForm({ ...orgForm, organization_type: e.target.value })} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 bg-white px-3 text-base font-normal"><option value="krishi_gyan_kendra">Krishi Gyan Kendra</option><option value="municipal_agriculture_office">Municipal agriculture office</option><option value="cooperative">Cooperative</option><option value="ngo">NGO / program</option><option value="private_adviser">Private adviser</option></select>
            </label>
            <label className="text-sm font-semibold text-stone-800">District
              <input aria-label="District" placeholder="District" required value={orgForm.district} onChange={(e) => setOrgForm({ ...orgForm, district: e.target.value })} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 px-3 text-base font-normal" />
            </label>
            <label className="text-sm font-semibold text-stone-800">Municipality
              <input aria-label="Municipality" placeholder="Municipality" required value={orgForm.municipality} onChange={(e) => setOrgForm({ ...orgForm, municipality: e.target.value })} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 px-3 text-base font-normal" />
            </label>
            {DEMO_CONTACT_MODE ? <>
              <label className="text-sm font-semibold text-stone-800">Demo phone number (display only)
                <input aria-label="Demo phone number" placeholder="Enter a demo-only number" value={orgForm.phone_display} onChange={(e) => setOrgForm({ ...orgForm, phone_display: e.target.value })} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 px-3 text-base font-normal" />
              </label>
              <label className="text-sm font-semibold text-stone-800">Website (optional)
                <input aria-label="Demo website" placeholder="https://example.org" type="url" value={orgForm.website_url} onChange={(e) => setOrgForm({ ...orgForm, website_url: e.target.value })} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 px-3 text-base font-normal" />
              </label>
              <label className="text-sm font-semibold text-stone-800">Map latitude
                <input aria-label="Map latitude" type="number" min="26" max="30.6" step="any" required value={orgForm.latitude} onChange={(e) => setOrgForm({ ...orgForm, latitude: e.target.value })} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 px-3 text-base font-normal" />
              </label>
              <label className="text-sm font-semibold text-stone-800">Map longitude
                <input aria-label="Map longitude" type="number" min="80" max="88.3" step="any" required value={orgForm.longitude} onChange={(e) => setOrgForm({ ...orgForm, longitude: e.target.value })} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 px-3 text-base font-normal" />
              </label>
              <p className="text-xs leading-5 text-stone-500 sm:col-span-2">Coordinates place the demo pin and determine the nearest-list ranking when the farmer shares GPS. Use a location you are authorized to show; the app labels this as a demo listing.</p>
            </> : <>
              <label className="text-sm font-semibold text-stone-800">Public phone number (optional)
                <input aria-label="Public phone number" placeholder="Number shown on the official source" value={orgForm.phone_display} onChange={(e) => setOrgForm({ ...orgForm, phone_display: e.target.value })} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 px-3 text-base font-normal" />
              </label>
              <label className="text-sm font-semibold text-stone-800">Website (optional)
                <input aria-label="Partner website" placeholder="https://official-site.gov.np" type="url" value={orgForm.website_url} onChange={(e) => setOrgForm({ ...orgForm, website_url: e.target.value })} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 px-3 text-base font-normal" />
              </label>
              <label className="text-sm font-semibold text-stone-800 sm:col-span-2">Verified official HTTPS source URL
                <input aria-label="Verified official HTTPS source" placeholder="https://official-organization-site.gov.np" type="url" required value={orgForm.verified_source_url} onChange={(e) => setOrgForm({ ...orgForm, verified_source_url: e.target.value })} className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 px-3 text-base font-normal" />
              </label>
            </>}
            <button disabled={busy !== null} className="min-h-12 rounded-lg bg-emerald-900 px-4 py-3 text-sm font-bold text-white hover:bg-emerald-800 disabled:opacity-50 sm:col-span-2">{busy === "partner" ? "Saving…" : DEMO_CONTACT_MODE ? "Add demo partner" : "Add verified partner"}</button>
          </form>
        </details>
      </section>
    </main>
  );
}
