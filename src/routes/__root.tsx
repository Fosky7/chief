import { Component, useLayoutEffect, type ReactNode } from "react";
import { RouteHead as KrossRouteHead } from "@/components/RouteHead";
import { Outlet, createRootRoute, redirect } from "@tanstack/react-router";
import { Layout } from "@/components/Layout";
import { AuthProvider } from "@/hooks/useAuth";
import { NotFoundView } from "@/routes/not-found";
import "../contrast-fix.css";

/**
 * Isolates the exclusive side-effect component (<RouteHead />) that writes
 * document head metadata. It renders nothing visible, so if it ever throws,
 * catching it here keeps every page painting instead of unmounting the
 * application into a blank screen. It is rendered as a SIBLING of the page
 * shell (never inside it) so a failure in one can never take out the other.
 */
class HeadBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn("[root] head metadata failed", error);
  }

  render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * Deterministic app-shell mount readiness marker.
 *
 * The SPA mounts into #root after the browser has painted the static document,
 * so anything that inspects the page too early can read an empty tree. This
 * marker is committed together with the root route (before any pending data or
 * auth resolution can delay a heading) and exposes ONE unambiguous signal in
 * two forms:
 *  - `[data-kross-app-shell="ready"]` — a screen-reader-only node, present as
 *    soon as the app shell has been committed to the DOM;
 *  - `html[data-kross-app-mounted="true"]` — the static "false" written in
 *    index.html flipped once the same commit has painted.
 * Both describe readiness only; they change no routing, heading text or design.
 */
function AppShellMountMarker() {
  useLayoutEffect(() => {
    if (typeof document === "undefined") return;
    // Readiness is monotonic: once the shell (and the routed content rendered
    // inside its <Outlet />) has been committed, the marker stays "true" for
    // the life of the page. StrictMode's mount → cleanup → mount cycle and any
    // later re-render must never flip it back to "false", otherwise a readiness
    // read taken during that window would report an app that has already
    // painted its heading as still booting.
    document.documentElement.setAttribute("data-kross-app-mounted", "true");
    // index.html ships the static fallback markup inside #root marked as
    // "booting". This effect runs in the SAME commit that renders the real
    // header, the <main> landmark and the current route's content, so flipping
    // the marker here is an honest statement that the routed shell has been
    // committed to the DOM — never earlier, never from a timer.
    document.getElementById("root")?.setAttribute("data-kross-app-shell", "ready");
  }, []);

  return (
    <div
      data-kross-app-shell="ready"
      data-testid="app-shell-ready"
      aria-hidden="true"
      className="sr-only"
    />
  );
}

/**
 * Shell boundary: catches a render failure coming from the shared chrome
 * (header / nav / footer) which sits outside the router's per-route catch
 * boundary. Without it one bad render in the chrome unmounts the whole tree and
 * every address paints a blank white screen. The fallback still supplies the
 * real "Main" navigation landmark and a visible heading, so the visitor always
 * gets the brand shell and a way home.
 */
class ShellBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn("[root] shell failed to render", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <div className="flex min-h-dvh flex-col bg-background text-foreground">
        <AppShellMountMarker />
        <header className="sticky top-0 z-[60] px-3 pt-3 md:px-4">
          <nav
            aria-label="Main"
            className="mx-auto flex h-16 max-w-6xl items-center rounded-full border border-border/70 bg-background/85 px-4 backdrop-blur-xl"
          >
            <a
              href="/"
              className="inline-flex items-center gap-2 rounded-full text-xl font-semibold tracking-tight text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30"
            >
              Chief
            </a>
          </nav>
        </header>

        <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center px-4 py-20 text-center">
          <h1 className="text-3xl font-semibold sm:text-4xl">Welcome to Chief</h1>
          <p className="mt-3 text-muted-foreground">
            We could not finish drawing this page. Everything else still works.
          </p>
          <a
            href="/"
            className="mt-8 inline-flex items-center justify-center rounded-full border border-primary/30 px-6 py-3 text-base font-semibold text-primary transition-colors hover:bg-primary/10"
          >
            Go home
          </a>
        </main>
      </div>
    );
  }
}

/**
 * Page boundary: a single page's render failure must never blank the whole
 * document. The shared chrome (header, navigation, footer) keeps painting and
 * the visitor gets a real heading plus a way home.
 */
class PageBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    console.warn("[root] page failed to render", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;

    return (
      <section className="mx-auto flex w-full max-w-md flex-col items-center px-4 py-20 text-center">
        <h1 className="text-3xl font-semibold sm:text-4xl">Something went wrong</h1>
        <p role="alert" className="mt-3 text-muted-foreground">
          This page could not be drawn. The rest of Chief still works.
        </p>
        <a
          href="/"
          className="mt-8 inline-flex items-center justify-center rounded-full border border-primary/30 px-6 py-3 text-base font-semibold text-primary transition-colors hover:bg-primary/10"
        >
          Back to home
        </a>
      </section>
    );
  }
}

