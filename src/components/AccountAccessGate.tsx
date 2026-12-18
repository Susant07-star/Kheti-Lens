"use client";

import { useCallback, useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";
import { OrganizationAdminReview } from "@/components/OrganizationAdminReview";
import { PartnerCasePortal } from "@/components/PartnerCasePortal";

type AccountType = "farmer" | "adviser" | "organization";
type AccountStatus = "active" | "pending_review" | "rejected";
type AccountProfile = {
  user_id: string;
  email: string;
  display_name: string;
  account_type: AccountType;
  access_status: AccountStatus;
  requested_organization: string | null;
};
type GateState =
  | { status: "loading" }
  | { status: "sign_in" }
  | { status: "check_email"; email: string }
  | { status: "profile"; user: User }
  | { status: "farmer"; user: User; profile: AccountProfile }
  | { status: "pending"; user: User; profile: AccountProfile }
  | { status: "rejected"; user: User; profile: AccountProfile }
  | { status: "adviser"; user: User; profile: AccountProfile }
  | { status: "admin"; user: User }
  | { status: "error"; message: string };

const ACCOUNT_TYPES: Array<{ value: AccountType; label: string }> = [
  { value: "farmer", label: "Farmer" },
  { value: "adviser", label: "JTA / agriculture adviser" },
  { value: "organization", label: "Organization" },
];

export function AccountAccessGate({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [state, setState] = useState<GateState>({ status: "loading" });
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [organization, setOrganization] = useState("");
  const [accountType, setAccountType] = useState<AccountType>("farmer");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCases, setShowCases] = useState(false);
  const [unreadCaseCount, setUnreadCaseCount] = useState(0);

  const loadUser = useCallback(async (user: User) => {
    if (!user.email || user.is_anonymous || !user.email_confirmed_at) {
      await getSupabaseBrowserClient().auth.signOut();
      setState({ status: "sign_in" });
      return;
    }

    const client = getSupabaseBrowserClient();
    const { data: admin, error: adminError } = await client
      .from("platform_admins")
      .select("user_id")
      .eq("user_id", user.id)
      .maybeSingle();
    if (adminError) {
      setState({ status: "error", message: "Account permissions are not configured yet. Apply the account SQL setup first." });
      return;
    }
    if (admin) {
      setState({ status: "admin", user });
      return;
    }

    const { data: profile, error } = await client
      .from("account_profiles")
      .select("user_id, email, display_name, account_type, access_status, requested_organization")
      .eq("user_id", user.id)
      .maybeSingle();
    if (error) {
      setState({ status: "error", message: "Could not load your account profile. Check the Supabase account setup." });
      return;
    }
    if (!profile) {
      setState({ status: "profile", user });
      return;
    }

    const checked = profile as AccountProfile;
    if (checked.access_status === "pending_review") setState({ status: "pending", user, profile: checked });
    else if (checked.access_status === "rejected") setState({ status: "rejected", user, profile: checked });
    else if (checked.account_type === "farmer") setState({ status: "farmer", user, profile: checked });
    else setState({ status: "adviser", user, profile: checked });
  }, []);

  useEffect(() => {
    let active = true;
    try {
      const client = getSupabaseBrowserClient();
      void client.auth.getSession().then(({ data, error }) => {
        if (!active) return;
        if (error) setState({ status: "error", message: "Could not check your sign-in. Try refreshing." });
        else if (data.session) void loadUser(data.session.user);
        else setState({ status: "sign_in" });
      });
      const { data } = client.auth.onAuthStateChange((_event, session) => {
        if (!active) return;
        if (session) void loadUser(session.user);
        else setState({ status: "sign_in" });
      });
      return () => {
        active = false;
        data.subscription.unsubscribe();
      };
    } catch {
      setState({ status: "error", message: "Supabase sign-in is not configured. Add the project URL and anon key to the app environment." });
    }
  }, [loadUser]);

  useEffect(() => {
    if (state.status !== "farmer") return;
    let active = true;
    void getSupabaseBrowserClient().from("case_notifications").select("id", { count: "exact", head: true }).is("read_at", null)
      .then(({ count }) => { if (active) setUnreadCaseCount(count ?? 0); });
    return () => { active = false; };
  }, [state.status, showCases]);

  async function sendEmailLink(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(normalized)) {
      setNotice("Enter a valid email address.");
      return;
    }
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await getSupabaseBrowserClient().auth.signInWithOtp({
        email: normalized,
        options: {
          shouldCreateUser: true,
          emailRedirectTo: `${window.location.origin}/auth/callback`,
        },
      });
      if (error) throw error;
      setState({ status: "check_email", email: normalized });
    } catch {
      setNotice("We could not send the link. Check the email and wait before requesting another.");
    } finally {
      setBusy(false);
    }
  }

  async function createProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.status !== "profile") return;
    const displayName = name.trim().replace(/\s+/g, " ");
    const organizationName = organization.trim().replace(/\s+/g, " ");
    if (displayName.length < 2 || displayName.length > 120) {
      setNotice("Enter a name between 2 and 120 characters.");
      return;
    }
    if (accountType !== "farmer" && (organizationName.length < 2 || organizationName.length > 160)) {
      setNotice("Enter the organization you work with.");
      return;
    }
    setBusy(true);
    setNotice(null);
    const profile: AccountProfile = {
      user_id: state.user.id,
      email: state.user.email ?? "",
      display_name: displayName,
      account_type: accountType,
      access_status: accountType === "farmer" ? "active" : "pending_review",
      requested_organization: accountType === "farmer" ? null : organizationName,
    };
    const { error } = await getSupabaseBrowserClient().from("account_profiles").insert(profile);
    if (error) {
      setNotice("We could not save the profile. Make sure the account SQL setup has been applied, then retry.");
      setBusy(false);
      return;
    }
    await loadUser(state.user);
    setBusy(false);
  }

  async function signOut() {
    await getSupabaseBrowserClient().auth.signOut();
    setName("");
    setOrganization("");
    setShowCases(false);
    setUnreadCaseCount(0);
    setNotice(null);
    setState({ status: "sign_in" });
  }

  if (state.status === "farmer") {
    if (showCases) return <PartnerCasePortal mode="farmer" onSignOut={() => void signOut()} onBack={() => setShowCases(false)} />;
    return (
      <>
        <div className="flex items-center justify-between gap-3 border-b border-emerald-950/10 bg-white px-4 py-2 text-sm">
          <p className="truncate text-stone-700">Farmer: <strong>{state.profile.display_name}</strong><span className="ml-2 text-stone-500">{state.user.email}</span></p>
          <div className="flex shrink-0 gap-1"><button type="button" onClick={() => setShowCases(true)} className="rounded-lg px-3 py-2 font-semibold text-emerald-900 hover:bg-emerald-50">My crop cases{unreadCaseCount > 0 ? ` · ${unreadCaseCount} new` : ""}</button><button type="button" onClick={() => void signOut()} className="rounded-lg px-3 py-2 font-semibold text-emerald-900 hover:bg-emerald-50">Sign out</button></div>
        </div>
        {children}
      </>
    );
  }
  if (state.status === "admin") return <OrganizationAdminReview onSignOut={() => void signOut()} />;
  if (state.status === "adviser") {
    return <PartnerCasePortal mode="adviser" onSignOut={() => void signOut()} />;
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#F6F4ED] px-4 py-10">
      <section className="w-full max-w-lg rounded-3xl border border-emerald-950/10 bg-white p-6 shadow-sm sm:p-9">
        <p className="text-sm font-bold uppercase tracking-[0.16em] text-emerald-800">Kheti Lens · Account access</p>
        <h1 className="mt-3 text-3xl font-extrabold tracking-tight text-stone-900">{state.status === "profile" ? "Create your account" : state.status === "pending" ? "Request under review" : state.status === "rejected" ? "Access request declined" : "Continue with email"}</h1>
        {state.status === "loading" && <p className="mt-5 text-stone-600" role="status">Checking your account…</p>}
        {state.status === "sign_in" && <>
          <p className="mt-3 leading-7 text-stone-600">We’ll email a one-time sign-in link. Use the same browser to open it so your sign-in can be completed.</p>
          <form onSubmit={sendEmailLink} className="mt-7 space-y-4">
            <label className="block text-sm font-semibold text-stone-800" htmlFor="account-email">Email address<input id="account-email" type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3 text-base font-normal" /></label>
            <button disabled={busy} className="w-full rounded-xl bg-emerald-900 px-4 py-3 font-bold text-white disabled:opacity-60">{busy ? "Sending link…" : "Email me a sign-in link"}</button>
          </form>
        </>}
        {state.status === "check_email" && <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950" role="status">Open the sign-in link sent to <strong>{state.email}</strong> in this browser.</div>}
        {state.status === "profile" && <form onSubmit={createProfile} className="mt-6 space-y-4">
          <p className="text-sm text-stone-600">Verified email: {state.user.email}</p>
          <label className="block text-sm font-semibold text-stone-800" htmlFor="account-name">Your name<input id="account-name" autoComplete="name" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} required className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3 font-normal" /></label>
          <label className="block text-sm font-semibold text-stone-800" htmlFor="account-type">I am a<select id="account-type" value={accountType} onChange={(event) => setAccountType(event.target.value as AccountType)} className="mt-2 w-full rounded-xl border border-stone-300 bg-white px-4 py-3 font-normal">{ACCOUNT_TYPES.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}</select></label>
          {accountType !== "farmer" && <label className="block text-sm font-semibold text-stone-800" htmlFor="account-organization">Organization name<input id="account-organization" autoComplete="organization" maxLength={160} value={organization} onChange={(event) => setOrganization(event.target.value)} required className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3 font-normal" /></label>}
          <p className="text-xs leading-5 text-stone-500">Farmer access opens after profile creation. Adviser and organization accounts require administrator approval. Email verification confirms account access, not legal identity.</p>
          <button disabled={busy} className="w-full rounded-xl bg-emerald-900 px-4 py-3 font-bold text-white disabled:opacity-60">{busy ? "Saving…" : "Create account"}</button>
        </form>}
        {(state.status === "pending" || state.status === "rejected") && <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950"><p>{state.profile.display_name} · {state.profile.requested_organization}</p><p className="mt-2">{state.status === "pending" ? "An administrator must verify this affiliation before adviser case access is enabled." : "Contact the platform administrator if this affiliation should be reviewed again."}</p><button onClick={() => void signOut()} className="mt-4 font-bold underline">Sign out</button></div>}
        {state.status === "error" && <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">{state.message}<button onClick={() => window.location.reload()} className="mt-3 block font-bold underline">Try again</button></div>}
        {notice && <p className="mt-4 text-sm text-rose-700" role="alert">{notice}</p>}
      </section>
    </main>
  );
}
