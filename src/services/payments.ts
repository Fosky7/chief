/**
 * Payments service — starts a Paystack checkout for a bill donation and
 * verifies the resulting donation against the backend.
 *
 * Flow:
 *  1. `startCheckout` calls the `paystack-initialize` edge function, which
 *     creates a pending donation row (with a Paystack reference) server-side
 *     and returns Paystack's hosted `authorization_url`.
 *  2. The browser is sent to that checkout URL (same tab, or a popup).
 *  3. Paystack calls the `paystack-webhook` edge function, which marks the
 *     donation as paid and increments the bill's raised amount.
 *  4. `verifyDonation` / `subscribeToDonation` read the donation's status so
 *     the UI can show "Thank you for giving".
 *
 * No secrets live here — the Paystack secret key is only used inside the
 * edge functions.
 */
import { supabase } from "@/integrations/supabase/client";
import { nairaToKobo } from "@/lib/currency";

/** Smallest donation accepted, in naira. */
export const MIN_DONATION_NAIRA = 100;

/** Shown whenever the server reports a missing/invalid Paystack key. */
export const PAYMENTS_NOT_CONFIGURED_MESSAGE =
  "Payments are not configured. Please try again later.";

/** Default charge currency when a bill does not specify one. */
export const DEFAULT_PAYMENT_CURRENCY = "NGN";

export type DonationStatus = "pending" | "success" | "failed" | "abandoned";

export type CheckoutSession = {
  /** Paystack hosted checkout URL. */
  authorizationUrl: string;
  /** Paystack transaction reference (also stored on the donation row). */
  reference: string;
  accessCode: string | null;
};

export type StartCheckoutInput = {
  billId: string;
  /** Amount in whole naira. Converted to minor units by the edge function. */
  amount: number;
  /** ISO currency code for the charge. Defaults to NGN. */
  currency?: string;
  /** Where Paystack should send the donor afterwards. Defaults to the current page. */
  callbackUrl?: string;
};

export type DonationRecord = {
  id: string;
  billId: string;
  amount: number;
  status: DonationStatus;
  reference: string;
};

export type PaymentErrorCode =
  | "invalid_amount"
  | "not_signed_in"
  | "not_configured"
  | "initialize_failed"
  | "verify_failed";

export class PaymentError extends Error {
  constructor(
    message: string,
    public readonly code: PaymentErrorCode,
  ) {
    super(message);
    this.name = "PaymentError";
  }
}

type FunctionFailure = { message: string; code: string | null; status: number | null };

/**
 * Reads the JSON body of a failed edge-function call so a configuration
 * problem (missing/invalid Paystack key) can be told apart from a normal
 * payment failure.
 */
async function readFunctionFailure(error: unknown, fallback: string): Promise<FunctionFailure> {
  const err = error as { message?: string; context?: Response } | null;
  let message = err?.message?.trim() || fallback;
  let code: string | null = null;
  let status: number | null = null;
  const response = err?.context;
  if (response && typeof response.status === "number") {
    status = response.status;
    try {
      const body = (await response.clone().json()) as Record<string, unknown> | null;
      if (body) {
        if (typeof body.error === "string" && body.error.trim()) message = body.error.trim();
        if (typeof body.code === "string") code = body.code;
      }
    } catch {
      /* body was not JSON — keep the transport message */
    }
  }
  return { message, code, status };
}

function isNotConfigured(failure: FunctionFailure): boolean {
  return (
    failure.code === "not_configured" ||
    failure.status === 503 ||
    /not\s+configured/i.test(failure.message)
  );
}

type Row = Record<string, unknown>;

// The generated DB types may not yet include the payment-reference columns
// added by the donations migration, so we query through a loosely typed view.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as { from: (table: string) => any };

function normaliseStatus(value: unknown): DonationStatus {
  const s = String(value ?? "pending").toLowerCase();
  if (s === "success" || s === "paid" || s === "completed") return "success";
  if (s === "failed") return "failed";
  if (s === "abandoned" || s === "cancelled") return "abandoned";
  return "pending";
}

function toDonation(row: Row): DonationRecord {
  return {
    id: String(row.id),
    billId: String(row.bill_id ?? ""),
    amount: Number(row.amount ?? 0) || 0,
    status: normaliseStatus(row.status),
    reference: String(row.paystack_reference ?? row.reference ?? ""),
  };
}

