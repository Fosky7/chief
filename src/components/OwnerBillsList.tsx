import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { supabase } from "@/integrations/supabase/client";

/**
 * The signed-in owner's own bill records, read straight from the `bills` table.
 *
 * The read is scoped to the owner both by row level security on the backend and
 * explicitly in the query (`requester_id = <signed-in user>`), so the list can
 * only ever contain bills that belong to the visitor. Signed-out visitors issue
 * no bills request at all and see no list.
 */
type BillRow = Record<string, unknown>;

type BillsResult = { data: unknown; error: { message?: string } | null };
type BillsQuery = PromiseLike<BillsResult> & {
  eq: (column: string, value: string) => BillsQuery;
};
type BillsClient = { from: (table: string) => { select: (columns?: string) => BillsQuery } };

const billsClient = () => supabase as unknown as BillsClient;

/** Ordered column names the bills table may use for the owner and the title. */
const OWNER_KEYS = ["requester_id", "user_id", "owner_id", "created_by"] as const;
const TITLE_KEYS = ["title", "name", "headline"] as const;

function textOf(value: unknown): string | null {
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed === "" ? null : trimmed;
  }
  if (typeof value === "number") return String(value);
  return null;
}

function firstText(row: BillRow, keys: readonly string[]): string | null {
  for (const key of keys) {
    const value = textOf(row[key]);
    if (value) return value;
  }
  return null;
}

export type OwnerBill = {
  id: string;
  title: string;
  status: string | null;
};

function statusLabel(status: string | null): string {
  const s = (status ?? "").toLowerCase();
  if (!s) return "Pending review";
  if (["pending", "pending_review", "submitted", "review"].includes(s)) return "Pending review";
  if (["approved", "active", "live"].includes(s)) return "Approved";
  if (["rejected", "declined"].includes(s)) return "Rejected";
  if (["funded", "completed"].includes(s)) return "Funded";
  if (s === "paid") return "Paid to biller";
  return status ? status.charAt(0).toUpperCase() + status.slice(1).replace(/_/g, " ") : "Pending review";
}

function normalize(row: BillRow, index: number): OwnerBill {
  return {
    id: textOf(row.id) ?? textOf(row.bill_id) ?? `bill-${index}`,
    title: firstText(row, TITLE_KEYS) ?? "Untitled bill",
    status: textOf(row.status) ?? textOf(row.state),
  };
}

type LoadState = "loading" | "ready" | "unavailable";

export function OwnerBillsList({
  heading = "Your bills on Chief",
  emptyMessage = "You have no bills yet. Submit the form and your bill will appear here once it is saved.",
}: {
  heading?: string;
  emptyMessage?: string;
}) {
  const [state, setState] = useState<LoadState>("loading");
  const [bills, setBills] = useState<OwnerBill[]>([]);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      let userId: string | null = null;
      try {
        const { data } = await supabase.auth.getSession();
        userId = data?.session?.user?.id ?? null;
      } catch {
        userId = null;
      }

      // Signed-out visitors have no owner records to read.
      if (!userId) {
        if (!cancelled) {
          setBills([]);
          setState("ready");
        }
        return;
      }

      try {
        const { data, error } = await billsClient()
          .from("bills")
          .select("*")
          .eq("requester_id", userId);
        if (cancelled) return;
        if (error) {
          setBills([]);
          setState("unavailable");
          return;
        }
        const rows = Array.isArray(data) ? (data as BillRow[]) : [];
        const own = rows.filter((row) => {
          const owner = firstText(row, OWNER_KEYS);
          return owner === null || owner === userId;
        });
        setBills(own.map(normalize));
        setState("ready");
      } catch {
        if (!cancelled) {
          setBills([]);
          setState("unavailable");
        }
      }
    }

    void load();

    return () => {
      cancelled = true;
    };
  }, []);

  if (state === "loading") {
    return (
      <p data-testid="owner-bills-loading" className="text-sm text-muted-foreground">
        Loading your bills…
      </p>
    );
  }

  if (state === "unavailable") {
    return (
      <p data-testid="owner-bills-unavailable" className="text-sm text-muted-foreground">
        We could not read your earlier bills just now. You can still submit a new one.
      </p>
    );
  }

  return (
    <section
      aria-labelledby="owner-bills-heading"
      data-testid="owner-bills"
      className="rounded-3xl border border-border bg-card p-6 text-card-foreground shadow-elegant"
    >
      <h2 id="owner-bills-heading" className="font-display text-xl font-semibold tracking-tight">
        {heading}
      </h2>

      {bills.length === 0 ? (
        <p data-testid="owner-bills-empty" className="mt-3 text-sm leading-relaxed text-muted-foreground">
          {emptyMessage}
        </p>
      ) : (
        <ul className="mt-4 space-y-3">
          {bills.map((bill) => (
            <li
              key={bill.id}
              data-testid="owner-bill"
              className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border bg-muted/40 px-4 py-3"
            >
              <Link
                to="/bills/$id"
                params={{ id: bill.id }}
                className="text-sm font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30"
              >
                {bill.title}
              </Link>
              <span className="rounded-full border border-border bg-background px-2.5 py-1 text-xs font-medium text-muted-foreground">
                {statusLabel(bill.status)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export default OwnerBillsList;
