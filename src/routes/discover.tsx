import { useEffect, useState } from 'react';
import { Link, createFileRoute } from '@tanstack/react-router';
import { Loader2 } from 'lucide-react';
import { EmptyState } from '@/components/EmptyState';
import { LoadingState } from '@/components/LoadingState';
import { SwipeCard } from '@/components/SwipeCard';
import { DonateSheet } from '@/components/DonateSheet';
import { EXAMPLE_BILL_BADGE, EXAMPLE_BILLS_NOTICE, sampleBills } from '@/lib/sampleBills';
import { useApprovedBills } from '@/hooks/useApprovedBills';
import { startCheckout } from '@/services/payments';

export const Route = createFileRoute('/discover')({
  head: () => ({
    meta: [
      { title: 'Discover verified bills — Chief' },
      {
        name: 'description',
        content:
          'Swipe through verified rent, school fees and hospital bills from real people and fund the ones that move you.',
      },
    ],
  }),
  component: DiscoverPage,
});

/** A bill as rendered by the donor deck. */
type DiscoverBill = {
  id: string;
  title: string;
  description: string | null;
  category: string;
  city: string;
  raised: number;
  goal: number;
  imageUrl: string | null;
  /** True only for the built-in example cards, never for a live database row. */
  isExample: boolean;
};

const EMPTY_DECK_TITLE = "You've seen every bill";

/** Copy describing a genuinely empty live catalogue - never a failure. */
const EMPTY_CATALOGUE_TITLE = 'No bills yet';
const EMPTY_CATALOGUE_DESCRIPTION =
  'There are no verified bills waiting for funding right now, so you’ve seen every bill in the catalogue. Check back soon — new bills appear here as they pass review.';

const UNAVAILABLE_MESSAGE = 'Showing saved bills — the live catalogue is temporarily unavailable.';

const EXAMPLE_DONATE_NOTICE =
  'These cards are examples only, so there is nothing to donate to right now.';

const primaryButtonClass =
  'bg-brand-gradient inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold text-primary-foreground shadow-elegant transition-transform duration-200 hover:-translate-y-0.5 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/30 disabled:cursor-not-allowed disabled:opacity-60';

const secondaryButtonClass =
  'inline-flex items-center justify-center gap-2 rounded-full border border-border/70 bg-card px-6 py-3 text-sm font-semibold text-foreground transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60';

/** Built-in example cards, used only while loading or after a failed read. */
const EXAMPLE_DECK: DiscoverBill[] = sampleBills.map((bill) => ({
  id: bill.id,
  title: bill.title,
  description: bill.description,
  category: bill.category,
  city: bill.city,
  raised: bill.raised,
  goal: bill.goal,
  imageUrl: bill.image,
  isExample: true,
}));

