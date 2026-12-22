/**
 * Domain types shared by Chief's phone screens. They mirror the website's
 * shapes so both apps read the same backend rows and format them the same way.
 */

export const BILL_CATEGORIES = ["Education", "Health", "Housing", "Utilities"] as const;
export type BillCategory = (typeof BILL_CATEGORIES)[number];

export type BillStatus = "pending" | "approved" | "rejected" | "funded" | "paid";

/**
 * Proof-file allowance, copied from the website's shared rule (`src/types/index.ts`)
 * so both apps state and enforce the same limits: up to three files of at
 * most 5 MB each, each a photo or a PDF.
 */
export const MAX_PROOF_FILES = 3;
export const MAX_PROOF_BYTES = 5 * 1024 * 1024;
export const PROOF_ACCEPT = "image/*,application/pdf";
export const PROOF_ALLOWANCE_HINT = "Up to 3 files, 5 MB each (photo or PDF).";

/** Storage bucket that holds private bill proof evidence. */
export const BILL_PROOFS_BUCKET = "bill-proofs";

/** Accepted proof MIME types (photo or PDF, matching `PROOF_ACCEPT`). */
export function isAcceptedProofType(type: string | null | undefined): boolean {
  const t = (type ?? "").trim().toLowerCase();
  if (!t) return false;
  return t.startsWith("image/") || t === "application/pdf";
}

/** True when the MIME type is a photo (image/*). */
export function isImageProofType(type: string | null | undefined): boolean {
  return (type ?? "").trim().toLowerCase().startsWith("image/");
}

/** Human-readable byte size, e.g. 2048 -> "2.0 KB". */
export function formatFileSize(bytes: number): string {
  const value = Number.isFinite(bytes) && bytes > 0 ? bytes : 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}

/** Minimal shape of a picked proof file used for validation. */
export interface ProofCandidate {
  name: string;
  size: number;
  type?: string | null;
}

/**
 * Central proof-file check, matching the website's `proofSelectionError`:
 * at most three files, each 5 MB or smaller, each a photo or PDF. Returns a
 * user-facing message when the selection breaks the allowance, else null.
 */
export function proofSelectionError(files: ProofCandidate[]): string | null {
  if (files.length === 0) return "Proof of bill is required";
  if (files.length > MAX_PROOF_FILES) {
    return `You can attach up to ${MAX_PROOF_FILES} proof files. Remove one to continue.`;
  }
  const oversized = files.find((file) => file.size > MAX_PROOF_BYTES);
  if (oversized) {
    return `${oversized.name} is ${formatFileSize(oversized.size)} — each file must be 5 MB or smaller.`;
  }
  const wrongType = files.find((file) => !isAcceptedProofType(file.type));
  if (wrongType) {
    return `${wrongType.name} is not a photo or PDF. Attach an image or a PDF file.`;
  }
  return null;
}

/** One proof file reference as stored on a bill (mirrors the website). */
export interface ProofFileRef {
  url: string;
  name: string;
  size: number;
  type: string;
  /** Storage object path inside the private `bill-proofs` bucket, when known. */
  path?: string;
}

/**
 * Reads the stored proof files of a bill. Older bills saved a single
 * `proof_url`, so that value is read as a one-item list. Never throws.
 */
export function normalizeProofFiles(value: unknown): ProofFileRef[] {
  const fromEntry = (entry: unknown): ProofFileRef | null => {
    if (typeof entry === "string") {
      const url = entry.trim();
      if (!url) return null;
      return { url, name: url.split("/").pop() || "Proof file", size: 0, type: "" };
    }
    if (entry && typeof entry === "object") {
      const record = entry as Record<string, unknown>;
      const url = typeof record.url === "string" ? record.url.trim() : "";
      const path = typeof record.path === "string" && record.path.trim() ? record.path.trim() : undefined;
      if (!url && !path) return null;
      const name =
        typeof record.name === "string" && record.name.trim()
          ? record.name.trim()
          : (path || url).split("/").pop() || "Proof file";
      const size = Number(record.size);
      const type = typeof record.type === "string" ? record.type : "";
      return { url, name, size: Number.isFinite(size) ? size : 0, type, ...(path ? { path } : {}) };
    }
    return null;
  };

  const list: unknown[] = Array.isArray(value) ? value : value ? [value] : [];
  return list
    .map(fromEntry)
    .filter((file): file is ProofFileRef => file !== null)
    .slice(0, MAX_PROOF_FILES);
}

