/**
 * Domain types shared by Chief's phone screens. They mirror the website's
 * shapes so both apps read the same backend rows and format them the same way.
 */

export const BILL_CATEGORIES = ["Education", "Health", "Housing", "Utilities"] as const;
export type BillCategory = (typeof BILL_CATEGORIES)[number];

export type BillStatus = "pending" | "approved" | "rejected" | "funded" | "paid";

/** A bill row as the phone app uses it, normalized from the shared backend. */
export interface Bill {
  id: string;
  title: string;
  story: string;
  category: string;
  billerName: string;
  /** Amount requested, in naira. */
  amount: number;
  /** Goal used for progress; same as amount when the row has no separate goal. */
  goalAmount: number;
  /** Amount already raised toward the goal, in naira. */
  raised: number;
  dueDate: string | null;
  proofUrl: string;
  status: string;
  ownerId: string | null;
  createdAt: string | null;
}

/** One row of the public leaderboard. `rank` is 1-based and contiguous. */
export interface LeaderboardEntry {
  rank: number;
  donorId: string;
  name: string;
  total: number;
  gifts: number;
}

/** A single donation/gift recorded against a bill. */
export interface Donation {
  id: string;
  billId: string | null;
  amount: number;
  donorId: string | null;
  donorName: string | null;
  status: string | null;
  createdAt: string | null;
}

export type Row = Record<string, unknown>;

/** Trimmed text from an unknown cell, or null when unusable. */
export function asText(value: unknown): string | null {
  if (typeof value === "string" && value.trim()) return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return null;
}

/** First non-empty text value among `keys`. */
export function firstText(row: Row, keys: string[]): string | null {
  for (const key of keys) {
    const value = asText(row[key]);
    if (value) return value;
  }
  return null;
}

/** First finite numeric value among `keys` (numeric cells or ₦ strings). */
export function firstNumber(row: Row, keys: string[]): number | null {
  for (const key of keys) {
    const raw = row[key];
    if (typeof raw === "number" && Number.isFinite(raw)) return raw;
    if (typeof raw === "string") {
      const parsed = Number(raw.replace(/[^0-9.-]/g, ""));
      if (raw.trim() !== "" && Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

export function normalizeStatus(value: unknown): string {
  const text = asText(value);
  return (text ?? "pending").toLowerCase();
}

/** Statuses a bill may still be collecting toward. */
const OPEN_STATUSES = new Set(["approved", "funded", "paid"]);

export function isPublicBill(row: Row): boolean {
  return OPEN_STATUSES.has(normalizeStatus(row.status));
}

/** Format naira without relying on locale data being present on the phone. */
export function formatNaira(value: number): string {
  const n = Number.isFinite(value) ? Math.max(0, value) : 0;
  const rounded = Math.round(n * 100) / 100;
  const fixed = rounded % 1 === 0 ? rounded.toFixed(0) : rounded.toFixed(2);
  const [intPart, decPart] = fixed.split(".");
  const withCommas = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return decPart ? `₦${withCommas}.${decPart}` : `₦${withCommas}`;
}

/** Parse a typed amount, e.g. "₦250,000" -> 250000. NaN when empty. */
export function parseNairaAmount(value: number | string): number {
  if (typeof value === "number") return Number.isFinite(value) ? value : NaN;
  const cleaned = value.replace(/[^0-9.]/g, "");
  if (!cleaned) return NaN;
  return Number(cleaned);
}

/** Progress toward the goal as a whole percentage clamped to 0–100. */
export function progressPercent(raised: number, goal: number): number {
  if (!Number.isFinite(goal) || goal <= 0) return 0;
  const pct = (Math.max(0, raised) / goal) * 100;
  return Math.max(0, Math.min(100, Math.round(pct)));
}

/** Turn a raw backend row into a Bill, tolerating alternate column names. */
export function rowToBill(row: Row): Bill {
  const amount =
    firstNumber(row, ["goal_amount", "goal", "amount", "amount_needed", "amount_requested", "target_amount"]) ?? 0;
  const goalAmount =
    firstNumber(row, ["goal_amount", "goal", "target_amount", "amount_goal"]) ?? amount;
  const raised =
    firstNumber(row, ["raised_amount", "raised", "amount_raised", "funded_amount", "collected", "total_donated"]) ?? 0;
  const story =
    firstText(row, ["story", "description", "summary", "details"]) ?? "";
  const title = firstText(row, ["title", "name"]) ?? "Untitled bill";
  const status = normalizeStatus(row.status);
  return {
    id: asText(row.id) ?? "",
    title,
    story,
    category: firstText(row, ["category"]) ?? "Other",
    billerName: firstText(row, ["biller_name", "biller", "payee", "biller_account"]) ?? "",
    amount,
    goalAmount: goalAmount > 0 ? goalAmount : amount,
    raised,
    dueDate: firstText(row, ["due_date", "dueDate"]),
    proofUrl: firstText(row, ["proof_url", "proof_path", "proof_image_url"]) ?? "",
    status,
    ownerId: firstText(row, ["user_id", "owner_id", "requester_id", "created_by"]),
    createdAt: firstText(row, ["created_at", "submitted_at"]),
  };
}
