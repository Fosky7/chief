import "react-native-url-polyfill/auto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { getSecureItem, removeSecureItem, setSecureItem } from "@/lib/device/secureStorage";
import {
  firstNumber,
  firstText,
  isPublicBill,
  normalizeStatus,
  rowToBill,
  type Bill,
  type Donation,
  type LeaderboardEntry,
  type Row,
} from "@/lib/types";

// The phone app uses the SAME backend as the website. Its address and public
// key are supplied when the app is built; nothing here may name another one.
const url = process.env.EXPO_PUBLIC_BACKEND_URL ?? "";
const key = process.env.EXPO_PUBLIC_BACKEND_KEY ?? "";

/** False when the website has no backend: the phone app has none either. */
export const hasBackend = url.length > 0 && key.length > 0;

/** The shared backend connection, or null when the website has no backend. */
export const backend: SupabaseClient | null = hasBackend
  ? createClient(url, key, {
      auth: {
        storage: { getItem: getSecureItem, setItem: setSecureItem, removeItem: removeSecureItem },
        autoRefreshToken: true,
        persistSession: true,
        detectSessionInUrl: false,
      },
    })
  : null;

/** The shared backend connection; throws a readable error when there is none. */
export function requireBackend(): SupabaseClient {
  if (!backend) throw new Error("This app has no backend yet. Connect one to the website and build the phone app again.");
  return backend;
}

/* ---------------------------------------------------------------------------
 * Data services — the same tables and rules the website's services use.
 * ------------------------------------------------------------------------- */

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = backend as any;

/** Only settled money counts toward a bill's progress. */
const PAID_STATUSES = new Set(["paid", "succeeded", "successful", "completed", "confirmed", "settled"]);

function isCountableGift(row: Row): boolean {
  const status = firstText(row, ["status", "payment_status", "state"]);
  if (!status) return true;
  return PAID_STATUSES.has(status.toLowerCase());
}

/** Every bill row the current viewer is allowed to read. */
async function loadBillRows(limit: number): Promise<Row[]> {
  const { data, error } = await db.from("bills").select("*").limit(limit);
  if (error) throw new Error("Could not load bills right now.");
  return Array.isArray(data) ? (data as Row[]) : [];
}

/** Public bills (approved, funded or paid), newest first. */
export async function fetchBills(limit = 100): Promise<Bill[]> {
  if (!backend) return [];
  const rows = await loadBillRows(limit);
  return rows
    .filter(isPublicBill)
    .map(rowToBill)
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

/** One bill by id, or null when it is missing or not visible. */
export async function fetchBillById(id: string): Promise<Bill | null> {
  if (!backend) return null;
  const { data, error } = await db.from("bills").select("*").eq("id", id).maybeSingle();
  if (error) throw new Error("Could not load this bill right now.");
  if (!data) return null;
  return rowToBill(data as Row);
}

/** Bills owned by the signed-in user, newest first (includes pending/rejected). */
export async function fetchMyBills(userId: string): Promise<Bill[]> {
  if (!backend || !userId) return [];
  const { data, error } = await db.from("bills").select("*").limit(200);
  if (error) throw new Error("Could not load your bills right now.");
  const rows = Array.isArray(data) ? (data as Row[]) : [];
  return rows
    .map(rowToBill)
    .filter((bill) => bill.ownerId === userId)
    .sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
}

export interface NewBillInput {
  title: string;
  story: string;
  category: string;
  billerName: string;
  amount: number;
  dueDate: string | null;
  proofUrl?: string | null;
}

/** Submit a new bill through the same insert the website performs. */
export async function createBill(input: NewBillInput, userId: string): Promise<void> {
  const client = requireBackend();
  if (!userId) throw new Error("Please sign in to submit a bill.");
  const title = input.title.trim();
  const story = input.story.trim();
  const billerName = input.billerName.trim();
  const amount = input.amount;

  const row: Record<string, unknown> = {
    title,
    story,
    description: story,
    category: input.category,
    biller_name: billerName,
    biller: billerName,
    amount,
    goal: amount,
    goal_amount: amount,
    due_date: input.dueDate,
    proof_url: input.proofUrl ?? "",
    status: "pending",
    user_id: userId,
    requester_id: userId,
  };

  let lastMessage = "Unknown error";
  for (let attempt = 0; attempt < 12; attempt += 1) {
    const { error } = await client.from("bills").insert(row);
    if (!error) return;
    lastMessage = error.message ?? lastMessage;
    const missing = /could not find the '([^']+)' column/i.exec(lastMessage);
    if (missing) {
      const col = missing[1];
      if (col in row && col !== "title") {
        delete row[col];
        continue;
      }
      break;
    }
    break;
  }
  throw new Error("Could not save your bill. Please try again.");
}

/**
 * Total settled donations for one bill, read from the gifts table the backend
 * actually holds. Falls back to 0 when no gift table is readable yet.
 */
