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
  /**
   * True once the first session read (or first auth event) has settled.
   * Page content may wait on it; the shared shell never does.
   */
  sessionResolved: boolean;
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
  sessionResolved: false,
};
const listeners = new Set<() => void>();
let initialized = false;
let sessionRevision = 0;

const AUTH_TIMEOUT_MS = 3000;

function withAuthTimeout<T>(promise: PromiseLike<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Authentication lookup timed out")), AUTH_TIMEOUT_MS);
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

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
  sessionResolved: false,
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

/**
 * One bounded read of the signed-in account's profile row. Throws on transport
 * or query errors so the caller can retry, and returns `null` only when the row
 * genuinely does not exist.
 */
async function readProfileRow(user: User): Promise<AuthProfile | null> {
  const { data, error } = await withAuthTimeout(
    supabase.from("profiles").select("*").eq("id", user.id).maybeSingle(),
  );
  if (error) throw error;
  return data ? (data as unknown as AuthProfile) : null;
}

async function loadProfile(user: User | null): Promise<AuthProfile | null> {
  if (!user) return null;
  // A single retry keeps a briefly slow/unreachable profile read from demoting
  // a legitimate admin to a non-admin role and bouncing them off /admin.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const data = await readProfileRow(user);
      if (data) return data;
      break; // No row for this account: retrying cannot change that.
    } catch (err) {
      if (attempt === 1) console.warn("[auth] Could not load profile", err);
    }
  }
  // The profile row could not be read. Fall back to the self-selected sign-up
  // role (never admin) so the UI stays usable; an account that never chose a
  // role stays null and therefore non-admin.
  return { id: user.id, role: metadataRole(user), email: user.email ?? null };
}

async function applySession(session: Session | null) {
  const revision = ++sessionRevision;
  const user = session?.user ?? null;
  setState({ session, user, profile: null, loading: Boolean(user) });
  const profile = await loadProfile(user);
  // A later auth event, even for the same user, supersedes this lookup.
  if (revision === sessionRevision) {
    setState({ profile, loading: false, sessionResolved: true });
  }
}

function initAuth() {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  let authEventReceived = false;
  supabase.auth.onAuthStateChange((_event, session) => {
    authEventReceived = true;
    // Defer to avoid running Supabase queries inside the auth callback.
    setTimeout(() => {
      void applySession(session);
    }, 0);
  });

  withAuthTimeout(supabase.auth.getSession())
    .then(({ data }) => {
      if (!authEventReceived) void applySession(data.session);
    })
    .catch((err) => {
      console.error("[auth] getSession failed", err);
      if (!authEventReceived) setState({ loading: false, sessionResolved: true });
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
  sessionRevision += 1;
  setState({ session: null, user: null, profile: null, loading: false, sessionResolved: true });
}

async function refreshProfile() {
  const user = state.user;
  const revision = sessionRevision;
  const profile = await loadProfile(user);
  if (revision === sessionRevision) setState({ profile });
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
    roleResolved: !snapshot.loading,
    profileResolved: !snapshot.loading,
    /**
     * Readiness of the shared shell (header, nav, footer, page frame).
     *
     * The shell must paint on the very first render — including the page's
     * main <h1> — so these never wait for getSession(), a profile read or an
     * auth event. Auth and role decisions belong to page content and remain
     * available below via `loading`, `roleResolved`, `profileResolved`,
     * `isAdmin` and `sessionResolved`.
     */
    shellReady: true as const,
    shellLoading: false as const,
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
