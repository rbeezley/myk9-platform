import { ArrowRight, MessageSquareText } from 'lucide-react';
import { entryFormDogLabels, summarizeDogLabels } from './entryFormDogLabels';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { cn } from '@/lib/utils';
import { useElementWidth } from '@/hooks/useElementWidth';
import { useMediaQuery } from '@/hooks/useMediaQuery';
import { PaymentStatus } from '@/types/show-registration-types';
import {
  entryManagementPaymentLabel,
  resolvePaymentChannel,
} from '@/features/payments/paymentChannel';
import {
  getEntryRegistrationRowId,
  type ShowRegistrationGroup,
} from './showRegistrationProjection';
import { isExpiredOfferInReview } from '@/services/entryDisplay/classReEntry';
import { isExpiredWaitlistOfferEntry } from '@/services/entryDisplay/entryDisplaySelectors';
import { getRegistrationReviewLabel } from './reviewStateLabels';
import {
  AMOUNT_NOT_AVAILABLE,
  formBalanceLine,
  formMoneyCovered,
  formMoneyUnknown,
  formPaidParts,
} from './enrollmentPayment';
import { EntryFormTrialClasses } from './EntryFormTrialClasses';
import type { EntryQueueEmptyCopy } from './entryQueueEmptyState';

/**
 * Below this measured width (px) the queue stacks each registration into a
 * card instead of the multi-column grid.
 *
 * 640px (MYK9-1898): the review column floors at its labels' width, so below
 * this the exhibitor and dog-name cells would be cut to a few characters. With
 * the form panel open the column is about 530px at a 1200px window and 590px
 * at 1280px, and those widths read better stacked; 1440px (about 670px) keeps
 * the grid. Narrow tablet columns (~408px beside the manager sidebar at 768px)
 * stack as before.
 */
export const ENTRY_QUEUE_STACKED_MAX_WIDTH = 640;

/**
 * Shared by the header and every row so the two can never drift apart. The exhibitor and entries
 * tracks floor at 0 and their cells truncate, so the grid compresses to fit its column instead of
 * overflowing a `overflow-hidden` ancestor and putting the row's action out of reach (MYK9-57).
 *
 * The review track is the exception: it floors at the width of its own labels, because "Needs
 * review" is the one word the list exists to make obvious (MYK9-1594) and it read "Needs revi…"
 * beside the open form panel (MYK9-1898). 9.5rem holds the longest one-line label ("Missing
 * information") and the "Review / payment" heading, and still leaves room for the row's action at
 * the queue's narrowest grid width (`ENTRY_QUEUE_STACKED_MAX_WIDTH`). Its cells wrap rather than
 * truncate, so a label that ever outgrows the floor takes a second line instead of losing words.
 */
const QUEUE_GRID_COLUMNS =
  'grid-cols-[2.75rem_minmax(0,1.15fr)_minmax(0,.7fr)_minmax(9.5rem,.7fr)_auto]';

interface EntryRegistrationQueueProps {
  groups: ShowRegistrationGroup[];
  focusedKey: string | null;
  selectedKeys: ReadonlySet<string>;
  allSelected: boolean;
  partiallySelected: boolean;
  onFocus: (group: ShowRegistrationGroup) => void;
  onToggle: (group: ShowRegistrationGroup) => void;
  onToggleAll: () => void;
  rangeStart: number;
  rangeEnd: number;
  total: number;
  /**
   * The show has no registrations at all, as opposed to none matching the
   * current queue/scope/search. Without the distinction the empty state sent
   * the secretary hunting through filters that were never the cause.
   */
  showHasNoRegistrations?: boolean;
  /** What to say when no form is listed; derived by `describeEmptyEntryQueue`. */
  emptyCopy?: EntryQueueEmptyCopy;
  pageIndex: number;
  pageCount: number;
  onPageChange: (pageIndex: number) => void;
}

