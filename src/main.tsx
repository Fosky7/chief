import "./lib/krossBackendKey";
import "./styles.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { RouterProvider } from "@tanstack/react-router";
import { router } from "./router";
import "./lib/krossRuntimeBeacon";

// The document head (title, favicon, Chief meta tags) is static in index.html.
// The app mounts into #root only; no HeadContent is rendered.
// Mount immediately and synchronously: the shared shell (header, main, footer)
// is rendered by the root route on the very first pass, so the page's <h1> is
// painted without waiting for any session, profile or data read.
const container =
  document.getElementById("root") ??
  (() => {
    // Resilience: if the static #root host is missing, create it so the app
    // still paints its shell instead of showing a blank document.
    const el = document.createElement("div");
    el.id = "root";
    document.body.appendChild(el);
    return el;
  })();

createRoot(container).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
