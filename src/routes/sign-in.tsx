import { createFileRoute, redirect } from "@tanstack/react-router";

// /auth is the single canonical sign-in / sign-up page.
// The originally requested URL travels along as `?redirect=` so a visitor sent
// here (for example an admin bounced from /admin) lands back on that page after
// a successful sign-in.
export const Route = createFileRoute("/sign-in")({
  beforeLoad: ({ location }) => {
    const requested = `${location.pathname ?? ""}${location.searchStr ?? ""}` || "/dashboard";
    const target = requested.startsWith("/sign-in") ? "/dashboard" : requested;
    throw redirect({ href: `/auth?redirect=${encodeURIComponent(target)}` });
  },
});
