// Paystack verify: server-side verification of a transaction reference.
// Only a successful, amount-matching verification credits the bill. Crediting
// goes through the credit_donation RPC, which flips the donation row
// verified=false -> true exactly once and increments the bill atomically, so a
// refresh, replay or duplicate webhook can never double-credit.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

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

type Row = Record<string, unknown>;
type Admin = ReturnType<typeof createClient>;

const PAID = new Set(["success", "paid", "completed"]);

function firstString(row: Row, keys: string[]): string {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

type CreditOutcome = { credited: boolean; raisedAmount: number; goalAmount: number };

/**
 * Atomic, idempotent credit. Returns null when the database refused the write.
 */
async function creditDonation(
  admin: Admin,
  params: {
    reference: string;
    billId: string;
    amountMinor: number;
    currency: string;
    donorId: string | null;
  },
): Promise<CreditOutcome | null> {
  const { data, error } = await admin.rpc("credit_donation", { p_reference: params.reference,
    p_bill_id: params.billId,
    p_amount_minor: params.amountMinor,
    p_currency: params.currency,
    p_donor_id: params.donorId, headers: corsHeaders });
  if (error) return null;
  const row = (data ?? {}) as Row;
  return {
    credited: row.credited === true,
    raisedAmount: Number(row.raised_amount ?? 0) || 0,
    goalAmount: Number(row.goal_amount ?? 0) || 0,
  };
}

async function billSummary(
  admin: Admin,
  billId: string,
): Promise<{ raisedAmount: number; goalAmount: number }> {
  const { data } = await admin
    .from("bills")
    .select("raised_amount, goal_amount")
    .eq("id", billId)
    .maybeSingle();
  const row = (data ?? {}) as Row;
  return {
    raisedAmount: Number(row.raised_amount ?? 0) || 0,
    goalAmount: Number(row.goal_amount ?? 0) || 0,
  };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST" && req.method !== "GET") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const paystackSecret = Deno.env.get("PAYSTACK_SECRET_KEY");
  if (!supabaseUrl || !serviceKey) return json({ error: "Server not configured" }, 500);
  if (!paystackSecret) {
    return json({ error: "Payments are not configured", code: "not_configured" }, 503);
  }

  let reference = "";
  if (req.method === "GET") {
    reference = new URL(req.url).searchParams.get("reference") ?? "";
  } else {
    try {
      const body = (await req.json()) as Row;
      reference = firstString(body, ["reference", "trxref"]);
    } catch {
      reference = "";
    }
  }
  if (!reference) return json({ error: "Missing payment reference" }, 400);

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const { data: donationRow, error: donationError } = await admin
    .from("donations")
    .select("*")
    .eq("paystack_reference", reference)
    .maybeSingle();
  if (donationError) return json({ error: "Could not look up this donation" }, 500);
  if (!donationRow) return json({ error: "Donation not found" }, 404);

  const donation = donationRow as Row;
  const billId = String(donation.bill_id ?? "");
  const donationId = String(donation.id ?? "");
  const donorId = typeof donation.donor_id === "string" ? donation.donor_id : null;
  const expectedMinor = Number(donation.amount_minor ?? 0) || Math.round(Number(donation.amount ?? 0) * 100);
  const expectedCurrency = String(donation.currency ?? "NGN").toUpperCase();

  // Already verified (refresh, replay, or the webhook beat us here).
  if (donation.verified === true) {
    const outcome = await creditDonation(admin, {
      reference,
      billId,
      amountMinor: expectedMinor,
      currency: expectedCurrency,
      donorId,
    });
    const bill = outcome
      ? { raisedAmount: outcome.raisedAmount, goalAmount: outcome.goalAmount }
      : await billSummary(admin, billId);
    return json({
      status: "success",
      verified: true,
      alreadyVerified: true,
      reference,
      donationId,
      billId,
      amount: Number(donation.amount ?? 0),
      amountMinor: expectedMinor,
      currency: expectedCurrency,
      bill,
      message: "Payment successful",
    });
  }

  const psRes = await fetch(
    `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
    {
      headers: {
        Authorization: `Bearer ${paystackSecret}`,
        "Content-Type": "application/json",
      },
    },
  ).catch(() => null);

  if (!psRes || !psRes.ok) {
    // Could not reach Paystack: leave the donation pending, credit nothing.
    return json({ error: "Could not verify this payment with Paystack. Please try again." }, 502);
  }

  const psJson = (await psRes.json().catch(() => null)) as
    | { status?: boolean; message?: string; data?: Row }
    | null;

  if (!psJson?.status || !psJson.data) {
    return json({ error: psJson?.message ?? "Could not verify this payment." }, 502);
  }

  const psData = psJson.data as Row;
  const psState = String(psData.status ?? "").toLowerCase();
  const paidMinor = Math.round(Number(psData.amount ?? 0));
  const paidCurrency = String(psData.currency ?? expectedCurrency).toUpperCase();

  // Not successful: cancelled/abandoned or failed. Nothing is credited.
  if (!PAID.has(psState)) {
    const cancelled = psState === "abandoned" || psState === "cancelled" || psState === "reversed";
    await admin
      .from("donations")
      .update({
        status: "failed",
        payment_status: cancelled ? "cancelled" : "failed",
      })
      .eq("id", donationId)
      .eq("verified", false);

    return json({
      status: cancelled ? "cancelled" : "failed",
      verified: false,
      reference,
      donationId,
      billId,
      amount: Number(donation.amount ?? 0),
      amountMinor: expectedMinor,
      currency: expectedCurrency,
      message: cancelled ? "Payment cancelled" : "Payment failed",
    });
  }

  // Amount/currency tampering guard: the verified amount must cover the donation.
  if (!Number.isFinite(paidMinor) || paidMinor < expectedMinor || paidCurrency !== expectedCurrency) {
    await admin
      .from("donations")
      .update({ status: "failed", payment_status: "failed" })
      .eq("id", donationId)
      .eq("verified", false);

    return json({
      status: "failed",
      verified: false,
      reference,
      donationId,
      billId,
      amount: Number(donation.amount ?? 0),
      amountMinor: expectedMinor,
      currency: expectedCurrency,
      message: "Payment amount did not match this donation",
    });
  }

  const outcome = await creditDonation(admin, {
    reference,
    billId,
    amountMinor: paidMinor,
    currency: paidCurrency,
    donorId,
  });
  if (!outcome) return json({ error: "Could not record this payment" }, 500);

  return json({
    status: "success",
    verified: true,
    alreadyVerified: !outcome.credited,
    reference,
    donationId,
    billId,
    amount: Math.round(paidMinor / 100),
    amountMinor: paidMinor,
    currency: paidCurrency,
    bill: { raisedAmount: outcome.raisedAmount, goalAmount: outcome.goalAmount },
    message: "Payment successful",
  });
});
