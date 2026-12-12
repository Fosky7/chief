import { createFileRoute, redirect } from "@tanstack/react-router";

// /home is a friendly alias for the welcome page.
//
// The alias stays a pure redirect: it renders no shell of its own, so the home
// heading keeps coming from src/routes/index.tsx, where it is static
// first-paint content with no auth, session or data gate in front of it.
export const Route = createFileRoute("/home")({
  beforeLoad: () => {
    throw redirect({ to: "/", replace: true });
  },
});