/** Returns a user-facing error string, or null when the amount is acceptable. */
export function validateDonationAmount(amount: number, remaining?: number): string | null {
  if (!Number.isFinite(amount) || !Number.isInteger(amount)) return "Enter a whole naira amount.";
  if (amount < MIN_DONATION_NAIRA) return `The minimum donation is ₦${MIN_DONATION_NAIRA}.`;
  if (remaining !== undefined && remaining > 0 && amount > remaining) {
    return "That's more than this bill still needs.";
  }
  return null;
}

/**
 * Creates a Paystack transaction for the bill via the edge function.
 * Requires a signed-in donor.
 */
export async function initializeCheckout(input: StartCheckoutInput): Promise<CheckoutSession> {
  const invalid = validateDonationAmount(input.amount);
  if (invalid) throw new PaymentError(invalid, "invalid_amount");

  const { data: sessionData } = await supabase.auth.getSession();
  if (!sessionData.session) {
    throw new PaymentError("Sign in to donate.", "not_signed_in");
  }

  const callbackUrl =
    input.callbackUrl ?? (typeof window !== "undefined" ? window.location.href.split("?")[0] : undefined);
  // Minor units (kobo/cents) are what Paystack charges; the shared helper
  // rounds a whole-naira amount the same way the UI formats it.
  const amountMinor = nairaToKobo(input.amount);
  const currency = (input.currency ?? DEFAULT_PAYMENT_CURRENCY).toUpperCase();

  const { data, error } = await supabase.functions.invoke("paystack-initialize", {
    body: {
      bill_id: input.billId,
      amount: input.amount,
      amount_minor: amountMinor,
      currency,
      callback_url: callbackUrl,
    },
  });

  if (error) {
    const failure = await readFunctionFailure(error, "Could not start checkout.");
    if (isNotConfigured(failure)) {
      throw new PaymentError(PAYMENTS_NOT_CONFIGURED_MESSAGE, "not_configured");
    }
    throw new PaymentError(failure.message, "initialize_failed");
  }

  const payload = (data ?? {}) as Row;
  const inner = (payload.data && typeof payload.data === "object" ? payload.data : payload) as Row;
  const authorizationUrl = String(inner.authorization_url ?? inner.authorizationUrl ?? "");
  const reference = String(inner.reference ?? "");

  if (!authorizationUrl || !reference) {
    const msg = typeof payload.error === "string" ? payload.error : "Could not start checkout.";
    throw new PaymentError(msg, "initialize_failed");
  }

  return {
    authorizationUrl,
    reference,
    accessCode: inner.access_code ? String(inner.access_code) : null,
  };
}

/**
 * Initializes the transaction and opens Paystack checkout.
 * `mode: "redirect"` (default) navigates the current tab; `"popup"` opens a new window
 * and falls back to redirect if the popup is blocked.
 */
export async function startCheckout(
  input: StartCheckoutInput,
  options: { mode?: "redirect" | "popup" } = {},
): Promise<CheckoutSession> {
  const session = await initializeCheckout(input);
  if (typeof window !== "undefined") {
    try {
      sessionStorage.setItem("chief:last-payment-ref", session.reference);
    } catch {
      /* storage unavailable — non-critical */
    }
    if (options.mode === "popup") {
      const win = window.open(session.authorizationUrl, "_blank", "noopener");
      if (!win) window.location.assign(session.authorizationUrl);
    } else {
      window.location.assign(session.authorizationUrl);
    }
  }
  return session;
}

/** Reads the Paystack reference appended to the callback URL, if any. */
export function readCheckoutReturn(search?: string): string | null {
  const query = search ?? (typeof window !== "undefined" ? window.location.search : "");
  const params = new URLSearchParams(query);
  return params.get("reference") ?? params.get("trxref");
}

/** Removes Paystack return params from the address bar without reloading. */
export function clearCheckoutReturn(): void {
  if (typeof window === "undefined") return;
  const url = new URL(window.location.href);
  url.searchParams.delete("reference");
  url.searchParams.delete("trxref");
  window.history.replaceState(window.history.state, "", url.toString());
}

/** Fetches the donation row for a Paystack reference (owner-scoped by RLS). */
export async function getDonationByReference(reference: string): Promise<DonationRecord | null> {
  const { data, error } = await db
    .from("donations")
    .select("*")
    .eq("paystack_reference", reference)
    .maybeSingle();
  if (error) throw new PaymentError(error.message || "Could not verify donation.", "verify_failed");
  return data ? toDonation(data as Row) : null;
}

/**
 * Polls the backend until the donation leaves "pending" (the webhook marks it)
 * or attempts run out. Never marks a donation as paid client-side.
 */
