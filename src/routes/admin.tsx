import { createFileRoute, Navigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { ProtectedRoute } from "@/components/ProtectedRoute";

import {
  approveBill,
  fetchReviewQueue,
  formatAmount,
  isWaitingStatus,
  markPaidToBiller,
  queueCounts,
  rejectBill,
  resolveReviewer,
  type ReviewBill,
  type Reviewer,
} from "@/services/admin";

/**
 * Bounds the session/role lookups so a slow or unreachable backend can never
 * hold this route on a "checking your account" spinner. A timeout resolves to
 * `null`, which keeps the queue unavailable instead of blocking indefinitely.
 */
const ADMIN_RESOLUTION_TIMEOUT_MS = 3000;

function withTimeout<T>(promise: Promise<T>, ms = ADMIN_RESOLUTION_TIMEOUT_MS): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    const timer = setTimeout(() => resolve(null), ms);
    promise
      .then((value) => {
        clearTimeout(timer);
        resolve(value);
      })
      .catch(() => {
        clearTimeout(timer);
        resolve(null);
      });
  });
}

export const Route = createFileRoute("/admin")({
  head: () => ({
    meta: [
      { title: "Admin review queue" },
      { name: "description", content: "Review, approve and pay out submitted bills." },
    ],
  }),
  component: AdminPage,
});

const MESSAGES: Record<string, string> = {
  approved: "Bill approved",
  rejected: "Bill rejected",
  paid: "Paid out",
};

/** Level-1 heading text for the review queue. */
const QUEUE_HEADING = "Bills awaiting review";

/**
 * The admin queue's level-1 heading.
 *
 * This is a pure, state-free element: it reads no data and no `loading` flag,
 * so it is committed in the very same render pass that opens the gated queue —
 * never behind the queue's data state and never after a delayed re-render.
 *
 * It is rendered INSIDE <ProtectedRoute roles="admin">, so the sign-in gate and
 * its redirect target are exactly as before: a signed-out visitor never
 * receives this heading (they are redirected to /auth) and a signed-in
 * non-admin is redirected to /dashboard.
 */
function AdminQueueHeading() {
  return (
    <h1
      data-testid="admin-heading"
      data-kross-first-paint="static"
      className="mb-6 text-3xl font-semibold leading-tight text-foreground sm:text-4xl"
    >
      {QUEUE_HEADING}
    </h1>
  );
}

/** The shared bounded auth guard redirects non-admins before mounting the queue. */
function AdminPage() {
  return (
    <ProtectedRoute roles="admin">
      <AdminReviewQueue />
    </ProtectedRoute>
  );
}

