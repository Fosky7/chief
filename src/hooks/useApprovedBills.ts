import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { sampleBills } from "@/lib/sampleBills";

/** Normalised bill shape consumed by the discover deck. Amounts are in naira. */
export type ApprovedBill = {
  id: string;
  title: string;
  description: string;
  category: string;
  city: string;
  goal: number;
  raised: number;
  image: string | null;
  /** True only for built-in example cards, never for live database rows. */
  isExample?: boolean;
};

/**
 * Explicit lifecycle of the live catalogue read:
 * - `loading`  a request is in flight
 * - `ready`    the request succeeded and there is at least one bill
 * - `empty`    the request succeeded and the catalogue is genuinely empty
 * - `error`    the request failed; `bills` holds labelled example cards
 */
export type ApprovedBillsStatus = "loading" | "ready" | "empty" | "error";

export type UseApprovedBillsResult = {
  bills: ApprovedBill[];
  data: ApprovedBill[];
  loading: boolean;
  isLoading: boolean;
  error: string | null;
  /** True when the deck is showing built-in sample bills instead of live data. */
  isSample: boolean;
  status: ApprovedBillsStatus;
  /** The live read succeeded and returned nothing - calm empty state, no banner. */
  isEmpty: boolean;
  /** The live read actually failed - the only case that shows the fallback banner. */
  isError: boolean;
  /** A retry is running after a previous attempt finished. */
  isRetrying: boolean;
  /** Alias of `refresh` used by the "Try again" action. */
  retry: () => Promise<void>;
  refresh: () => Promise<void>;
};

type Row = Record<string, unknown>;

function pickNumber(row: Row, keys: string[]): number {
  for (const k of keys) {
    const v = row[k];
    if (v === undefined || v === null || v === "") continue;
    const n = Number(v);
    if (Number.isFinite(n)) return n;
  }
  return 0;
}

function pickString(row: Row, keys: string[], fallback = ""): string {
  for (const k of keys) {
    const v = row[k];
    if (typeof v === "string" && v.trim()) return v;
  }
  return fallback;
}

export function normalizeBillRow(row: Row): ApprovedBill {
  return {
    id: String(row.id),
    title: pickString(row, ["title", "name"], "Untitled bill"),
    description: pickString(row, ["description", "story", "summary"]),
    category: pickString(row, ["category"], "General"),
    city: pickString(row, ["city", "location", "state"]),
    goal: pickNumber(row, ["amount_needed", "goal_amount", "target_amount", "goal", "amount"]),
    raised: pickNumber(row, ["amount_raised", "raised_amount", "funded_amount", "raised"]),
    image: pickString(row, ["image_url", "image", "photo_url", "cover_url"]) || null,
  };
}

/** Built-in example cards, always flagged so the UI can label them. */
const fallbackBills: ApprovedBill[] = sampleBills.map((b) => ({ ...b, isExample: true }));

// Loosely typed handle so the query works regardless of generated table types.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/**
 * Loads bills with status "approved" that still need funding.
 *
 * The result distinguishes three very different situations so callers never
 * confuse them: a successful load with bills (`ready`), a successful load with
 * nothing in the catalogue (`empty` - no failure banner), and a failed read
 * (`error` - labelled example cards plus the retry banner).
 */
export function useApprovedBills(): UseApprovedBillsResult {
  const [bills, setBills] = useState<ApprovedBill[]>([]);
  const [isSample, setIsSample] = useState(false);
  const [status, setStatus] = useState<ApprovedBillsStatus>("loading");
  const [attempted, setAttempted] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setStatus("loading");
    try {
      const { data, error: queryError } = await db
        .from("bills")
        .select("*")
        .eq("status", "approved")
        .order("created_at", { ascending: false })
        .limit(50);
      if (queryError) throw queryError;

      const live = ((data ?? []) as Row[])
        .map(normalizeBillRow)
        .filter((b) => b.goal > 0 && b.raised < b.goal);

      setError(null);
      setIsSample(false);
      setBills(live);
      setStatus(live.length > 0 ? "ready" : "empty");
    } catch (e) {
      setBills(fallbackBills);
      setIsSample(true);
      setError(e instanceof Error ? e.message : "Could not load bills");
      setStatus("error");
    } finally {
      setAttempted(true);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const loading = status === "loading";

  return {
    bills,
    data: bills,
    loading,
    isLoading: loading,
    error,
    isSample,
    status,
    isEmpty: status === "empty",
    isError: status === "error",
    isRetrying: loading && attempted,
    retry: refresh,
    refresh,
  };
}

export default useApprovedBills;
