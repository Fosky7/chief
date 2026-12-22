import { useEffect, useRef, useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatNaira, fundedPercent } from "@/lib/currency";
import { formatFileSize, normalizeProofFiles, proofAttachmentLabel, type ProofPreview } from "@/types";
import { loadProofPreviews } from "@/services/bills";
import { CategoryBadge, GlowBackdrop, GradientButton, ProgressBar } from "@/components/ui/brand";
import { DonateSheet } from "@/components/DonateSheet";
import { useBillRealtime, type BillDetail } from "@/hooks/useBillRealtime";
import { isSampleBillId, normalizeSampleBillId } from "@/lib/sampleBills";
import {
  PaymentError,
  readCheckoutReturn,
  startCheckout,
  validateDonationAmount,
  verifyPaystackPayment,
} from "@/services/payments";

export const Route = createFileRoute("/bills/$id")({
  head: () => ({ meta: [{ title: "Bill details — Chief" }] }),
  component: BillPage,
});

type BadgeCategory = Parameters<typeof CategoryBadge>[0]["category"];

const shimmer =
  "animate-shimmer rounded-2xl bg-[linear-gradient(90deg,var(--muted)_0%,var(--card)_50%,var(--muted)_100%)]";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

type StatusBannerSpec = {
  testId: string;
  icon: string;
  tone: string;
  role: "status" | "alert";
  title: string;
  detail: string;
};

/**
 * The banner shown above the bill details for a status that needs explaining.
 * Statuses without anything to say (a plain approved bill) return null so no
 * banner is rendered at all.
 */
function statusBannerFor(bill: BillDetail, rejectionReason: string | null): StatusBannerSpec | null {
  const status = (bill.status ?? "").trim().toLowerCase();
  if (status === "pending") {
    return {
      testId: "bill-status-banner-pending",
      icon: "⏳",
      tone: "border-brand-saffron/40 bg-brand-saffron/15",
      role: "status",
      title: "Pending review",
      detail: "Our team is verifying the invoice and biller details. Donations open once it's approved.",
    };
  }
  if (status === "rejected" || status === "declined") {
    return {
      testId: "bill-status-banner-rejected",
      icon: "!",
      tone: "border-destructive/40 bg-destructive/10",
      role: "alert",
      title: "Bill not approved",
      detail: rejectionReason
        ? `Reason: ${rejectionReason}`
        : "This bill didn't pass review, so donations are closed.",
    };
  }
  if (status === "funded") {
    return {
      testId: "bill-status-banner-funded",
      icon: "✓",
      tone: "border-success/40 bg-success/10",
      role: "status",
      title: "Fully funded",
      detail: "This bill has reached its goal. Thank you to everyone who gave.",
    };
  }
  if (status === "paid") {
    return {
      testId: "bill-status-banner-paid",
      icon: "✓",
      tone: "border-success/40 bg-success/10",
      role: "status",
      title: "Bill paid",
      detail: "The raised funds were sent to the biller and this bill is settled.",
    };
  }
  return null;
}

function formatDate(iso: string | null): string {
  if (!iso) return "Not set";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat("en-NG", { day: "numeric", month: "long", year: "numeric" }).format(d);
}

function BillPage() {
  const { id } = Route.useParams();
  /*
   * Links published before the `sample-` id prefix point at example bills by
   * their bare slug (/bills/single-mum-rent, /bills/ada-school-fees, ...).
   * Resolve those to the canonical example id so the illustration opens
   * instead of a blank "Bill not found" page. Live UUID records are never
   * rewritten - only ids that belong to the built-in example set.
   */
  const resolvedId = isSampleBillId(id) ? normalizeSampleBillId(id) : id;
  const { bill, loading, error, live } = useBillRealtime(resolvedId);

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl px-4 py-14" aria-busy="true">
        <p className="sr-only">Loading bill…</p>
        <div aria-hidden="true" className={`aspect-[16/7] w-full ${shimmer}`} />
        <div aria-hidden="true" className={`mt-8 h-10 w-2/3 ${shimmer}`} />
        <div aria-hidden="true" className={`mt-4 h-24 w-full ${shimmer}`} />
      </div>
    );
  }

  if (!bill) {
    return (
      <div className="animate-fade-up mx-auto max-w-md px-4 py-24 text-center">
        <h1 className="font-display text-4xl font-semibold">Bill not found</h1>
        <p className="mt-3 text-muted-foreground">
          {error ?? "This bill may have been removed or the link is incorrect."}
        </p>
        <GradientButton to="/discover" size="lg" className="mt-8">
          Browse bills
        </GradientButton>
      </div>
    );
  }

  return <BillView bill={bill} live={live} />;
}

