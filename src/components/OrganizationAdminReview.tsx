"use client";

import { useCallback, useEffect, useState } from "react";
import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";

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
  const [orgForm, setOrgForm] = useState({ display_name: "", organization_type: "krishi_gyan_kendra", district: "", municipality: "", verified_source_url: "" });

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const [accountsResult, orgsResult] = await Promise.all([
      client.from("account_profiles").select("user_id, email, display_name, account_type, requested_organization, created_at").eq("access_status", "pending_review").order("created_at", { ascending: true }),
      client.from("partner_organizations").select("id, display_name, organization_type, district, municipality, verified_source_url").eq("is_active", true).order("display_name"),
    ]);
    if (accountsResult.error || orgsResult.error) {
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
      setNotice("Sign in again before adding a partner.");
      setBusy(null);
      return;
    }
    const { error } = await client.from("partner_organizations").insert({
      ...orgForm,
      verified_source_url: orgForm.verified_source_url.trim(),
      is_active: true,
      created_by: user.id,
    });
    if (error) setNotice("Partner was not added. Use a verified HTTPS organization source and complete every required field.");
    else {
      setOrgForm({ display_name: "", organization_type: "krishi_gyan_kendra", district: "", municipality: "", verified_source_url: "" });
      setNotice("Verified partner saved. Farmers can select it after an active adviser or organization member is assigned.");
      await load();
    }
    setBusy(null);
  }

  async function review(account: PendingAccount, decision: "active" | "rejected") {
    setBusy(account.user_id);
    setNotice(null);
    const client = getSupabaseBrowserClient();
    const { data: { user } } = await client.auth.getUser();
    if (!user) {
      setNotice("Sign in again before reviewing an account.");
      setBusy(null);
      return;
    }
    if (decision === "active") {
      const organizationId = selectedOrg[account.user_id];
      if (!organizationId) {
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
      setNotice("Profile review did not complete. The account remains pending and cannot access cases; retry the review.");
      await load();
      setBusy(null);
      return;
    }
    setNotice(decision === "active" ? "Account approved and linked to the selected organization." : "Account request declined.");
    await load();
    setBusy(null);
  }

  return (
    <main className="min-h-screen bg-[#F6F4ED] px-4 py-8 sm:px-8">
      <section className="mx-auto max-w-5xl">
        <header className="flex flex-wrap items-center justify-between gap-4">
          <div><p className="text-sm font-bold uppercase tracking-[0.16em] text-emerald-800">Kheti Lens · Platform</p><h1 className="mt-2 text-3xl font-extrabold text-stone-900">Admin review</h1></div>
          <button onClick={onSignOut} className="rounded-xl px-4 py-2 font-bold text-emerald-900 hover:bg-emerald-100">Sign out</button>
        </header>

        <div className="mt-7 rounded-2xl border border-emerald-950/10 bg-white p-5 shadow-sm sm:p-7">
          <h2 className="text-xl font-extrabold">Verified partner directory</h2>
          <p className="mt-2 text-sm leading-6 text-stone-600">Only organizations verified and added here can receive farmer cases. Public contact-search results are not partner accounts.</p>
          <form onSubmit={createPartner} className="mt-4 grid gap-3 sm:grid-cols-2">
            <input aria-label="Organization name" placeholder="Organization name" required maxLength={160} value={orgForm.display_name} onChange={(e) => setOrgForm({ ...orgForm, display_name: e.target.value })} className="rounded-xl border border-stone-300 px-3 py-2" />
            <select aria-label="Organization type" value={orgForm.organization_type} onChange={(e) => setOrgForm({ ...orgForm, organization_type: e.target.value })} className="rounded-xl border border-stone-300 bg-white px-3 py-2"><option value="krishi_gyan_kendra">Krishi Gyan Kendra</option><option value="municipal_agriculture_office">Municipal agriculture office</option><option value="cooperative">Cooperative</option><option value="ngo">NGO / program</option><option value="private_adviser">Private adviser</option></select>
            <input aria-label="District" placeholder="District" required value={orgForm.district} onChange={(e) => setOrgForm({ ...orgForm, district: e.target.value })} className="rounded-xl border border-stone-300 px-3 py-2" />
            <input aria-label="Municipality" placeholder="Municipality" required value={orgForm.municipality} onChange={(e) => setOrgForm({ ...orgForm, municipality: e.target.value })} className="rounded-xl border border-stone-300 px-3 py-2" />
            <input aria-label="Verified official HTTPS source" placeholder="Verified official HTTPS source URL" type="url" required value={orgForm.verified_source_url} onChange={(e) => setOrgForm({ ...orgForm, verified_source_url: e.target.value })} className="rounded-xl border border-stone-300 px-3 py-2 sm:col-span-2" />
            <button disabled={busy !== null} className="rounded-xl bg-emerald-900 px-4 py-3 font-bold text-white disabled:opacity-50 sm:col-span-2">{busy === "partner" ? "Saving…" : "Add verified partner"}</button>
          </form>
        </div>

        <div className="mt-5 rounded-2xl border border-emerald-950/10 bg-white p-5 shadow-sm sm:p-7">
          <h2 className="text-xl font-extrabold">Adviser and organization requests</h2>
          {loading && <p className="mt-4 text-stone-600" role="status">Loading requests…</p>}
          {!loading && accounts.length === 0 && <p className="mt-4 text-stone-600">No account requests are waiting.</p>}
          <div className="mt-4 space-y-4">
            {accounts.map((account) => <article key={account.user_id} className="rounded-xl border border-stone-200 p-4">
              <p className="font-bold text-stone-900">{account.display_name} · {account.account_type === "adviser" ? "JTA / adviser" : "Organization"}</p>
              <p className="mt-1 break-all text-sm text-stone-600">{account.email}</p>
              <p className="mt-1 text-sm text-stone-700">Requested organization: {account.requested_organization}</p>
              <div className="mt-3 flex flex-col gap-2 sm:flex-row">
                <select aria-label={`Organization for ${account.display_name}`} value={selectedOrg[account.user_id] ?? ""} onChange={(e) => setSelectedOrg({ ...selectedOrg, [account.user_id]: e.target.value })} className="min-w-0 flex-1 rounded-xl border border-stone-300 bg-white px-3 py-2">
                  <option value="">Choose verified organization</option>
                  {organizations.map((org) => <option key={org.id} value={org.id}>{org.display_name} · {org.municipality}, {org.district}</option>)}
                </select>
                <button disabled={busy !== null || !selectedOrg[account.user_id]} onClick={() => void review(account, "active")} className="rounded-xl bg-emerald-900 px-4 py-2 font-bold text-white disabled:opacity-50">{busy === account.user_id ? "Saving…" : "Approve and assign"}</button>
                <button disabled={busy !== null} onClick={() => void review(account, "rejected")} className="rounded-xl border border-stone-300 px-4 py-2 font-bold text-stone-700 disabled:opacity-50">Decline</button>
              </div>
            </article>)}
          </div>
          {notice && <p className="mt-4 text-sm text-rose-700" role="alert">{notice}</p>}
          <button type="button" onClick={() => void load()} disabled={loading || busy !== null} className="mt-4 font-semibold text-emerald-900 underline disabled:opacity-50">Refresh</button>
        </div>
        <p className="mt-4 text-xs leading-5 text-stone-500">Before approval, verify the organization relationship outside this screen. Approval grants access only to cases assigned to that organization. Every adviser report must still be explicitly approved before the farmer receives it.</p>
      </section>
    </main>
  );
}
