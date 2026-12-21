// Paystack initialize: creates a pending donation row and returns a Paystack checkout URL.
// The donor must be signed in (Authorization: Bearer <access token>).
// The Paystack secret key never leaves this function.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

type Row = Record<string, unknown>;

const SUPPORTED_CURRENCIES = ["NGN", "GHS", "ZAR", "USD", "KES"];
const DEFAULT_CURRENCY = "NGN";
/** Minimum donation in minor units (₦100 -> 10000 kobo). */
const MIN_MINOR = 10000;

function pickNumber(row: Row, keys: string[]): number {
  for (const k of keys) {
    const v = row[k];
    if (v !== undefined && v !== null && Number.isFinite(Number(v))) return Number(v);
  }
  return 0;
}

function firstString(row: Row, keys: string[]): string {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Server not configured" }, 500);

  // Authentication: only signed-in donors can start a donation.
  const authHeader = req.headers.get("Authorization") ?? "";
  const token = authHeader.replace(/^Bearer\s+/i, "").trim();
  if (!token) return json({ error: "Sign in to donate" }, 401);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const { data: userData, error: userError } = await admin.auth.getUser(token);
  const user = userData?.user;
  if (userError || !user || !user.email) return json({ error: "Sign in to donate" }, 401);

  // Configuration guard: a missing key is reported clearly, never silently.
  if (!paystackSecret) {
    return json({ error: "Payments are not configured", code: "not_configured" }, 503);
  }

  let body: Row;
  try {
    body = (await req.json()) as Row;
  } catch {
    return json({ error: "Invalid request body" }, 400);
  }

  const billId = firstString(body, ["bill_id", "billId"]);
  if (!billId) return json({ error: "Missing bill" }, 400);

  const requestedCurrency = firstString(body, ["currency"]).toUpperCase();
  const currency = SUPPORTED_CURRENCIES.includes(requestedCurrency) ? requestedCurrency : DEFAULT_CURRENCY;

  // Minor units (kobo/cents) are the source of truth. The client sends them
  // via the shared currency helper; a whole-unit amount is accepted as a fallback.
  const rawMinor = body.amountMinor ?? body.amount_minor;
  const rawMajor = body.amount;
  let amountMinor = Number.NaN;
  if (rawMinor !== undefined && rawMinor !== null && rawMinor !== "") {
    amountMinor = Math.round(Number(rawMinor));
  } else if (rawMajor !== undefined && rawMajor !== null && rawMajor !== "") {
    amountMinor = Math.round(Number(rawMajor) * 100);
  }
  if (!Number.isFinite(amountMinor) || amountMinor < MIN_MINOR) {
    return json({ error: "Enter an amount of at least ₦100" }, 400);
  }
  if (amountMinor % 100 !== 0) return json({ error: "Enter a whole naira amount" }, 400);
  const amountMajor = amountMinor / 100;

  const { data: bill, error: billError } = await admin.from("bills").select("*").eq("id", billId).maybeSingle();
  if (billError || !bill) return json({ error: "Bill not found" }, 404);

  const billRow = bill as Row;
  const status = String(billRow.status ?? "pending").toLowerCase();
  if (status !== "approved") return json({ error: "This bill isn't accepting donations" }, 409);

  const goal = pickNumber(billRow, ["goal_amount", "amount_required", "amount_needed", "target_amount"]);
  const raised = pickNumber(billRow, ["raised_amount", "amount_raised", "raised"]);
  const remaining = goal > 0 ? Math.max(goal - raised, 0) : 0;
  if (goal > 0 && remaining <= 0) return json({ error: "This bill is fully funded" }, 409);
  if (goal > 0 && amountMajor > remaining) {
    return json({ error: `You can give up to ₦${remaining.toLocaleString("en-NG")}` }, 400);
  }

  const reference = `chief_${crypto.randomUUID().replace(/-/g, "")}`;

  // Pending donation row — nothing is credited until Paystack verifies payment.
  const { data: donation, error: insertError } = await admin
    .from("donations")
    .insert({
      bill_id: billId,
      donor_id: user.id,
      amount: amountMajor,
      amount_minor: amountMinor,
      currency,
      paystack_reference: reference,
      status: "pending",
      payment_status: "pending",
      verified: false,
    })
    .select("id")
    .single();
  if (insertError || !donation) {
    return json({ error: "Could not start your donation" }, 500);
  }

  const callbackUrl = firstString(body, ["callback_url", "callbackUrl"]);
  const safeCallback = /^https?:\/\//.test(callbackUrl) ? callbackUrl : undefined;

  const psRes = await fetch("https://api.paystack.co/transaction/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${paystackSecret}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      email: user.email,
      amount: amountMinor,
      currency,
      reference,
      callback_url: safeCallback,
      metadata: {
        bill_id: billId,
        donation_id: donation.id,
        donor_id: user.id,
        currency,
      },
    }),
  }).catch(() => null);

  const psJson = psRes ? await psRes.json().catch(() => null) : null;
  if (!psRes || !psRes.ok || !psJson?.status || !psJson?.data?.authorization_url) {
    await admin
      .from("donations")
      .update({ status: "failed", payment_status: "failed" })
      .eq("id", donation.id)
      .eq("verified", false);
    const message = psJson?.message ?? "Paystack is unavailable. Please try again.";
    // An invalid/unauthorized key is a configuration problem, not a donor problem.
    if (psRes && (psRes.status === 401 || psRes.status === 403)) {
      return json({ error: "Payments are not configured", code: "not_configured" }, 503);
    }
    return json({ error: message }, 502);
  }

  return json({
    status: true,
    reference,
    donationId: donation.id,
    authorizationUrl: psJson.data.authorization_url,
    accessCode: psJson.data.access_code ?? null,
    amountMinor,
    currency,
    data: {
      authorization_url: psJson.data.authorization_url,
      access_code: psJson.data.access_code ?? null,
      reference,
    },
  });
});