/* ------------------------------------------------------------------ */
/* Paystack return state                                               */
/* ------------------------------------------------------------------ */

type PaymentNoticeStatus = "verifying" | "success" | "cancelled" | "failed" | "pending";

type PaymentNotice = {
  status: PaymentNoticeStatus;
  message: string;
  detail: string | null;
};

const NOTICE_STYLES: Record<
  PaymentNoticeStatus,
  { tone: string; icon: string; role: "status" | "alert"; testId: string }
> = {
  verifying: {
    tone: "border-primary/30 bg-primary/10 text-foreground",
    icon: "⏳",
    role: "status",
    testId: "payment-verifying",
  },
  success: {
    tone: "border-success/40 bg-success/10 text-success",
    icon: "✓",
    role: "status",
    testId: "payment-success",
  },
  cancelled: {
    tone: "border-brand-saffron/40 bg-brand-saffron/15 text-foreground",
    icon: "✕",
    role: "status",
    testId: "payment-cancelled",
  },
  failed: {
    tone: "border-destructive/40 bg-destructive/10 text-destructive",
    icon: "!",
    role: "alert",
    testId: "payment-failed",
  },
  pending: {
    tone: "border-brand-saffron/40 bg-brand-saffron/15 text-foreground",
    icon: "⏳",
    role: "status",
    testId: "payment-pending",
  },
};

function PaymentNoticeBanner({ notice }: { notice: PaymentNotice }) {
  const spec = NOTICE_STYLES[notice.status];
  return (
    <div
      role={spec.role}
      data-testid={spec.testId}
      className={`mt-4 flex items-start gap-3 rounded-2xl border px-5 py-4 ${spec.tone}`}
    >
      <span aria-hidden="true" className="mt-0.5 text-lg">
        {spec.icon}
      </span>
      <div>
        <p className="font-semibold">{notice.message}</p>
        {notice.detail ? <p className="text-sm text-muted-foreground">{notice.detail}</p> : null}
      </div>
    </div>
  );
}

/**
 * Turns the Paystack return reference into a user-facing state. The bill is
 * only credited by the server (`paystack-verify` / webhook); this component
 * never adds anything locally, it only relays the verified outcome.
 */
function noticeFromResult(result: Awaited<ReturnType<typeof verifyPaystackPayment>>): PaymentNotice {
  if (result.status === "success") {
    return {
      status: "success",
      message: "Payment successful",
      detail: result.alreadyVerified
        ? "This donation was already recorded — your payment is confirmed."
        : "Thank you! Your donation has been added to this bill.",
    };
  }
  if (result.status === "cancelled") {
    return {
      status: "cancelled",
      message: "Payment cancelled",
      detail: "No charge was made and this bill's total is unchanged.",
    };
  }
  if (result.status === "failed") {
    return {
      status: "failed",
      message: result.message || "Payment failed",
      detail: "Nothing was added to this bill.",
    };
  }
  return {
    status: "pending",
    message: "Payment pending",
    detail: "Paystack hasn't confirmed this payment yet. This page will update when it does.",
  };
}

