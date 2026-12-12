import { useEffect, useState, type ReactNode } from "react";
import { Navigate, useRouterState } from "@tanstack/react-router";
import { useAuth, type UserRole } from "@/hooks/useAuth";

/**
 * How long the guard will hold its own "Checking your account…" state before
 * it decides with whatever it has. It is capped at the same 3s window the
 * shared auth store uses for its session/profile lookups, so the guard can
 * never outlive the store it is reading and a stalled backend can never keep a
 * visitor waiting indefinitely.
 *
 * This state lives strictly inside the guarded content area: the shared shell
 * (header, nav, footer) and any page's static <h1> are rendered by the root
 * layout and are never gated by this component.
 *
 * Scope: only the route that opts in (currently /admin) wraps its content in
 * this guard. / and /discover render their headings without ever mounting it,
 * so no public page heading can be hidden behind a pending auth state.
 */
const GUARD_RESOLUTION_TIMEOUT_MS = 3000;

interface ProtectedRouteProps {
  children: ReactNode;
  /** Optional role(s) allowed to view the content. */
  roles?: UserRole | UserRole[];
  /** Rendered when the user is signed in but lacks the required role. */
  fallback?: ReactNode;
}

export function ProtectedRoute({ children, roles, fallback }: ProtectedRouteProps) {
  const auth = useAuth();
  const { user, role, loading, roleResolved, profileResolved, refreshProfile } = auth;
  const authError = "authError" in auth ? auth.authError : null;
  // Stable key so a fresh inline `roles` array on each render does not restart
  // the deadline timer below.
  const rolesKey = roles ? (Array.isArray(roles) ? roles.join(",") : roles) : "";
  const [resolutionExpired, setResolutionExpired] = useState(false);
  // Both names mean "the profile row has resolved"; accept either so the guard
  // never decides access from a role that is still unknown.
  const roleKnown = Boolean(roleResolved || profileResolved);

  // Bounded wait: once the deadline passes, the guard stops waiting for a role
  // and decides with what it knows. An unresolved role is treated as non-admin.
  useEffect(() => {
    const stillWaiting = Boolean(loading || (user && rolesKey && !roleKnown));
    if (!stillWaiting) {
      setResolutionExpired(false);
      return;
    }
    const timer = setTimeout(() => setResolutionExpired(true), GUARD_RESOLUTION_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [loading, user, rolesKey, roleKnown]);
  // The page the visitor actually asked for, so a successful sign-in returns
  // them there instead of dropping them on the home page.
  const currentUrl = useRouterState({
    select: (s) => `${s.location.pathname ?? ""}${s.location.searchStr ?? ""}`,
  });

  // Wait until the account — and, when a role is required, that role — has been
  // resolved from the profile row. Deciding the guard from a role that is still
  // unknown would bounce a legitimate admin to /dashboard, so an unresolved role
  // keeps this state instead of rendering the guarded page.
  // `useAuth` bounds session and profile resolution; an unavailable profile
  // cannot grant admin access.
  if ((loading || (user && roles && !roleKnown)) && !resolutionExpired) {
    return (
      <div
        role="status"
        data-testid="protected-route-checking"
        className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-24 text-center text-muted-foreground"
      >
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        Checking your account…
      </div>
    );
  }

  if (authError) {
    return (
      <div role="alert" className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-24 text-center text-muted-foreground">
        <p>We could not verify your account. Please try again.</p>
        <button type="button" className="underline" onClick={() => {
          if (user) void refreshProfile();
          else window.location.reload();
        }}>
          Try again
        </button>
      </div>
    );
  }

  if (!user) {
    // Signed-out visitors go to the single sign-in page, carrying the page
    // they requested (e.g. /admin) so an admin lands back on it afterwards.
    const target = currentUrl && currentUrl.startsWith("/") ? currentUrl : "/dashboard";
    return <Navigate to="/auth" search={{ redirect: target }} />;
  }

  if (roles) {
    const allowed = Array.isArray(roles) ? roles : [roles];
    if (!role || !allowed.includes(role)) {
      // A signed-in account without the required role goes to its own
      // dashboard — never to the guarded page.
      if (fallback !== undefined) return <>{fallback}</>;
      return (
        <Navigate
          to="/dashboard"
          search={{ notice: "admins_only" }}
        />
      );
    }
  }

  return <>{children}</>;
}

export default ProtectedRoute;
