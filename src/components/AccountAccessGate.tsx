"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, EyeOff } from "lucide-react";
import type { User } from "@supabase/supabase-js";
import { getSupabaseBrowserClient } from "@/lib/client/supabase-browser";
import { OrganizationAdminReview } from "@/components/OrganizationAdminReview";
import { PartnerCasePortal } from "@/components/PartnerCasePortal";

type AccountType = "farmer" | "adviser" | "organization";
type SignupAccountType = Exclude<AccountType, "organization">;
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

const ACCOUNT_TYPES: Array<{ value: SignupAccountType; label: string }> = [
  { value: "farmer", label: "Farmer" },
  { value: "adviser", label: "JTA / agriculture adviser" },
];

export function AccountAccessGate({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  const [state, setState] = useState<GateState>({ status: "loading" });
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [passwordConfirmation, setPasswordConfirmation] = useState("");
  const [authMode, setAuthMode] = useState<"sign_in" | "sign_up">("sign_up");
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState("");
  const [organization, setOrganization] = useState("");
  const [accountType, setAccountType] = useState<SignupAccountType>("farmer");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [showCases, setShowCases] = useState(false);
  const [unreadCaseCount, setUnreadCaseCount] = useState(0);
  const suppressAuthEvents = useRef(false);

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
        if (!active || suppressAuthEvents.current) return;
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

  async function submitCredentials(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(normalized)) {
      setNotice("Enter a valid email address.");
      return;
    }
    if (authMode === "sign_up") {
      if (password.length < 8) {
        setNotice("Use a password with at least 8 characters.");
        return;
      }
      if (password !== passwordConfirmation) {
        setNotice("The passwords do not match.");
        return;
      }
    }

    setBusy(true);
    setNotice(null);
    try {
      const client = getSupabaseBrowserClient();
      if (authMode === "sign_up") {
        suppressAuthEvents.current = true;
        const { data, error } = await client.auth.signUp({
          email: normalized,
          password,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        });
        if (error) throw error;

        if (data.session) {
          await client.auth.signOut();
          setState({
            status: "error",
            message: "Email confirmation is disabled for this Supabase project. Enable Confirm email, then try again.",
          });
          return;
        }

        setState({ status: "check_email", email: normalized });
      } else {
        const { error } = await client.auth.signInWithPassword({
          email: normalized,
          password,
        });
        if (error) throw error;
      }
    } catch {
      setNotice(
        authMode === "sign_up"
          ? "We could not create the account. Check your details, or sign in if you already registered."
          : "We could not sign you in. Check your email and password, and confirm your email if you just registered."
      );
    } finally {
      suppressAuthEvents.current = false;
      setBusy(false);
    }
  }

  async function signInWithGoogle() {
    setBusy(true);
    setNotice(null);
    try {
      const { error } = await getSupabaseBrowserClient().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
    } catch {
      setNotice("We could not start Google sign-in. Try again or use email and password.");
      setBusy(false);
    }
  }

  function chooseAuthMode(mode: "sign_in" | "sign_up") {
    setAuthMode(mode);
    setPassword("");
    setPasswordConfirmation("");
    setShowPassword(false);
    setNotice(null);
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
    if (accountType === "adviser" && (organizationName.length < 2 || organizationName.length > 160)) {
      setNotice("Enter the agriculture office or organization you work with.");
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

  const accountHeading =
    state.status === "profile"
      ? "Create your account"
      : state.status === "pending"
        ? "Request under review"
        : state.status === "rejected"
          ? "Access request declined"
          : state.status === "check_email"
            ? "Check your email"
            : state.status === "loading"
              ? "Checking your account"
              : state.status === "error"
                ? "Sign-in unavailable"
                : state.status === "sign_in" && authMode === "sign_up"
                  ? "Create your account"
                  : "Welcome back";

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
    <main className="grid min-h-screen place-items-center bg-[#F6F4ED] px-4 py-8">
      <section className="w-full max-w-md rounded-2xl border border-[#E3DFD3] bg-[#FFFDF8] p-6 shadow-sm sm:p-8">
        <header className="mb-7 flex items-center gap-3.5">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-[0.9rem] bg-[#0F3D2E]" aria-hidden="true">
            <svg viewBox="0 0 48 48" className="size-8" fill="none">
              <circle cx="24" cy="24" r="16.5" stroke="white" strokeWidth="2.2" />
              <path d="M24 34V24" stroke="white" strokeWidth="2.4" strokeLinecap="round" />
              <path d="M24 27c-6.3 0-10.2-4.1-10.2-10.2 6.4 0 10.5 3.6 10.9 9.6" fill="white" />
              <path d="M24.2 24.7c.6-6.4 4.8-10.1 11-10.1 0 6.4-3.9 10.3-10.1 10.8" fill="#F2D28B" />
            </svg>
          </span>
          <p className="text-[1.3rem] leading-none tracking-[-0.045em] text-[#0F3D2E]" translate="no">
            <span className="font-bold">Kheti</span><span className="ml-1.5 font-medium text-[#175943]">Lens</span>
          </p>
        </header>

        <h1 role={state.status === "loading" ? "status" : undefined} className="text-balance text-2xl font-bold tracking-tight text-stone-900 sm:text-[1.75rem]">{accountHeading}</h1>
        {state.status === "sign_in" && <>
          <div className="mt-6 grid grid-cols-2 gap-1 rounded-xl border border-[#D8DED8] bg-[#F3F5F1] p-1" role="group" aria-label="Account access mode">
            <button type="button" aria-pressed={authMode === "sign_in"} onClick={() => chooseAuthMode("sign_in")} className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition-colors ${authMode === "sign_in" ? "bg-[#0F3D2E] text-white shadow-sm" : "text-stone-600 hover:bg-white hover:text-stone-900"}`}>
              Sign in
            </button>
            <button type="button" aria-pressed={authMode === "sign_up"} onClick={() => chooseAuthMode("sign_up")} className={`min-h-11 rounded-lg px-3 text-sm font-semibold transition-colors ${authMode === "sign_up" ? "bg-[#0F3D2E] text-white shadow-sm" : "text-stone-600 hover:bg-white hover:text-stone-900"}`}>
              Register
            </button>
          </div>
          <form onSubmit={submitCredentials} className="mt-5 space-y-3.5" aria-busy={busy}>
            <label className="block text-sm font-semibold text-stone-800" htmlFor="account-email">
              Email address
              <input id="account-email" name="email" type="email" autoComplete="email" inputMode="email" spellCheck={false} value={email} onChange={(event) => setEmail(event.target.value)} required className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-3 text-base font-normal text-stone-900 focus:border-emerald-800" />
            </label>
            <div>
              <label className="block text-sm font-semibold text-stone-800" htmlFor="account-password">Password</label>
              <div className="mt-1.5 flex min-h-12 w-full items-center rounded-lg border border-stone-300 bg-white px-1 focus-within:border-emerald-800 focus-within:ring-2 focus-within:ring-inset focus-within:ring-emerald-900">
                <input id="account-password" name="password" type={showPassword ? "text" : "password"} autoComplete={authMode === "sign_up" ? "new-password" : "current-password"} minLength={authMode === "sign_up" ? 8 : undefined} aria-describedby={authMode === "sign_up" ? "account-password-hint" : undefined} value={password} onChange={(event) => setPassword(event.target.value)} required className="min-w-0 flex-1 bg-transparent px-2.5 py-3 text-base font-normal text-stone-900 focus-visible:outline-none" />
                <button type="button" onClick={() => setShowPassword((visible) => !visible)} aria-label={showPassword ? "Hide password" : "Show password"} aria-pressed={showPassword} className="flex size-11 shrink-0 items-center justify-center rounded-md text-stone-600 hover:bg-stone-100 hover:text-stone-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-900">
                  {showPassword ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
                </button>
              </div>
              {authMode === "sign_up" && <p id="account-password-hint" className="mt-1 text-xs font-normal text-stone-600">At least 8 characters.</p>}
            </div>
            {authMode === "sign_up" && (
              <label className="block text-sm font-semibold text-stone-800" htmlFor="account-password-confirmation">
                Confirm password
                <input id="account-password-confirmation" name="password-confirmation" type={showPassword ? "text" : "password"} autoComplete="new-password" minLength={8} value={passwordConfirmation} onChange={(event) => setPasswordConfirmation(event.target.value)} required className="mt-1.5 min-h-12 w-full rounded-lg border border-stone-300 bg-white px-3.5 py-3 text-base font-normal text-stone-900 focus:border-emerald-800" />
              </label>
            )}
            <button type="submit" disabled={busy} className="min-h-12 w-full rounded-lg bg-[#0F3D2E] px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-[#175943] disabled:cursor-wait disabled:opacity-60">
              {busy ? (authMode === "sign_up" ? "Creating account…" : "Signing in…") : (authMode === "sign_up" ? "Create account" : "Sign in")}
            </button>
          </form>
          <div className="my-5 flex items-center gap-3 text-xs text-stone-500" aria-hidden="true">
            <span className="h-px flex-1 bg-stone-200" />
            <span>or</span>
            <span className="h-px flex-1 bg-stone-200" />
          </div>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={busy}
            className="flex min-h-12 w-full items-center justify-center gap-2.5 rounded-lg border border-stone-300 bg-white px-4 py-3 text-sm font-semibold text-stone-800 transition-colors hover:bg-stone-50 disabled:cursor-wait disabled:opacity-60"
          >
            <span aria-hidden="true" className="text-lg font-bold text-[#4285F4]">G</span>
            Continue with Google
          </button>
        </>}
        {state.status === "check_email" && (
          <div className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-950" role="status">
            <p className="font-bold">Confirm your email to finish registration.</p>
            <p className="mt-2 leading-5">We sent a link to <strong>{state.email}</strong>. Verify your address to finish setting up your account.</p>
            <button type="button" onClick={() => { chooseAuthMode("sign_up"); setState({ status: "sign_in" }); }} className="mt-4 font-bold underline">
              Use a different email address
            </button>
          </div>
        )}
        {state.status === "profile" && (
          <form onSubmit={createProfile} className="mt-6 space-y-4">
            <p className="text-sm text-stone-600">Verified email: {state.user.email}</p>
            <label className="block text-sm font-semibold text-stone-800" htmlFor="account-name">
              Your name
              <input id="account-name" autoComplete="name" maxLength={120} value={name} onChange={(event) => setName(event.target.value)} required className="mt-2 w-full rounded-xl border border-stone-300 px-4 py-3 font-normal" />
            </label>
            <label className="block text-sm font-semibold text-stone-800" htmlFor="account-type">
              I am a
              <select id="account-type" value={accountType} onChange={(event) => setAccountType(event.target.value as SignupAccountType)} className="mt-2 w-full rounded-xl border border-stone-300 bg-white px-4 py-3 font-normal">
                {ACCOUNT_TYPES.map((item) => <option value={item.value} key={item.value}>{item.label}</option>)}
              </select>
            </label>
            {accountType === "adviser" && (
              <label className="block text-sm font-semibold text-stone-800" htmlFor="account-organization">
                Agriculture office or organization
                <input id="account-organization" autoComplete="organization" maxLength={160} value={organization} onChange={(event) => setOrganization(event.target.value)} required className="mt-2 w-full rounded-xl border border-stone-300 bg-white px-4 py-3 font-normal" />
              </label>
            )}
            <p className="text-xs leading-5 text-stone-500">Farmer access opens after profile creation. JTA and agriculture adviser accounts require administrator approval. Email verification confirms account access, not legal identity.</p>
            <button disabled={busy} className="w-full rounded-xl bg-emerald-900 px-4 py-3 font-bold text-white disabled:opacity-60">
              {busy ? "Saving…" : "Create account"}
            </button>
          </form>
        )}
        {(state.status === "pending" || state.status === "rejected") && (
          <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            <p>{state.profile.display_name} · {state.profile.requested_organization}</p>
            <p className="mt-2">
              {state.status === "pending"
                ? "An administrator must verify this affiliation before adviser case access is enabled."
                : "Contact the platform administrator if this affiliation should be reviewed again."}
            </p>
            <button onClick={() => void signOut()} className="mt-4 font-bold underline">Sign out</button>
          </div>
        )}
        {state.status === "error" && (
          <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
            {state.message}
            <button onClick={() => window.location.reload()} className="mt-3 block font-bold underline">Try again</button>
          </div>
        )}
        {notice && <p className="mt-4 text-sm text-rose-700" role="alert">{notice}</p>}
      </section>
    </main>
  );
}