function BillView({ bill, live }: { bill: BillDetail; live: boolean }) {
  const navigate = useNavigate();
  const [donateOpen, setDonateOpen] = useState(false);
  const [notice, setNotice] = useState<PaymentNotice | null>(null);
  const [raisedOverride, setRaisedOverride] = useState<number | null>(null);
  const handledReference = useRef<string | null>(null);
  const [proofs, setProofs] = useState<ProofPreview[]>([]);
  const [proofsLoading, setProofsLoading] = useState(true);
  const [rejectionReason, setRejectionReason] = useState<string | null>(null);
  const [lightbox, setLightbox] = useState<ProofPreview | null>(null);

  // A new bill id should not keep a previous bill's optimistic total.
  useEffect(() => {
    setRaisedOverride(null);
  }, [bill.id]);

  // Load the bill's stored proof evidence (private objects are read through
  // signed links) and the admin rejection reason, which only this view shows.
  useEffect(() => {
    let active = true;
    setLightbox(null);

    if (!UUID_RE.test(bill.id)) {
      setProofs([]);
      setRejectionReason(null);
      setProofsLoading(false);
      return;
    }

    setProofsLoading(true);
    (async () => {
      let previews: ProofPreview[] = [];
      let reason: string | null = null;
      try {
        const { data } = await db.from("bills").select("*").eq("id", bill.id).maybeSingle();
        if (data) {
          const record = data as Record<string, unknown>;
          const files = normalizeProofFiles(record.proof_files ?? record.proof_url);
          if (files.length > 0) previews = await loadProofPreviews(files).catch(() => []);
          const rawReason = record.rejection_reason;
          reason = typeof rawReason === "string" && rawReason.trim() ? rawReason.trim() : null;
        }
      } catch {
        previews = [];
      }
      if (!active) return;
      setProofs(previews);
      setRejectionReason(reason);
      setProofsLoading(false);
    })();

    return () => {
      active = false;
    };
  }, [bill.id]);

  // Escape closes the enlarged proof preview.
  useEffect(() => {
    if (!lightbox) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setLightbox(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [lightbox]);

  // Returning from Paystack checkout: verify the reference server-side.
  useEffect(() => {
    if (typeof window === "undefined") return;
    const reference = readCheckoutReturn(window.location.search);
    if (!reference) return;
    if (handledReference.current === reference) return;
    handledReference.current = reference;

    let active = true;
    setNotice({ status: "verifying", message: "Verifying your payment…", detail: null });

    (async () => {
      try {
        const result = await verifyPaystackPayment(reference);
        if (!active) return;
        setNotice(noticeFromResult(result));
        if (result.status === "success" && result.bill && Number.isFinite(result.bill.raisedAmount)) {
          const verifiedTotal = result.bill.raisedAmount;
          setRaisedOverride((prev) => (prev === null ? verifiedTotal : Math.max(prev, verifiedTotal)));
        }
      } catch (e) {
        if (!active) return;
        const message =
          e instanceof PaymentError
            ? e.message
            : e instanceof Error && e.message.trim()
              ? e.message
              : "We couldn't verify this payment with Paystack.";
        setNotice({
          status: "failed",
          message,
          detail: "Nothing was added to this bill.",
        });
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const raised = raisedOverride !== null ? Math.max(bill.raised, raisedOverride) : bill.raised;
  const pct = fundedPercent(raised, bill.goal);
  const remaining = Math.max(bill.goal - raised, 0);
  const pending = bill.status === "pending";
  const canDonate = bill.status === "approved" && remaining > 0;
  const statusBanner = statusBannerFor(bill, rejectionReason);

  async function handlePay(amount: number) {
    const invalid = validateDonationAmount(amount, remaining);
    if (invalid) throw new Error(invalid);

    const { data } = await supabase.auth.getSession().catch(() => ({ data: { session: null } }));
    if (!data?.session) {
      setDonateOpen(false);
      await navigate({ to: "/auth" });
      return;
    }

    const callbackUrl =
      typeof window !== "undefined" ? `${window.location.origin}/bills/${bill.id}` : undefined;

    // Creates the pending donation and returns Paystack's hosted checkout URL;
    // startCheckout sends the browser there. Nothing is credited here.
    await startCheckout({ billId: bill.id, amount, callbackUrl });
  }

  return (
    <div className="relative isolate">
      <GlowBackdrop className="opacity-60" />
      <div className="mx-auto max-w-5xl px-4 py-10 sm:py-14">
        <Link
          to="/discover"
          className="inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-semibold text-primary transition-colors hover:bg-primary/10"
        >
          <span aria-hidden="true">←</span> All bills
        </Link>

        {statusBanner && (
          <div
            role={statusBanner.role}
            data-testid={statusBanner.testId}
            className={`mt-4 flex items-start gap-3 rounded-2xl border px-5 py-4 ${statusBanner.tone}`}
          >
            <span aria-hidden="true" className="mt-0.5 text-lg">
              {statusBanner.icon}
            </span>
            <div>
              <p className="font-semibold text-foreground">{statusBanner.title}</p>
              <p className="text-sm text-muted-foreground">{statusBanner.detail}</p>
            </div>
          </div>
        )}

        {notice && <PaymentNoticeBanner notice={notice} />}

        <div className="mt-6 grid gap-8 lg:grid-cols-[1.4fr_1fr]">
          <article className="animate-fade-up">
            <div className="bg-brand-gradient relative aspect-[16/9] overflow-hidden rounded-3xl shadow-elegant">
              {bill.imageUrl && (
                <img src={bill.imageUrl} alt={bill.title} className="absolute inset-0 h-full w-full object-cover" />
              )}
              <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/40 to-transparent" />
              <div className="absolute left-4 top-4">
                <CategoryBadge category={bill.category as BadgeCategory} className="bg-card/90 backdrop-blur" />
              </div>
            </div>

            <p className="mt-6 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {bill.city}
              {bill.requesterName ? ` · Posted by ${bill.requesterName}` : ""}
            </p>
            <h1 className="mt-2 font-display text-3xl font-semibold leading-tight tracking-tight sm:text-4xl">
              {bill.title}
            </h1>

            <section aria-labelledby="story-heading" className="mt-8">
              <h2 id="story-heading" className="text-xl font-semibold">
                Story
              </h2>
              <p className="mt-3 whitespace-pre-line leading-relaxed text-muted-foreground">
                {bill.story || "The requester hasn't added a story yet."}
              </p>
            </section>

            <dl className="mt-8 grid gap-4 sm:grid-cols-2">
              <div className="glass rounded-2xl p-5">
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Biller</dt>
                <dd className="mt-1.5 font-semibold text-foreground">{bill.biller}</dd>
              </div>
              <div className="glass rounded-2xl p-5">
                <dt className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Due date</dt>
                <dd className="mt-1.5 font-semibold text-foreground">{formatDate(bill.dueDate)}</dd>
              </div>
            </dl>

            <section aria-labelledby="evidence-heading" data-testid="bill-evidence" className="mt-8">
              <h2 id="evidence-heading" className="text-xl font-semibold">
                Evidence
              </h2>
              {proofsLoading ? (
                <div aria-busy="true" className="mt-3">
                  <p className="sr-only">Loading evidence…</p>
                  <div aria-hidden="true" className={`h-44 w-full ${shimmer}`} />
                </div>
              ) : proofs.length === 0 ? (
                <p
                  data-testid="evidence-empty"
                  className="mt-3 rounded-2xl border border-dashed border-border bg-muted/40 px-5 py-6 text-sm text-muted-foreground"
                >
                  No evidence yet — the requester hasn't attached a photo or document for this bill.
                </p>
              ) : (
                <ul className="mt-3 grid gap-4 sm:grid-cols-2">
                  {proofs.map((proof, index) => {
                    const label = proofAttachmentLabel(proof);
                    const isImage = proof.kind === "image";
                    return (
                      <li
                        key={`${proof.url}-${index}`}
                        data-testid="evidence-item"
                        className="glass rounded-2xl p-4"
                      >
                        {proof.previewUrl ? (
                          isImage ? (
                            <button
                              type="button"
                              onClick={() => setLightbox(proof)}
                              aria-label={`Open larger preview of ${label}`}
                              className="block w-full overflow-hidden rounded-xl focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                            >
                              <img
                                src={proof.previewUrl}
                                alt={label}
                                className="h-44 w-full rounded-xl object-cover transition hover:opacity-90"
                              />
                            </button>
                          ) : (
                            <a
                              href={proof.previewUrl}
                              target="_blank"
                              rel="noreferrer"
                              aria-label={`Open document ${label}`}
                              className="flex h-44 w-full items-center justify-center rounded-xl border border-border bg-muted/40 text-sm font-semibold text-primary hover:bg-muted"
                            >
                              Open document
                            </a>
                          )
                        ) : (
                          <div className="flex h-44 w-full items-center justify-center rounded-xl border border-dashed border-border bg-muted/40 text-sm text-muted-foreground">
                            Preview unavailable
                          </div>
                        )}
                        <p className="mt-3 truncate text-sm font-semibold text-foreground">{label}</p>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {isImage ? "Photo" : "Document"}
                          {proof.size > 0 ? ` · ${formatFileSize(proof.size)}` : ""}
                        </p>
                        {proof.error ? <p className="mt-2 text-xs text-destructive">{proof.error}</p> : null}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </article>

          <aside className="lg:sticky lg:top-24 lg:self-start">
            <section
              aria-label="Funding progress"
              className="glass ring-gradient shadow-elegant animate-fade-up rounded-3xl p-6"
              style={{ animationDelay: "120ms" }}
            >
              <div className="flex items-center justify-between">
                <h2 className="text-lg font-semibold">Progress</h2>
                {live && (
                  <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-success">
                    <span className="h-2 w-2 animate-pulse rounded-full bg-success" aria-hidden="true" /> Live
                  </span>
                )}
              </div>
              <p className="mt-4 text-sm" data-testid="bill-progress-text">
                <span className="font-display text-3xl font-semibold text-foreground">{formatNaira(raised)}</span>
                <span className="text-muted-foreground"> raised of {formatNaira(bill.goal)}</span>
              </p>
              <ProgressBar value={raised} goal={bill.goal} className="mt-4" label={`${bill.title} funding progress`} />
              <div className="mt-3 flex justify-between text-sm text-muted-foreground">
                <span>{pct}% funded</span>
                <span>{formatNaira(remaining)} to go</span>
              </div>
              {bill.donorCount !== null && (
                <p className="mt-4 text-sm text-muted-foreground">
                  <span className="font-semibold text-foreground">{bill.donorCount}</span>{" "}
                  {bill.donorCount === 1 ? "donor" : "donors"} so far
                </p>
              )}

              <button
                type="button"
                onClick={() => setDonateOpen(true)}
                disabled={!canDonate}
                className="bg-brand-gradient shadow-elegant mt-6 w-full rounded-full px-6 py-3.5 text-base font-semibold text-primary-foreground transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-50"
              >
                Donate
              </button>
              {!canDonate && (
                <p className="mt-2 text-center text-xs text-muted-foreground">
                  {pending
                    ? "Donations open after review."
                    : remaining === 0
                      ? "This bill is fully funded. Thank you!"
                      : "This bill isn't accepting donations."}
                </p>
              )}
              <p className="mt-4 text-center text-xs text-muted-foreground">
                Paid directly to the biller · Secured by Paystack
              </p>
            </section>
          </aside>
        </div>
      </div>

      {lightbox && lightbox.previewUrl ? (
        <div
          className="fixed inset-0 z-[120] flex items-center justify-center bg-black/80 p-4"
          onClick={() => setLightbox(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`Preview of ${proofAttachmentLabel(lightbox)}`}
            onClick={(e) => e.stopPropagation()}
            className="max-h-dvh w-full max-w-3xl overflow-y-auto rounded-2xl bg-background p-4 shadow-2xl"
          >
            <div className="mb-3 flex items-center justify-between gap-4">
              <p className="truncate text-sm font-semibold">{proofAttachmentLabel(lightbox)}</p>
              <button
                type="button"
                onClick={() => setLightbox(null)}
                aria-label="Close preview"
                className="rounded-full p-2 transition-colors hover:bg-muted"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <img
              src={lightbox.previewUrl}
              alt={proofAttachmentLabel(lightbox)}
              className="mx-auto max-h-[70dvh] w-auto rounded-xl object-contain"
            />
          </div>
        </div>
      ) : null}

      <DonateSheet
        open={donateOpen}
        onClose={() => setDonateOpen(false)}
        billTitle={bill.title}
        remaining={remaining}
        onPay={handlePay}
      />
    </div>
  );
}
