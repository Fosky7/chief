/**
 * Sample bills shown on the discover deck only as an illustrative fallback
 * (for example while the live catalogue is unreachable).
 *
 * Every entry is a built-in demo card, never a real database record: each one
 * carries `isExample: true` and every id is prefixed with `sample-`, so the UI
 * can label them clearly and a visitor can never mistake them for real people
 * to donate to. All amounts are in naira and are >= ₦1,000 so they always
 * render with a thousands separator.
 */
export type SampleBill = {
  id: string;
  title: string;
  description: string;
  category: string;
  city: string;
  goal: number;
  raised: number;
  image: string;
  /** Always true - these are built-in example cards, not live bills. */
  isExample: true;
};

/** Visible label used wherever example bills are rendered. */
export const EXAMPLE_BILLS_NOTICE =
  'Example bills, shown for illustration only - these are not real people to donate to.';

/** Short badge text for an individual example bill card. */
export const EXAMPLE_BILL_BADGE = 'Example';

export const sampleBills: SampleBill[] = [
  {
    id: "sample-ada-school-fees",
    title: "Ada's final-year school fees",
    description: "Ada is one semester away from her nursing degree at UNN. Help her clear her final fees.",
    category: "Education",
    city: "Enugu",
    goal: 250000,
    raised: 185000,
    image: "https://images.unsplash.com/photo-1523050854058-8df90110c9f1?auto=format&fit=crop&w=800&q=70",
    isExample: true,
  },
  {
    id: "sample-baba-tunde-hospital",
    title: "Baba Tunde's hospital bill",
    description: "Baba Tunde needs to settle his surgery bill at UCH Ibadan before discharge.",
    category: "Health",
    city: "Ibadan",
    goal: 600000,
    raised: 420000,
    image: "https://images.unsplash.com/photo-1519494026892-80bbd2d6fd0d?auto=format&fit=crop&w=800&q=70",
    isExample: true,
  },
  {
    id: "sample-lagos-rent",
    title: "Rent for a single mum of three",
    description: "Chioma's annual rent is due next month. Help keep her family in their home in Yaba.",
    category: "Housing",
    city: "Lagos",
    goal: 350000,
    raised: 90000,
    image: "https://images.unsplash.com/photo-1560448204-e02f11c3d0e2?auto=format&fit=crop&w=800&q=70",
    isExample: true,
  },
  {
    id: "sample-abuja-electricity",
    title: "Electricity arrears for a home clinic",
    description: "Nurse Fatima runs a small home clinic in Kubwa. Her prepaid meter has been cut off over arrears.",
    category: "Utilities",
    city: "Abuja",
    goal: 120000,
    raised: 45000,
    image: "https://images.unsplash.com/photo-1473341304170-971dccb5ac1e?auto=format&fit=crop&w=800&q=70",
    isExample: true,
  },
  {
    id: "sample-ph-waec",
    title: "WAEC registration for twins",
    description: "Twins Ebuka and Ebube need their WAEC registration paid before the deadline.",
    category: "Education",
    city: "Port Harcourt",
    goal: 80000,
    raised: 12500,
    image: "https://images.unsplash.com/photo-1427504494785-3a9ca7044f45?auto=format&fit=crop&w=800&q=70",
    isExample: true,
  },
];

/**
 * Older links and cards were published before the `sample-` id prefix was
 * introduced, so a few slugs point at the same example bill under a different
 * name. They are mapped onto the canonical id instead of rendering as a
 * missing bill.
 */
const LEGACY_SAMPLE_IDS: Record<string, string> = {
  'ada-school-fees': 'sample-ada-school-fees',
  'baba-tunde-hospital': 'sample-baba-tunde-hospital',
  'single-mum-rent': 'sample-lagos-rent',
  'abuja-electricity': 'sample-abuja-electricity',
  'ph-waec': 'sample-ph-waec',
};

/**
 * Normalises any example-bill id (canonical, legacy slug or unprefixed) to the
 * canonical `sample-…` form. Unknown ids keep their `sample-` prefix behaviour
 * so the caller can still decide they do not exist.
 */
export function normalizeSampleBillId(id: string): string {
  const raw = id.trim();
  if (!raw) return raw;
  const alias = LEGACY_SAMPLE_IDS[raw] ?? LEGACY_SAMPLE_IDS[raw.replace(/^sample-/, '')];
  if (alias) return alias;
  return raw.startsWith('sample-') ? raw : `sample-${raw}`;
}

/** Looks an example bill up by canonical or legacy id. */
export function getSampleBill(id: string): SampleBill | undefined {
  const direct = sampleBills.find((b) => b.id === id);
  if (direct) return direct;
  const normalized = normalizeSampleBillId(id);
  return sampleBills.find((b) => b.id === normalized);
}

/**
 * True when an id belongs to the built-in example set (never a live record).
 * Legacy, unprefixed example ids count too, otherwise an old link would be
 * treated as a real database record and fail to load.
 */
export function isSampleBillId(id: string): boolean {
  return getSampleBill(id) !== undefined;
}

export default sampleBills;