function formatSubmittedAt(value: Date): string {
  return value.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

function paymentLabel(group: ShowRegistrationGroup): string {
  // Refund state outranks the channel: what matters first is that money went back.
  if (group.paymentStatus === PaymentStatus.REFUNDED) return 'Refunded';
  if (group.paymentStatus === PaymentStatus.PARTIAL_REFUND) return 'Partially refunded';
  if (group.paymentStatus === PaymentStatus.PENDING) {
    // MYK9-3189 (S1): a form whose money cannot be read (its record did not load, or a move-up's
    // root is missing) quotes no figure (MYK9-1968, MYK9-2740); an entry that is itself due still
    // says so.
    if (formMoneyUnknown(group)) {
      return group.attentionReasons.includes('payment_due') ? 'Payment due' : AMOUNT_NOT_AVAILABLE;
    }
    // MYK9-2724: the form's own money decides, whatever its entries are stamped.
    if (formMoneyCovered(group)) return 'No balance due';
    // MYK9-3905: a wait-list offer that ran out unpaid owes nothing until it is accepted
    // (`groupEntriesByEnrollment`), so a form of nothing else is not waiting on a payment.
    if (group.entries.every(entry => isExpiredWaitlistOfferEntry(entry.rawEntryStatus))) {
      return 'Nothing due';
    }
    // MYK9-3189 (S1): the same "$180 paid, $90 still due" the dashboard card and the open form say.
    return (
      formBalanceLine(group) ??
      (group.attentionReasons.includes('payment_due') ? 'Payment due' : 'Not paid yet')
    );
  }

  // MYK9-3800: card money and desk money on one form; the stored method names only one of them.
  if (formPaidParts(group)) return 'Paid online and at the desk';

  // F18: this used to read the channel off `paymentStatus` alone, so the generic
  // database status 'paid' -- which is what a mail-in cheque carries -- rendered as
  // "Paid online". The channel now comes from `payment_method` where one was
  // recorded, and says plain "Paid" where none was.
  return entryManagementPaymentLabel(
    resolvePaymentChannel({
      paymentMethod: group.paymentMethod,
      // RAW status, not `group.paymentStatus`: the latter has already been through
      // `mapPaymentStatus`, which turns 'paid' into PAID_ONLINE and would make the
      // unknown-channel case unreachable — the fix would look right and do nothing.
      paymentStatus: group.rawPaymentStatus ?? group.paymentStatus,
    })
  );
}

const reviewLabel = getRegistrationReviewLabel;

/** MYK9-3095: says on the row that the exhibitor left a note; the opened form shows it in full. */
function ExhibitorNoteMarker({ group }: { group: ShowRegistrationGroup }) {
  if (!group.exhibitorNote) return null;
  return (
    <p
      data-testid="exhibitor-note-marker"
      className="mt-0.5 inline-flex items-center gap-1 text-xs font-medium text-info"
    >
      <MessageSquareText className="h-3.5 w-3.5 shrink-0" aria-hidden />
      Note from exhibitor
    </p>
  );
}

/**
 * The review line. The list opens on every form (MYK9-1594), so a form that needs review has to
 * be told apart from an accepted one at a glance: a warning-toned pill with a dot, not just the
 * words. Payment due has its own red line beneath; missing information reads in the words.
 */
function ReviewLabel({ group }: { group: ShowRegistrationGroup }) {
  const label = reviewLabel(group);
  if (!group.attentionReasons.includes('pending_review')) {
    return <p className="font-medium">{label}</p>;
  }
  return (
    <p className="font-medium">
      <span
        data-testid="needs-review-marker"
        className="inline-flex max-w-full items-center gap-1.5 rounded-full bg-warning/15 px-2 py-0.5 ring-1 ring-inset ring-warning/50"
      >
        <span aria-hidden="true" className="h-1.5 w-1.5 shrink-0 rounded-full bg-warning" />
        <span className="min-w-0">{label}</span>
      </span>
    </p>
  );
}

/** MYK9-3801: says why a form in review holds an entry nobody paid for in time. */
function ExpiredOfferMarker({ group }: { group: ShowRegistrationGroup }) {
  if (!group.entries.some(isExpiredOfferInReview)) return null;
  return <p className="text-xs font-semibold text-warning">Waitlist offer expired</p>;
}

/**
 * The row's next action as a real control. The row itself stays a `listitem`
 * whose click is a mouse convenience — making the row a `button` would strip
 * the announced semantics from the selection checkbox nested inside it — so
 * this is the affordance keyboard and assistive-technology users reach, and it
 * carries the row id the cockpit focuses when returning from the detail panel.
 */
function RegistrationActionButton({
  group,
  onFocus,
}: {
  group: ShowRegistrationGroup;
  onFocus: (group: ShowRegistrationGroup) => void;
}) {
  return (
    <button
      type="button"
      id={getEntryRegistrationRowId(group.groupKey)}
      aria-label={`${group.recommendedAction.label} for ${group.exhibitorName}`}
      className="inline-flex min-h-11 items-center gap-1 rounded text-xs font-semibold text-primary outline-none focus-visible:ring-2 focus-visible:ring-ring"
      onClick={event => {
        event.stopPropagation();
        onFocus(group);
      }}
    >
      {group.recommendedAction.label}
      <ArrowRight className="h-3.5 w-3.5" aria-hidden />
    </button>
  );
}

export function EntryRegistrationQueue({
  groups,
  focusedKey,
  selectedKeys,
  allSelected,
  partiallySelected,
  onFocus,
  onToggle,
  onToggleAll,
  rangeStart,
  rangeEnd,
  total,
  showHasNoRegistrations = false,
  emptyCopy,
  pageIndex,
  pageCount,
  onPageChange,
}: EntryRegistrationQueueProps) {
  // The persistent manager sidebar leaves this column far narrower than the
  // viewport, so the layout follows the width the queue actually has. The
  // viewport query is only the pre-measurement fallback (first paint, SSR, and
  // environments without layout).
  const { ref, width } = useElementWidth<HTMLElement>();
  const viewportCompact = !useMediaQuery('(min-width: 768px)', true);
  const empty: EntryQueueEmptyCopy = emptyCopy ?? {
    heading: showHasNoRegistrations ? 'No entries yet' : 'No matches',
    body: showHasNoRegistrations
      ? 'Entries will appear here as exhibitors enter, or you can add one.'
      : 'No entry forms match this search or filter.',
  };
  const compact = width === null ? viewportCompact : width < ENTRY_QUEUE_STACKED_MAX_WIDTH;
  return (
    <section
      ref={ref}
      className="overflow-hidden rounded-xl border bg-card shadow-sm"
      aria-label="Entry forms"
    >
      {compact ? (
        <div className="flex items-center gap-3 border-b bg-muted/35 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-foreground/70">
          {/* A 44px square around the checkbox keeps its ::before hit area inside the
              card's overflow-hidden edge and above the first row (MYK9-643). */}
          <span className="flex min-h-11 min-w-11 shrink-0 items-center justify-center">
            <Checkbox
              className="relative before:absolute before:-inset-[15px] before:content-['']"
              aria-label="Select all on page"
              checked={allSelected}
              indeterminate={partiallySelected}
              onCheckedChange={onToggleAll}
            />
          </span>
          <span>Select all on page</span>
        </div>
      ) : (
        <div
          className={cn(
            'grid items-center gap-3 border-b bg-muted/35 px-3 py-2 text-xs font-semibold uppercase tracking-wide text-foreground/70',
            QUEUE_GRID_COLUMNS
          )}
        >
          <span className="flex min-h-11 items-center justify-center">
            <Checkbox
              className="relative before:absolute before:-inset-[15px] before:content-['']"
              aria-label="Select all entry forms on this page"
              checked={allSelected}
              indeterminate={partiallySelected}
              onCheckedChange={onToggleAll}
            />
          </span>
          <span className="truncate">Exhibitor</span>
          <span className="truncate">Entries</span>
          <span data-testid="entry-review-heading">Review / payment</span>
          <span className="text-right">Next action</span>
        </div>
      )}

      {groups.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="font-semibold">{empty.heading}</p>
          <p className="mt-1 text-sm text-muted-foreground">{empty.body}</p>
        </div>
      ) : (
        <div role="list" aria-label="Entry form work queue">
          {groups.map(group => {
            const focused = focusedKey === group.groupKey;
            const selected = selectedKeys.has(group.groupKey);
            const dogNames = entryFormDogLabels(group.entries);
            const dogSummary = summarizeDogLabels(dogNames);
            const allDogs = dogNames.join(', ');

            return (
              <div
                key={group.groupKey}
                role="listitem"
                aria-current={focused ? 'true' : undefined}
                aria-label={`${group.exhibitorName}, ${group.entryCount} ${group.entryCount === 1 ? 'Entry' : 'Entries'}, ${reviewLabel(group)}${group.entries.some(isExpiredOfferInReview) ? ', waitlist offer expired' : ''}${group.exhibitorNote ? ', note from exhibitor' : ''}, ${group.recommendedAction.label}`}
                className={cn(
                  'group cursor-pointer items-center border-b px-3 outline-none transition-colors last:border-b-0 hover:bg-muted/40 focus-within:ring-2 focus-within:ring-inset focus-within:ring-ring',
                  compact
                    ? 'flex flex-col items-stretch gap-1.5'
                    : cn('grid gap-3', QUEUE_GRID_COLUMNS),
                  'py-3',
                  focused &&
                    'relative z-[1] bg-primary/10 shadow-[inset_4px_0_0_var(--primary)] ring-1 ring-inset ring-primary/55 hover:bg-primary/10'
                )}
                onClick={() => onFocus(group)}
              >
                {compact ? (
                  <>
                    <div className="flex items-start gap-3">
                      <span
                        className="flex min-h-11 items-center justify-center"
                        onClick={event => event.stopPropagation()}
                        onKeyDown={event => event.stopPropagation()}
                      >
                        <Checkbox
                          className="relative before:absolute before:-inset-[15px] before:content-['']"
                          aria-label={`Select ${group.exhibitorName}`}
                          checked={selected}
                          onCheckedChange={() => onToggle(group)}
                        />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="font-semibold">{group.exhibitorName}</p>
                        <p className="text-xs text-muted-foreground">
                          {group.confirmationNumber ?? 'No confirmation'} ·{' '}
                          {formatSubmittedAt(group.submittedAt)}
                        </p>
                        <ExhibitorNoteMarker group={group} />
                      </div>
                    </div>

                    <p className="text-sm font-medium" title={allDogs}>
                      {dogSummary === allDogs ? (
                        dogSummary
                      ) : (
                        <>
                          <span aria-hidden="true">{dogSummary}</span>
                          <span className="sr-only">{allDogs}</span>
                        </>
                      )}{' '}
                      · {group.entryCount} {group.entryCount === 1 ? 'Entry' : 'Entries'}
                    </p>

                    <EntryFormTrialClasses entries={group.entries} truncate={false} />

                    <div data-testid="entry-review-cell" className="text-sm">
                      <ReviewLabel group={group} />
                      <ExpiredOfferMarker group={group} />
                      <p
                        className={cn(
                          'text-xs text-muted-foreground',
                          group.attentionReasons.includes('payment_due') && 'text-destructive'
                        )}
                      >
                        {paymentLabel(group)}
                      </p>
                    </div>

                    <RegistrationActionButton group={group} onFocus={onFocus} />
                  </>
                ) : (
                  <>
                    <span
                      className="flex min-h-11 items-center justify-center"
                      onClick={event => event.stopPropagation()}
                      onKeyDown={event => event.stopPropagation()}
                    >
                      <Checkbox
                        className="relative before:absolute before:-inset-[15px] before:content-['']"
                        aria-label={`Select ${group.exhibitorName}`}
                        checked={selected}
                        onCheckedChange={() => onToggle(group)}
                      />
                    </span>

                    <div className="min-w-0">
                      <p className="truncate font-semibold">{group.exhibitorName}</p>
                      <p className="truncate text-xs text-muted-foreground">
                        {group.confirmationNumber ?? 'No confirmation'} ·{' '}
                        {formatSubmittedAt(group.submittedAt)}
                      </p>
                      <ExhibitorNoteMarker group={group} />
                    </div>

                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium" title={allDogs}>
                        {dogSummary === allDogs ? (
                          dogSummary
                        ) : (
                          <>
                            <span aria-hidden="true">{dogSummary}</span>
                            <span className="sr-only">{allDogs}</span>
                          </>
                        )}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {group.entryCount}
                        {'\u00a0'}
                        {group.entryCount === 1 ? 'Entry' : 'Entries'} · {group.classCount}
                        {'\u00a0'}
                        {group.classCount === 1 ? 'Class' : 'Classes'}
                      </p>
                    </div>

                    <div data-testid="entry-review-cell" className="min-w-0 text-sm">
                      <ReviewLabel group={group} />
                      <ExpiredOfferMarker group={group} />
                      <p
                        className={cn(
                          'text-xs text-muted-foreground',
                          group.attentionReasons.includes('payment_due') && 'text-destructive'
                        )}
                      >
                        {paymentLabel(group)}
                      </p>
                    </div>

                    <div className="text-right text-sm">
                      <RegistrationActionButton group={group} onFocus={onFocus} />
                    </div>

                    <EntryFormTrialClasses
                      entries={group.entries}
                      truncate
                      className="col-span-4 col-start-2"
                    />
                  </>
                )}
              </div>
            );
          })}
        </div>
      )}

      <nav
        className="flex flex-col gap-3 border-t px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
        aria-label="Entry form pagination"
      >
        {/* Typing in search silently rewrote this line, the queue badges and
            the empty state, with nothing announced. This is the one place that
            states the result count, so it is the one that should speak. */}
        <p role="status" aria-live="polite" className="text-sm text-muted-foreground">
          Showing {rangeStart}&ndash;{rangeEnd} of {total} {total === 1 ? 'form' : 'forms'}
        </p>
        {pageCount > 1 && (
          // Wraps Next under Previous when enlarged phone text leaves no room (MYK9-3342).
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="touch"
              onClick={() => onPageChange(pageIndex - 1)}
              disabled={pageIndex === 0}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="touch"
              onClick={() => onPageChange(pageIndex + 1)}
              disabled={pageIndex >= pageCount - 1}
            >
              Next
            </Button>
          </div>
        )}
      </nav>
    </section>
  );
}