/** True when a bill carries any private proof evidence. */
export function hasProofFiles(files: ProofFileRef[] | null | undefined): boolean {
  return Array.isArray(files) && files.length > 0;
}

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
  /** Legacy single proof reference (may be a storage path or a URL). */
  proofUrl: string;
  /** All stored proof references, read from `proof_files` / `proof_path` / `proof_url`. */
  proofPath: string;
  proofFiles: ProofFileRef[];
  /** Real cover image for the bill banner, when the row has one. */
  imageUrl: string | null;
  city: string;
  requesterName: string | null;
  donorCount: number | null;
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
  const proofUrl = firstText(row, ["proof_url", "proof_path", "proof_image_url"]) ?? "";
  const proofPath = firstText(row, ["proof_path", "proof_url", "proof_image_url"]) ?? proofUrl;
  const proofFiles = normalizeProofFiles(
    row.proof_files ?? firstText(row, ["proof_files", "proof_path", "proof_url", "proof_image_url"]) ?? null,
  );
  const donorCountRaw = firstNumber(row, ["donor_count", "donors_count", "donations_count"]);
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
    proofUrl,
    proofPath,
    proofFiles,
    imageUrl: firstText(row, ["image_url", "image", "photo_url", "cover_url"]),
    city: firstText(row, ["city", "location", "state"]) ?? "",
    requesterName: firstText(row, ["requester_name", "submitted_by_name", "requesterName"]),
    donorCount: donorCountRaw !== null && donorCountRaw >= 0 ? Math.round(donorCountRaw) : null,
    status,
    ownerId: firstText(row, ["user_id", "owner_id", "requester_id", "created_by"]),
    createdAt: firstText(row, ["created_at", "submitted_at"]),
  };
}

/** Everything the glossy Chief Violet bill banner renders, derived from a bill. */
export interface BillBannerModel {
  imageUrl: string | null;
  category: string;
  status: string;
  title: string;
  /** Funding progress as a whole percentage (0–100). */
  percent: number;
  goal: number;
  raised: number;
}

/** Builds the banner contract from a bill row without inventing any values. */
export function billBannerModel(bill: Bill): BillBannerModel {
  const goal = bill.goalAmount > 0 ? bill.goalAmount : bill.amount;
  const cover = (bill.imageUrl ?? "").trim();
  return {
    imageUrl: cover.length > 0 ? cover : null,
    category: bill.category,
    status: bill.status,
    title: bill.title,
    percent: progressPercent(bill.raised, goal),
    goal,
    raised: bill.raised,
  };
}

/* ------------------------------------------------------------------ */
/* Bill submission validation — copied from the website's own rules     */
/* (src/services/bills.ts validateBill + src/components/               */
/*  BillSubmissionForm.tsx validate) so both apps reject the same       */
/*  input with the same words.                                          */
/* ------------------------------------------------------------------ */

/**
 * Raw values collected by the phone's Create-a-bill screen. Proofs are the
 * picked files awaiting upload — never published URLs.
 */
export interface NewBillInput {
  title: string;
  story: string;
  category: string;
  billerName: string;
  /** Amount in whole naira as typed or already parsed. */
  amount: number | string;
  /** ISO date string (yyyy-mm-dd). */
  dueDate: string;
  /** Selected proof files (up to three, 5 MB each, photo or PDF). */
  proofs?: ProofCandidate[];
}

export type NewBillField = keyof NewBillInput;

/** Field-keyed validation messages; `proof` covers the whole proof section. */
export type NewBillErrors = Partial<Record<NewBillField | "proof", string>>;

/**
 * Validates a bill the way the website does: every field required, an amount
 * above ₦0, a due date, and at least one proof file that obeys the shared
 * allowance (max three files, 5 MB each, photo or PDF).
 */
export function validateNewBill(input: NewBillInput): NewBillErrors {
  const errors: NewBillErrors = {};
  if (!input.title?.trim()) errors.title = "Title is required";
  if (!input.story?.trim()) errors.story = "Story is required";
  if (!input.category?.trim()) errors.category = "Category is required";
  if (!input.billerName?.trim()) errors.billerName = "Biller name is required";
  const amount = parseNairaAmount(input.amount);
  if (!Number.isFinite(amount) || amount <= 0) errors.amount = "Enter an amount greater than ₦0";
  if (!input.dueDate || !input.dueDate.trim()) errors.dueDate = "Due date is required";
  const files = input.proofs ?? [];
  if (files.length === 0) {
    errors.proof = "Proof of bill is required";
  } else {
    const problem = proofSelectionError(files);
    if (problem) errors.proof = problem;
  }
  return errors;
}

/** A short-lived, authorized link to one private proof object. */
export interface SignedProofLink {
  /** Storage object path inside the private `bill-proofs` bucket. */
  path: string;
  /** Signed URL that expires; never a public bucket URL. */
  url: string;
  /** Seconds until `url` stops working. */
  expiresIn: number;
}

/** Why a proof section could not show its evidence, when it could not. */
export type ProofLoadState =
  | { kind: "empty" }
  | { kind: "denied"; message: string }
  | { kind: "error"; message: string }
  | { kind: "ready"; items: ProofFileRef[] };