export async function verifyDonation(
  reference: string,
  { attempts = 6, intervalMs = 2000 }: { attempts?: number; intervalMs?: number } = {},
): Promise<DonationRecord | null> {
  let last: DonationRecord | null = null;
  for (let i = 0; i < attempts; i++) {
    last = await getDonationByReference(reference);
    if (last && last.status !== "pending") return last;
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, intervalMs));
  }
  return last;
}

export type PaymentOutcomeStatus = "success" | "cancelled" | "failed" | "pending";

export type VerifyPaymentResult = {
  status: PaymentOutcomeStatus;
  /** True only when the backend confirmed the charge with Paystack. */
  verified: boolean;
  /** True when this call did not credit again (already verified earlier). */
  alreadyVerified: boolean;
  reference: string;
  donationId: string | null;
  amountMinor: number | null;
  currency: string | null;
  /** Ready-to-show message: "Payment successful" / "Payment cancelled" / etc. */
  message: string;
  bill: { raisedAmount: number; goalAmount: number } | null;
};

function normaliseOutcome(value: unknown, verified: boolean): PaymentOutcomeStatus {
  const s = String(value ?? "").toLowerCase();
  if (verified || s === "success" || s === "paid" || s === "completed") return "success";
  if (s === "cancelled" || s === "canceled" || s === "abandoned") return "cancelled";
  if (s === "failed" || s === "reversed") return "failed";
  return "pending";
}

/**
 * Asks the `paystack-verify` edge function to confirm a reference with
 * Paystack. The secret key stays server-side; the browser only learns the
 * outcome. Throws a PaymentError when verification could not run at all.
 */
export async function verifyPaystackPayment(reference: string): Promise<VerifyPaymentResult> {
  const ref = reference.trim();
  if (!ref) throw new PaymentError("Missing payment reference.", "verify_failed");

  const { data, error } = await supabase.functions.invoke("paystack-verify", {
    body: { reference: ref },
  });

  if (error) {
    const failure = await readFunctionFailure(error, "Could not verify this payment.");
    if (isNotConfigured(failure)) {
      throw new PaymentError(PAYMENTS_NOT_CONFIGURED_MESSAGE, "not_configured");
    }
    throw new PaymentError(failure.message, "verify_failed");
  }

  const payload = (data ?? {}) as Row;
  const verified = payload.verified === true;
  const status = normaliseOutcome(payload.status, verified);
  const billRow = (payload.bill && typeof payload.bill === "object" ? payload.bill : null) as Row | null;

  return {
    status,
    verified,
    alreadyVerified: payload.alreadyVerified === true,
    reference: String(payload.reference ?? ref),
    donationId: payload.donationId ? String(payload.donationId) : null,
    amountMinor:
      payload.amountMinor !== undefined && payload.amountMinor !== null && Number.isFinite(Number(payload.amountMinor))
        ? Number(payload.amountMinor)
        : null,
    currency: typeof payload.currency === "string" ? payload.currency.toUpperCase() : null,
    message:
      typeof payload.message === "string" && payload.message.trim()
        ? payload.message.trim()
        : status === "success"
          ? "Payment successful"
          : status === "cancelled"
            ? "Payment cancelled"
            : status === "failed"
              ? "Payment failed"
              : "Payment pending",
    bill: billRow
      ? {
          raisedAmount: Number(billRow.raisedAmount ?? 0) || 0,
          goalAmount: Number(billRow.goalAmount ?? 0) || 0,
        }
      : null,
  };
}

/** Subscribes to realtime updates for one donation. Returns an unsubscribe function. */
export function subscribeToDonation(
  reference: string,
  onChange: (donation: DonationRecord) => void,
): () => void {
  const channel = supabase
    .channel(`donation-${reference}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "donations", filter: `paystack_reference=eq.${reference}` },
      (payload) => {
        const row = (payload.new ?? {}) as Row;
        if (row && row.id) onChange(toDonation(row));
      },
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}

/** Subscribes to successful donations on a bill (for live "Raised" updates). */
export function subscribeToBillDonations(
  billId: string,
  onDonation: (donation: DonationRecord) => void,
): () => void {
  const channel = supabase
    .channel(`bill-donations-${billId}`)
    .on(
      "postgres_changes",
      { event: "*", schema: "public", table: "donations", filter: `bill_id=eq.${billId}` },
      (payload) => {
        const row = (payload.new ?? {}) as Row;
        if (!row || !row.id) return;
        const donation = toDonation(row);
        if (donation.status === "success") onDonation(donation);
      },
    )
    .subscribe();
  return () => {
    void supabase.removeChannel(channel);
  };
}