export async function fetchBillRaised(billId: string): Promise<number> {
  if (!backend || !billId) return 0;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anyDb = backend as any;
  for (const table of ["donations", "contributions", "payments"]) {
    const { data, error } = await anyDb.from(table).select("*").limit(2000);
    if (error || !Array.isArray(data)) continue;
    let total = 0;
    for (const raw of data as Row[]) {
      const rowBillId = firstText(raw, ["bill_id", "billId"]);
      if (rowBillId !== billId) continue;
      if (!isCountableGift(raw)) continue;
      const amount = firstNumber(raw, ["amount", "total_amount", "amount_paid", "value"]) ?? 0;
      if (amount > 0) total += amount;
    }
    return total;
  }
  return 0;
}

/** Donations recorded against a bill, newest first. */
export async function fetchBillDonations(billId: string): Promise<Donation[]> {
  if (!backend || !billId) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anyDb = backend as any;
  for (const table of ["donations", "contributions"]) {
    const { data, error } = await anyDb.from(table).select("*").limit(2000);
    if (error || !Array.isArray(data)) continue;
    const rows = (data as Row[])
      .filter((raw) => firstText(raw, ["bill_id", "billId"]) === billId)
      .map<Donation>((raw) => ({
        id: firstText(raw, ["id"]) ?? "",
        billId,
        amount: firstNumber(raw, ["amount", "total_amount", "amount_paid", "value"]) ?? 0,
        donorId: firstText(raw, ["user_id", "donor_id", "contributor_id", "supporter_id"]),
        donorName: firstText(raw, ["donor_name", "contributor_name", "supporter_name", "display_name", "name"]),
        status: firstText(raw, ["status", "payment_status", "state"]),
        createdAt: firstText(raw, ["created_at", "paid_at", "createdAt"]),
      }));
    return rows.sort((a, b) => (b.createdAt ?? "").localeCompare(a.createdAt ?? ""));
  }
  return [];
}

const AMOUNT_KEYS = ["amount", "total_amount", "amount_paid", "value"];
const DONOR_KEYS = ["user_id", "donor_id", "contributor_id", "supporter_id", "profile_id", "backer_id"];
const NAME_KEYS = ["donor_name", "contributor_name", "supporter_name", "display_name", "name", "full_name"];

/** Read every gift row we can see, using the first readable gift table. */
async function loadGiftRows(): Promise<Row[]> {
  if (!backend) return [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const anyDb = backend as any;
  let fallback: Row[] = [];
  for (const table of ["contributions", "donations", "payments"]) {
    const { data, error } = await anyDb.from(table).select("*").limit(5000);
    if (error || !Array.isArray(data)) continue;
    if (data.length > 0) return data as Row[];
    fallback = data as Row[];
  }
  return fallback;
}

/** Resolve display names for donors whose gift rows only carry a user id. */
async function loadProfileNames(ids: string[]): Promise<Map<string, string>> {
  const names = new Map<string, string>();
  if (!backend || ids.length === 0) return names;
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const anyDb = backend as any;
    const { data, error } = await anyDb.from("profiles").select("*").in("id", ids);
    if (error || !Array.isArray(data)) return names;
    for (const row of data as Row[]) {
      const id = firstText(row, ["id"]);
      const name = firstText(row, ["display_name", "full_name", "name", "username"]);
      if (id && name) names.set(id, name);
    }
  } catch {
    // Names are a nice-to-have: a missing profile never blocks the ranking.
  }
  return names;
}

/**
 * Top givers by total settled amount, highest first — the same aggregation
 * and ordering the website's leaderboard uses.
 */
export async function fetchTopGivers(limit = 100): Promise<LeaderboardEntry[]> {
  if (!backend) return [];
  if (limit <= 0) return [];
  const rows = await loadGiftRows();
  if (rows.length === 0) {
    // A readable but empty gift table is not an error; surface real failures.
    return [];
  }

  const totals = new Map<string, { name: string | null; total: number; gifts: number }>();
  rows.forEach((row, index) => {
    if (!isCountableGift(row)) return;
    const amount = firstNumber(row, AMOUNT_KEYS) ?? 0;
    if (!(amount > 0)) return;
    const donorId = firstText(row, DONOR_KEYS);
    const key = donorId ?? `anonymous:${firstText(row, ["id"]) ?? index}`;
    const name = firstText(row, NAME_KEYS);
    const current = totals.get(key);
    if (current) {
      current.total += amount;
      current.gifts += 1;
      if (!current.name && name) current.name = name;
    } else {
      totals.set(key, { name, total: amount, gifts: 1 });
    }
  });

  const idsNeedingNames = [...totals.entries()]
    .filter(([key, value]) => !value.name && !key.startsWith("anonymous:"))
    .map(([key]) => key);
  const profileNames = await loadProfileNames(idsNeedingNames);

  return [...totals.entries()]
    .map(([donorId, value]) => ({
      donorId,
      name: value.name ?? profileNames.get(donorId) ?? "Anonymous giver",
      total: value.total,
      gifts: value.gifts,
    }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

/** Lowercase status for display badges. */
export { normalizeStatus };
