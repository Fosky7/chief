// Paystack credentials: reports whether the Paystack secret key is configured
// on the server. The secret itself is read only from the environment and is
// never returned to any caller — the phone app only learns whether payments
// are available and which mode (live/test) the key belongs to.
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") {
    return json({ error: "Method not allowed" }, 405);
  }

  const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY") ?? "";
  const paystackPublic = Deno.env.get("PAYSTACK_PUBLIC_KEY") ?? "";

  const configured = paystackSecret.trim().length > 0;
  // Only a coarse hint about the key, never the key itself.
  const mode = !configured ? "none" : paystackSecret.startsWith("sk_live_") ? "live" : "test";

  return json({
    status: true,
    configured,
    code: configured ? "ready" : "not_configured",
    message: configured
      ? "Payments are available."
      : "Payments are not configured. Please try again later.",
    mode,
    publicKeyConfigured: paystackPublic.trim().length > 0,
  });
});
