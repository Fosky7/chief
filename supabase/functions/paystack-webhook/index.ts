// Paystack webhook: verifies the HMAC-SHA512 signature and credits the bill.
// Backup path so a payment still counts if the donor closes the browser.
// Idempotent: crediting goes through the credit_donation RPC, which flips the
// donation row verified=false -> true exactly once.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "x-paystack-signature, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

type Row = Record<string, unknown>;
type Admin = ReturnType<typeof createClient>;

async function hmacSha512Hex(secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-512" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** Constant-time string comparison to avoid timing leaks. */
function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function creditDonation(
  admin: Admin,
  params: {
    reference: string;
    billId: string;
    amountMinor: number;
    currency: string;
    donorId: string | null;
  },
): Promise<{ credited: boolean } | null> {
  const { data, error } = await admin.rpc("credit_donation", { p_reference: params.reference,
    p_bill_id: params.billId,
    p_amount_minor: params.amountMinor,
    p_currency: params.currency,
    p_donor_id: params.donorId, headers: corsHeaders });
  if (error) return null;
  const row = (data ?? {}) as Row;
  return { credited: row.credited === true };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const secret = Deno.env.get("PAYSTACK_SECRET_KEY");
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

  const raw = await req.text();
  const signature = (req.headers.get("x-paystack-signature") ?? "").toLowerCase();
  if (!secret || !supabaseUrl || !serviceKey) return json({ error: "Server not configured" }, 500);
  if (!signature) return json({ error: "Invalid signature" }, 401);

  const expected = await hmacSha512Hex(secret, raw);
  if (!safeEqual(expected, signature)) return json({ error: "Invalid signature" }, 401);

  let event: { event?: string; data?: Row };
  try {
    event = JSON.parse(raw) as { event?: string; data?: Row };
  } catch {
    return json({ error: "Invalid payload" }, 400);
  }

  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  const eventName = String(event.event ?? "");
  const data = (event.data ?? {}) as Row;
  const reference = String(data.reference ?? "");

  // Acknowledge everything we do not act on so Paystack stops retrying.
  if (!reference) return json({ received: true });

  const { data: donationRow } = await admin
    .from("donations")
    .select("*")
    .eq("paystack_reference", reference)
    .maybeSingle();
  if (!donationRow) return json({ received: true, note: "unknown reference" });

  const donation = donationRow as Row;
  const donationId = String(donation.id ?? "");
  const billId = String(donation.bill_id ?? "");
  const donorId = typeof donation.donor_id === "string" ? donation.donor_id : null;
  const expectedMinor = Number(donation.amount_minor ?? 0) || Math.round(Number(donation.amount ?? 0) * 100);
  const expectedCurrency = String(donation.currency ?? "NGN").toUpperCase();

  if (eventName === "charge.failed") {
    await admin
      .from("donations")
      .update({ status: "failed", payment_status: "failed" })
      .eq("id", donationId)
      .eq("verified", false);
    return json({ received: true, note: "charge failed recorded" });
  }

  if (eventName !== "charge.success") return json({ received: true });

  // Already verified (webhook retry, or the return-URL verify won the race).
  if (donation.verified === true) return json({ received: true, note: "already verified" });

  const paidMinor = Math.round(Number(data.amount ?? 0));
  const paidCurrency = String(data.currency ?? expectedCurrency).toUpperCase();

  if (!Number.isFinite(paidMinor) || paidMinor < expectedMinor || paidCurrency !== expectedCurrency) {
    await admin
      .from("donations")
      .update({ status: "failed", payment_status: "failed" })
      .eq("id", donationId)
      .eq("verified", false);
    return json({ received: true, note: "amount mismatch" });
  }

  const outcome = await creditDonation(admin, {
    reference,
    billId,
    amountMinor: paidMinor,
    currency: paidCurrency,
    donorId,
  });

  if (!outcome) return json({ received: true, credited: false, note: "credit failed" });
  return json({ received: true, credited: outcome.credited });
});