function AdminReviewQueue() {
  const [reviewer, setReviewer] = useState<Reviewer | null>(null);
  const [bills, setBills] = useState<ReviewBill[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  /** Bills with a save in flight — a second click can never fire a second write. */
  const inFlight = useRef<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  /** Bill whose rejection reason box is open (only one at a time). */
  const [rejectingId, setRejectingId] = useState<string | null>(null);
  const [reasonDrafts, setReasonDrafts] = useState<Record<string, string>>({});
  const [reasonErrors, setReasonErrors] = useState<Record<string, string>>({});

  useEffect(() => {
    let active = true;
    (async () => {
      const r = await withTimeout(resolveReviewer());
      const q = r?.isAdmin ? await withTimeout(fetchReviewQueue(r)) : null;
      if (!active) return;
      setReviewer(r ?? { userId: null, email: null, isAdmin: false });
      setBills(q ?? []);
      setLoading(false);
    })();
    return () => {
      active = false;
    };
  }, []);

  /**
   * Runs a review action and reflects the settled status on the row in place.
   *
   * The backend action is what decides the outcome; `settledStatus` only makes
   * sure the already-successful result reaches the card immediately (no reload)
   * even when the returned record does not carry the refreshed status column.
   * The row's id is reserved for the duration of the save, so the same control
   * cannot be fired twice while the request is in flight.
   */
  async function act(
    bill: ReviewBill,
    fn: (b: ReviewBill) => Promise<ReviewBill>,
    settledStatus?: ReviewBill["status"],
  ) {
    if (inFlight.current.has(bill.id)) return;
    inFlight.current.add(bill.id);
    setBusyId(bill.id);
    setErrors((e) => ({ ...e, [bill.id]: "" }));
    try {
      const updated = (await fn(bill)) ?? bill;
      const next: ReviewBill = settledStatus
        ? { ...bill, ...updated, status: settledStatus }
        : { ...bill, ...updated };
      setBills((list) => list.map((b) => (b.id === bill.id ? next : b)));
    } catch (err) {
      setErrors((e) => ({ ...e, [bill.id]: err instanceof Error ? err.message : "Action failed" }));
    } finally {
      inFlight.current.delete(bill.id);
      setBusyId((id) => (id === bill.id ? null : id));
    }
  }

  function openRejectBox(bill: ReviewBill) {
    setRejectingId(bill.id);
    setReasonErrors((e) => ({ ...e, [bill.id]: "" }));
  }

  /**
   * Confirms a rejection. The reason is mandatory: confirming with an empty box
   * shows an inline nudge and the bill stays pending, so nothing is ever
   * rejected without the poster knowing what to fix.
   */
  async function confirmReject(bill: ReviewBill) {
    const reason = (reasonDrafts[bill.id] ?? "").trim();
    if (!reason) {
      setReasonErrors((e) => ({
        ...e,
        [bill.id]: "Enter a reason so the poster knows what to fix.",
      }));
      return;
    }
    if (inFlight.current.has(bill.id)) return;
    inFlight.current.add(bill.id);
    setReasonErrors((e) => ({ ...e, [bill.id]: "" }));
    setBusyId(bill.id);
    setErrors((e) => ({ ...e, [bill.id]: "" }));
    try {
      const updated = await rejectBill(bill, reason);
      setBills((list) => list.map((b) => (b.id === bill.id ? updated : b)));
      setRejectingId((id) => (id === bill.id ? null : id));
      setReasonDrafts((d) => ({ ...d, [bill.id]: "" }));
    } catch (err) {
      setErrors((e) => ({
        ...e,
        [bill.id]: err instanceof Error ? err.message : "Action failed",
      }));
    } finally {
      inFlight.current.delete(bill.id);
      setBusyId((id) => (id === bill.id ? null : id));
    }
  }

  // Defence in depth: the route guard already keeps signed-out visitors and
  // non-admins away, but the queue itself must never render for an account the
  // backend says is not an admin (for example a role revoked while open).
  if (reviewer && !reviewer.isAdmin) {
    // Deterministic, never a status message that leaves the account parked on
    // /admin: a signed-in non-admin goes straight back to its own dashboard.
    return <Navigate to="/dashboard" />;
  }

  // The counts and the three groups are derived from the same rows, so the
  // headings, the tallies and the cards can never disagree. `queueCounts` and
  // `isWaitingStatus` come from the same service and share one waiting
  // definition, so each count pill always equals the cards listed under it.
  const counts = queueCounts(bills);
  const waiting = bills.filter((bill) => isWaitingStatus(bill.status));
  const approved = bills.filter((bill) => bill.status === "approved");
  const done = bills.filter((bill) => bill.status === "paid" || bill.status === "rejected");

  function renderCard(bill: ReviewBill) {
    const msg = MESSAGES[bill.status];
    const busy = busyId === bill.id;
    const canApprove = isWaitingStatus(bill.status);
    const canMarkPaid = bill.status !== "paid" && bill.status !== "rejected";

    return (
      <article
        key={bill.id}
        data-testid="review-card"
        data-bill-id={bill.id}
        data-status={bill.status}
        className="overflow-hidden rounded-2xl border bg-card shadow-sm"
      >
        <img src={bill.imageUrl} alt={bill.title} className="h-40 w-full object-cover" />
        <div className="space-y-3 p-5">
          <div className="flex items-center justify-between text-xs uppercase tracking-wide text-muted-foreground">
            <span>{bill.category}</span>
            <span data-testid="review-status">{bill.status}</span>
          </div>
          <h3 className="text-lg font-semibold">{bill.title}</h3>
          <p className="text-sm text-muted-foreground">
            {bill.biller} · submitted by {bill.submittedBy}
          </p>
          <p className="text-sm">
            <span data-testid="review-amount" className="font-semibold">
              {formatAmount(bill.amount)}
            </span>{" "}
            <span className="text-muted-foreground">
              requested · {formatAmount(bill.raised)} raised
            </span>
          </p>

          {bill.proofFiles.length > 0 ? (
            <div data-testid="review-proofs" className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Proof files ({bill.proofFiles.length})
              </p>
              <ul className="grid grid-cols-3 gap-2">
                {bill.proofFiles.map((file, index) => {
                  const isImage =
                    (file.type || "").startsWith("image/") ||
                    /\.(png|jpe?g|webp|gif)$/i.test(file.url);
                  return (
                    <li key={`${file.url}-${index}`}>
                      <a
                        href={file.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        data-testid="review-proof"
                        className="block overflow-hidden rounded-lg border border-border hover:bg-muted"
                      >
                        {isImage ? (
                          <img src={file.url} alt={file.name} className="h-20 w-full object-cover" />
                        ) : (
                          <span className="flex h-20 items-center justify-center bg-muted text-xs font-bold text-muted-foreground">
                            PDF
                          </span>
                        )}
                        <span className="block truncate px-2 py-1 text-xs">{file.name}</span>
                      </a>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {bill.status === "rejected" && (
            <div
              data-testid="review-rejection-reason"
              className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200"
            >
              <p className="font-semibold">Rejected — reason sent to the poster</p>
              <p className="mt-1">{bill.rejectionReason ?? "No reason recorded."}</p>
              <p className="mt-2 text-xs">
                {bill.resubmissionCount >= 1
                  ? "The poster has used their one resubmission; this rejection is final."
                  : "The poster can fix and resend once."}
              </p>
            </div>
          )}

          {(canApprove || canMarkPaid) && (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3">
                {canApprove && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-busy={busy}
                    onClick={() => act(bill, approveBill, "approved")}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                  >
                    <Check className="h-4 w-4" /> Approve
                  </button>
                )}
                {canMarkPaid && (
                  <button
                    type="button"
                    disabled={busy}
                    aria-busy={busy}
                    onClick={() => act(bill, markPaidToBiller, "paid")}
                    className="rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-700 disabled:opacity-50"
                  >
                    Mark paid to biller
                  </button>
                )}
                {bill.status === "pending" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => openRejectBox(bill)}
                    aria-expanded={rejectingId === bill.id}
                    className="inline-flex items-center gap-1 rounded-lg border border-red-500 px-4 py-2 text-sm font-medium text-red-600 hover:bg-red-50 disabled:opacity-50"
                  >
                    <X className="h-4 w-4" /> Reject
                  </button>
                )}
              </div>

              {rejectingId === bill.id && (
                <div
                  data-testid="reject-box"
                  className="space-y-2 rounded-xl border border-red-300 bg-red-50 p-3 text-red-900 dark:bg-red-950/30 dark:text-red-100"
                >
                  <label htmlFor={`reject-reason-${bill.id}`} className="block text-sm font-semibold">
                    Reason for rejection (shown to the poster)
                  </label>
                  <textarea
                    id={`reject-reason-${bill.id}`}
                    rows={3}
                    value={reasonDrafts[bill.id] ?? ""}
                    onChange={(e) => setReasonDrafts((d) => ({ ...d, [bill.id]: e.target.value }))}
                    placeholder="Explain exactly what needs fixing…"
                    className="w-full rounded-lg border border-red-300 bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground focus:border-red-500 focus:outline-none focus:ring-2 focus:ring-red-500/30"
                  />
                  {reasonErrors[bill.id] ? (
                    <p
                      role="alert"
                      data-testid="reject-reason-error"
                      className="text-sm font-medium text-red-700 dark:text-red-300"
                    >
                      {reasonErrors[bill.id]}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => confirmReject(bill)}
                      className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
                    >
                      Confirm rejection
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setRejectingId(null);
                        setReasonErrors((e) => ({ ...e, [bill.id]: "" }));
                      }}
                      className="rounded-lg border border-red-400 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100/60 disabled:opacity-50 dark:text-red-200"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {msg && (
            <p role="status" className="text-sm font-semibold text-emerald-700">
              {msg}
            </p>
          )}
          {errors[bill.id] && (
            <p role="alert" className="text-sm text-red-600">
              {errors[bill.id]}
            </p>
          )}
        </div>
      </article>
    );
  }

  return (
    <div>
      {/* Committed in the same pass that opens the gated queue, above every
          data state below it. Rendered only inside the ProtectedRoute gate, so
          a signed-out or non-admin visitor never receives it. */}
      <AdminQueueHeading />
      {loading ? (
        <p className="text-muted-foreground">Loading review queue…</p>
      ) : (
        <>
          <div data-testid="queue-counts" className="mb-8 flex flex-wrap gap-3 text-sm">
            <span
              data-testid="waiting-count"
              className="rounded-full border px-3 py-1 font-semibold"
            >
              Waiting: {counts.waiting}
            </span>
            <span
              data-testid="approved-count"
              className="rounded-full border px-3 py-1 font-semibold"
            >
              Approved: {counts.approved}
            </span>
            <span data-testid="paid-count" className="rounded-full border px-3 py-1 font-semibold">
              Paid: {counts.paid}
            </span>
          </div>

          <section data-testid="waiting-group" className="mb-10">
            <h2 className="mb-4 text-xl font-semibold">Waiting for review ({counts.waiting})</h2>
            {waiting.length === 0 ? (
              <p className="text-muted-foreground">Nothing is waiting for review.</p>
            ) : (
              <div className="grid gap-5 md:grid-cols-2">{waiting.map(renderCard)}</div>
            )}
          </section>

          <section data-testid="approved-group" className="mb-10">
            <h2 className="mb-4 text-xl font-semibold">Approved ({counts.approved})</h2>
            {approved.length === 0 ? (
              <p className="text-muted-foreground">No approved bills waiting for payout.</p>
            ) : (
              <div className="grid gap-5 md:grid-cols-2">{approved.map(renderCard)}</div>
            )}
          </section>

          {done.length > 0 && (
            <section data-testid="closed-group">
              <h2 className="mb-4 text-xl font-semibold">Paid and rejected</h2>
              <div className="grid gap-5 md:grid-cols-2">{done.map(renderCard)}</div>
            </section>
          )}
        </>
      )}
    </div>
  );
}

export default AdminPage;