function DiscoverPage() {
  const { bills, status, retry } = useApprovedBills();
  const [index, setIndex] = useState(0);
  const [donateOpen, setDonateOpen] = useState(false);
  const [exampleNotice, setExampleNotice] = useState<string | null>(null);
  /** Sticky flag: once the live read failed, the banner stays until it succeeds. */
  const [everFailed, setEverFailed] = useState(false);

  const isLoading = status === 'loading';
  const isError = status === 'error';
  const isEmptyCatalogue = status === 'empty';
  const isRetrying = isLoading && everFailed;

  useEffect(() => {
    if (isError) setEverFailed(true);
    else if (status === 'ready' || status === 'empty') setEverFailed(false);
  }, [isError, status]);

  const liveDeck: DiscoverBill[] = bills.map((bill) => ({
    id: bill.id,
    title: bill.title,
    description: bill.description || null,
    category: bill.category || 'Bill',
    city: bill.city || 'Nigeria',
    raised: bill.raised,
    goal: bill.goal,
    imageUrl: bill.image ?? null,
    isExample: Boolean(bill.isExample),
  }));

  const showingExamples = liveDeck.length === 0;
  const deck = showingExamples ? EXAMPLE_DECK : liveDeck;

  // The deck starts over whenever its source changes (examples -> live etc).
  const deckKey = showingExamples ? 'examples' : (deck[0]?.id ?? 'live');
  useEffect(() => {
    setIndex(0);
    setExampleNotice(null);
  }, [deckKey]);

  const current = isEmptyCatalogue ? null : (deck[index] ?? null);
  const remaining = Math.max(deck.length - index, 0);
  const showBanner = everFailed && (isError || isLoading);
  const showInitialLoading = isLoading && !everFailed;

  function skip() {
    setExampleNotice(null);
    setIndex((value) => Math.min(value + 1, deck.length));
  }

  /**
   * Opens the "Choose an amount" sheet for every card — including the built-in
   * example cards shown while the live catalogue is loading or unavailable.
   * Example cards carry the "examples only" notice inside the sheet, and their
   * `onPay` never starts a real Paystack checkout, so opening the sheet can
   * never turn an illustration into a live payment.
   */
  function donate() {
    if (!current) return;
    setExampleNotice(null);
    setDonateOpen(true);
  }

  function startOver() {
    setIndex(0);
  }

  function handleRetry() {
    setIndex(0);
    setExampleNotice(null);
    void retry();
  }

  return (
    <div className='relative isolate'>
      <div className='mx-auto max-w-3xl px-4 pb-20 pt-10 sm:pt-14'>
        <section
          aria-label='Discover bills introduction'
          className='mb-8 flex flex-wrap items-end justify-between gap-4'
        >
          <div className='max-w-xl'>
            <p className='text-brand-gradient text-xs font-bold uppercase tracking-[0.18em]'>Swipe to help</p>
            {/* Static heading text: this <h1> is part of the route component
                itself — it is not wrapped in ProtectedRoute, does not read
                useAuth(), and sits ABOVE every bill loading/empty/error state
                below — so it is committed in the very first paint and is never
                swapped for a placeholder while bills load. */}
            <h1
              data-testid='discover-heading'
              data-kross-first-paint='static'
              className='mt-2 animate-none text-4xl font-semibold tracking-tight text-foreground sm:text-5xl'
            >
              Discover bills
            </h1>
            <p className='mt-3 text-sm leading-relaxed text-muted-foreground'>
              Every bill here has been checked by our team. Help the ones that move you, or skip to the
              next one.
            </p>
          </div>
          <Link to='/bills/new' className={secondaryButtonClass}>
            Post a bill
          </Link>
        </section>

        {showInitialLoading ? (
          <LoadingState
            testId='discover-loading'
            label='Loading bills'
            description='Fetching the latest verified bills for the deck.'
            compact
            className='mb-5 rounded-2xl border border-border/70 bg-muted/40 px-4 py-3'
          />
        ) : null}

        {showBanner ? (
          <div
            role='status'
            data-testid='discover-notice'
            className='mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/70 bg-muted/60 px-4 py-3 text-sm text-muted-foreground'
          >
            <span>{UNAVAILABLE_MESSAGE}</span>
            <button
              type='button'
              data-testid='discover-retry'
              onClick={handleRetry}
              disabled={isRetrying}
              aria-busy={isRetrying}
              className='inline-flex items-center justify-center gap-2 rounded-full border border-border/70 bg-card px-4 py-1.5 text-xs font-semibold text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-60'
            >
              {isRetrying ? (
                <Loader2 aria-hidden='true' className='h-3.5 w-3.5 animate-spin motion-reduce:animate-none' />
              ) : null}
              Try again
            </button>
          </div>
        ) : null}

        {isEmptyCatalogue ? (
          <EmptyState
            testId='discover-empty'
            title={EMPTY_CATALOGUE_TITLE}
            description={EMPTY_CATALOGUE_DESCRIPTION}
            action={
              <Link to='/bills/new' className={primaryButtonClass}>
                Post a bill
              </Link>
            }
          />
        ) : null}

        {current ? (
          <section data-testid='discover-deck' aria-label='Bill deck' className='space-y-5'>
            {current.isExample ? (
              <p
                data-testid='discover-example-notice'
                className='rounded-2xl border border-dashed border-border/70 bg-muted/50 px-4 py-2.5 text-xs font-semibold leading-relaxed text-muted-foreground'
              >
                <span className='mr-2 inline-flex items-center rounded-full bg-card px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-foreground'>
                  {EXAMPLE_BILL_BADGE}
                </span>
                {EXAMPLE_BILLS_NOTICE}
              </p>
            ) : null}

            <SwipeCard bill={current} onDonate={donate} onSkip={skip} />

            {exampleNotice ? (
              <p role='status' className='rounded-xl bg-muted/70 px-4 py-2 text-center text-xs font-medium text-muted-foreground'>
                {exampleNotice}
              </p>
            ) : null}

            <p className='text-center text-xs font-medium uppercase tracking-wider text-muted-foreground'>
              {remaining} of {deck.length} bills left
            </p>
          </section>
        ) : null}

        {!isEmptyCatalogue && !current ? (
          <EmptyState
            testId='discover-empty'
            title={EMPTY_DECK_TITLE}
            description='That is every verified bill for now. Check back soon — new bills are added as they pass review.'
            action={
              <button type='button' onClick={startOver} className={primaryButtonClass}>
                Start over
              </button>
            }
          />
        ) : null}
      </div>

      {donateOpen && current ? (
        <DonateSheet
          open={donateOpen}
          onClose={() => setDonateOpen(false)}
          billTitle={current.title}
          remaining={Math.max(current.goal - current.raised, 0)}
          notice={current.isExample ? EXAMPLE_DONATE_NOTICE : null}
          onPay={async (amount) => {
            // Built-in example cards are illustrations, never database records,
            // so choosing an amount must never start a real Paystack checkout.
            if (current.isExample) {
              throw new Error(EXAMPLE_DONATE_NOTICE);
            }
            await startCheckout({ billId: current.id, amount });
          }}
        />
      ) : null}
    </div>
  );
}