// Root route: child routes are registered in src/routeTree.gen.ts.
// Styles are loaded by src/main.tsx (client SPA mounted into #root).
// NOTE: The real document head tags (title, favicon, meta) live statically in
// index.html. The head() below mirrors them so the two never disagree.
export const Route = createRootRoute({
  beforeLoad: ({ location }) => {
    const path = location.pathname.replace(/\/+$/, "");
    // /create-bill is a real page with its own URL (src/routes/create-bill.tsx)
    // and its own owner-scoped read, so it is no longer rewritten to /bills/new.
    // Legacy sign-in aliases always land on the canonical /auth page.
    if (path === "/signin" || path === "/sign-in") {
      throw redirect({ to: "/auth", replace: true });
    }
  },
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Chief — Pay a bill with a swipe" },
      {
        name: "description",
        content: "Swipe through verified bills and help real people pay rent, school fees and hospital bills.",
      },
      { name: "application-name", content: "Chief" },
      { property: "og:site_name", content: "Chief" },
      { property: "og:title", content: "Chief" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "theme-color", content: "#6d28d9" },
    ],
    // One canonical brand mark everywhere: the same /favicon.svg is the tab
    // icon and the touch icon, so no surface can drift to another logo.
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "apple-touch-icon", type: "image/svg+xml", href: "/favicon.svg" },
    ],
  }),
  component: RootComponent,
  notFoundComponent: NotFound,
  errorComponent: RootErrorComponent,
});

/**
 * App shell for every matched route. The page content is rendered inside
 * <Layout> so the layout itself can never be rendered twice.
 *
 * <Outlet /> is rendered unconditionally: an empty outlet must still paint the
 * chrome (header, navigation, footer) instead of an empty screen.
 *
 * <RouteHead /> is a sibling of the shell, wrapped in its own boundary, so a
 * head-metadata problem can never unmount the page content (and vice versa).
 */
function RootComponent() {
  return (
    <ShellBoundary>
      <AppShellMountMarker />
      <HeadBoundary>
        <KrossRouteHead
          fallbackTitle="Chief"
          notFoundTitle="Page not found — Chief"
          notFoundDescription="The Chief page you requested does not exist or has moved."
        />
      </HeadBoundary>
      {/* The shared shell (header, nav, main, footer) is rendered
          unconditionally and never waits on auth. Session/role resolution is
          started by AuthProvider *inside* the shell and bounded by a finite
          timeout in `useAuth`, so it can only ever affect page content — never
          the chrome or a page's static <h1>. */}
      <Layout>
        <PageBoundary>
          <AuthProvider>
            <Outlet />
          </AuthProvider>
        </PageBoundary>
      </Layout>
    </ShellBoundary>
  );
}

/**
 * Last-resort boundary for the whole app. Without it an unexpected render
 * error unmounts the entire tree and every address shows a blank white page;
 * with it the visitor still gets the brand header, a heading and a way home.
 * It deliberately renders no shared components so it can never fail itself.
 */
function RootErrorComponent({ error }: { error?: unknown }) {
  const message =
    error instanceof Error && error.message
      ? error.message
      : "Something unexpected happened while loading this page.";

  return (
    <div className="flex min-h-dvh flex-col bg-background text-foreground">
      <AppShellMountMarker />
      <header className="sticky top-0 z-[60] px-3 pt-3 md:px-4">
        <nav
          aria-label="Main"
          className="mx-auto flex h-16 max-w-6xl items-center rounded-full border border-border/70 bg-background/85 px-4 backdrop-blur-xl"
        >
          <a
            href="/"
            className="inline-flex items-center gap-2 rounded-full text-xl font-semibold tracking-tight text-foreground focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30"
          >
            Chief
          </a>
        </nav>
      </header>

      <main className="mx-auto flex w-full max-w-md flex-1 flex-col items-center px-4 py-20 text-center">
        <h1 className="text-3xl font-semibold sm:text-4xl">Something went wrong</h1>
        <p role="alert" className="mt-3 text-muted-foreground">
          {message}
        </p>
        <a
          href="/"
          className="mt-8 inline-flex items-center justify-center rounded-full border border-primary/30 px-6 py-3 text-base font-semibold text-primary transition-colors hover:bg-primary/10"
        >
          Back to home
        </a>
      </main>
    </div>
  );
}

/**
 * Fallback for any URL that does not match a registered route. Uses the shared
 * branded view and keeps the long-standing "Go home" action label.
 * The root-level fallback renders outside RootComponent, so it supplies
 * <Layout> itself.
 */
function NotFound() {
  return (
    <Layout>
      <NotFoundView homeLabel="Go home" />
    </Layout>
  );
}
