import type { ReactNode } from "react";
import { Navigate, useRouterState } from "@tanstack/react-router";
import { useAuth, type UserRole } from "@/hooks/useAuth";

interface ProtectedRouteProps {
  children: ReactNode;
  /** Optional role(s) allowed to view the content. */
  roles?: UserRole | UserRole[];
  /** Rendered when the user is signed in but lacks the required role. */
  fallback?: ReactNode;
}

export function ProtectedRoute({ children, roles, fallback }: ProtectedRouteProps) {
  const { user, role, loading } = useAuth();
  // The page the visitor actually asked for, so a successful sign-in returns
  // them there instead of dropping them on the home page.
  const currentUrl = useRouterState({
    select: (s) => `${s.location.pathname ?? ""}${s.location.searchStr ?? ""}`,
  });

  if (loading) {
    return (
      <div
        role="status"
        className="mx-auto flex max-w-md flex-col items-center gap-3 px-4 py-24 text-center text-muted-foreground"
      >
        <span className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        Checking your account…
      </div>
    );
  }

  if (!user) {
    // Signed-out visitors go to the single sign-in page, carrying the page
    // they requested (e.g. /admin) so an admin lands back on it afterwards.
    const target = currentUrl && currentUrl.startsWith("/") ? currentUrl : "/dashboard";
    return <Navigate href={`/auth?redirect=${encodeURIComponent(target)}`} />;
  }

  if (roles) {
    const allowed = Array.isArray(roles) ? roles : [roles];
    if (!role || !allowed.includes(role)) {
      // A signed-in account without the required role goes to its own
      // dashboard — never to the guarded page.
      return fallback !== undefined ? <>{fallback}</> : <Navigate to="/dashboard" />;
    }
  }

  return <>{children}</>;
}

export default ProtectedRoute;
