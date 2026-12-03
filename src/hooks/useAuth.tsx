import {
  useEffect,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import type { Session, User } from "@supabase/supabase-js";
import { supabase } from "@/integrations/supabase/client";

export type AuthMode = "signIn" | "signUp";
export type SignUpRole = "donor" | "bill_requester";
export type UserRole = SignUpRole | "admin";

export interface AuthProfile {
  id: string;
  role: UserRole | null;
  email?: string | null;
  full_name?: string | null;
  [key: string]: unknown;
}

interface AuthSnapshot {
  session: Session | null;
  user: User | null;
  profile: AuthProfile | null;
  loading: boolean;
}

export interface Credentials {
  email: string;
  password: string;
}

export interface SignUpInput extends Credentials {
  role: SignUpRole;
}

/* ------------------------------------------------------------------ */
/* Module-level store: one source of truth shared by every component.  */
/* Works with or without <AuthProvider> so existing layouts keep        */
/* working regardless of how they were wired in earlier modules.        */
/* ------------------------------------------------------------------ */

let state: AuthSnapshot = {
  session: null,
  user: null,
  profile: null,
  loading: true,
};
const listeners = new Set<() => void>();
let initialized = false;

function setState(patch: Partial<AuthSnapshot>) {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const serverSnapshot: AuthSnapshot = {
  session: null,
  user: null,
  profile: null,
  loading: true,
};

/**
 * Role captured at sign-up. This is client-controlled data, so it may only
 * describe the *self-selected* account type — never admin. Admin rights live
 * exclusively in `public.profiles.role`, which is protected by RLS.
 */
function metadataRole(user: User | null): UserRole | null {
  const raw = user?.user_metadata?.role;
  return raw === "donor" || raw === "bill_requester" ? raw : null;
}

async function loadProfile(user: User | null): Promise<AuthProfile | null> {
  if (!user) return null;
  try {
    const { data, error } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();
    if (error) throw error;
    if (data) return data as unknown as AuthProfile;
  } catch (err) {
    console.warn("[auth] Could not load profile", err);
  }
  // The profile row could not be read. Fall back to the self-selected sign-up
  // role (never admin) so the UI stays usable; an account that never chose a
  // role stays null and therefore non-admin.
  return { id: user.id, role: metadataRole(user), email: user.email ?? null };
}

async function applySession(session: Session | null) {
  const user = session?.user ?? null;
  setState({ session, user });
  const profile = await loadProfile(user);
  // Ignore stale results if the user changed while loading.
  if ((state.user?.id ?? null) === (user?.id ?? null)) {
    setState({ profile, loading: false });
  }
}

function initAuth() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  supabase.auth
    .getSession()
    .then(({ data }) => applySession(data.session))
    .catch((err) => {
      console.error("[auth] getSession failed", err);
      setState({ loading: false });
    });

  supabase.auth.onAuthStateChange((_event, session) => {
    // Defer to avoid running Supabase queries inside the auth callback.
    setTimeout(() => {
      void applySession(session);
    }, 0);
  });
}

/* ------------------------------- actions ------------------------------ */

async function signIn({ email, password }: Credentials) {
  const { data, error } = await supabase.auth.signInWithPassword({
    email: email.trim(),
    password,
  });
  if (error) throw new Error("Invalid login credentials");
  await applySession(data.session);
  return data;
}

async function signUp({ email, password, role }: SignUpInput) {
  if (role !== "donor" && role !== "bill_requester") {
    throw new Error("Please choose a valid account role.");
  }
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: {
      data: { role },
      emailRedirectTo:
        typeof window !== "undefined" ? `${window.location.origin}/` : undefined,
    },
  });
  if (error) throw new Error(error.message);
  if (data.session) await applySession(data.session);
  return { needsConfirmation: !data.session, user: data.user };
}

async function signOut() {
  const { error } = await supabase.auth.signOut();
  if (error) console.warn("[auth] signOut error", error);
  setState({ session: null, user: null, profile: null, loading: false });
}

async function refreshProfile() {
  const profile = await loadProfile(state.user);
  setState({ profile });
}

/**
 * Re-reads the signed-in user's profile row so a freshly promoted admin (or a
 * revoked one) is reflected without a full page reload. Safe to call anytime.
 */
export async function refreshAuthProfile() {
  await refreshProfile();
}

/**
 * Resolves the effective role of a signed-in account from the RLS-protected
 * `public.profiles` row (falling back to the self-selected sign-up role, which
 * can never be admin). Route guards use this so the decision is made as part of
 * routing — before the guarded page renders — instead of relying on a React
 * render pass that may never redirect.
 */
export async function resolveUserRole(user: User | null): Promise<UserRole | null> {
  if (!user) return null;
  const profile = await loadProfile(user);
  return profile?.role ?? null;
}

/* -------------------------------- hooks -------------------------------- */

export function AuthProvider({ children }: { children: ReactNode }) {
  useEffect(() => {
    initAuth();
  }, []);
  return <>{children}</>;
}

export function useAuth() {
  useEffect(() => {
    initAuth();
  }, []);

  const snapshot = useSyncExternalStore(
    subscribe,
    () => state,
    () => serverSnapshot,
  );

  // Admin comes from the profile row only (RLS-protected). Sign-up metadata can
  // never promote an account: a null/unknown profile stays non-admin.
  const role: UserRole | null =
    snapshot.profile?.role ?? metadataRole(snapshot.user);
  const isAdmin = role === "admin";

  return {
    ...snapshot,
    role,
    isAuthenticated: Boolean(snapshot.user),
    isAdmin,
    isDonor: role === "donor",
    isBillRequester: role === "bill_requester",
    signIn,
    signUp,
    signOut,
    refreshProfile,
  };
}

export default useAuth;
