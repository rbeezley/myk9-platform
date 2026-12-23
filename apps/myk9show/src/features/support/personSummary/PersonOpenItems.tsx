/**
 * MYK9-2399: the two things a caller most often means by "my entry is missing" that the entries
 * section cannot show: a place still on a waitlist, and a cart that was never paid. Summaries
 * only, like the rest of the person summary; nothing here edits.
 */
import { Link } from 'react-router-dom';
import { formatCurrency } from '@/lib/utils';
import { formatShortDate } from '@/lib/format/dates';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { SummarySection } from './SummarySection';
import { OPEN_ITEMS_CAP, cartState, usePersonOpenItems } from './usePersonOpenItems';

const LIST = 'space-y-1 text-sm';
const MUTED = 'text-muted-foreground';
const PREVIEW = 5;

function moreLine(total: number, noun: string) {
  if (total <= PREVIEW) return null;
  const extra = total >= OPEN_ITEMS_CAP ? `${OPEN_ITEMS_CAP - PREVIEW}+` : total - PREVIEW;
  return <li className={MUTED}>{`and ${extra} more ${noun}`}</li>;
}

interface PersonOpenItemsProps {
  personId: string;
  /** The summary's dog list; undefined until it loads. */
  dogIds: readonly string[] | undefined;
  /** A failed dog list: these sections start from it, so they show its failure. */
  dogsError: unknown;
  onRetryDogs: () => void;
}

export function PersonOpenItems({
  personId,
  dogIds,
  dogsError,
  onRetryDogs,
}: PersonOpenItemsProps) {
  const items = usePersonOpenItems(personId, dogIds);
  const noAccount = items.data?.hasAccount === false;
  const blocked = !!dogsError;
  const isPending = items.isPending && !blocked;
  const error = items.error ?? (blocked ? dogsError : null);
  const retry = () => void (blocked ? onRetryDogs() : items.refetch());

  return (
    <>
      <SummarySection title="Waitlist places" isPending={isPending} error={error} onRetry={retry}>
        {items.data && items.data.waitlist.length === 0 && (
          <p className={`text-sm ${MUTED}`}>Not waiting on any class.</p>
        )}
        {items.data && items.data.waitlist.length > 0 && (
          <ul className={LIST}>
            {items.data.waitlist.slice(0, PREVIEW).map(place => (
              <li key={place.id} className="flex flex-wrap items-baseline justify-between gap-2">
                <span>
                  {place.dogName} · {place.className}
                  <span className={MUTED}>
                    {' '}
                    · {place.showName}
                    {place.trialDate && ` · ${formatShortDate(place.trialDate)}`} ·{' '}
                  </span>
                  {place.status === 'offered'
                    ? `offered a spot${
                        place.offerExpiresAt
                          ? `, answer by ${formatShortDate(place.offerExpiresAt)}`
                          : ''
                      }`
                    : `waiting${place.position ? `, number ${place.position}` : ''}`}
                </span>
                {place.showId && (
                  <Link
                    to={getEntryManagementHref({ showId: place.showId, tab: 'waitlist' })}
                    className="text-primary hover:underline"
                  >
                    Open waitlist
                  </Link>
                )}
              </li>
            ))}
            {moreLine(items.data.waitlist.length, 'places')}
          </ul>
        )}
      </SummarySection>

      <SummarySection
        title="Unpaid carts"
        isPending={isPending}
        error={error}
        onRetry={retry}
        notice={noAccount ? 'No sign-in account, so no carts.' : undefined}
      >
        {items.data && items.data.carts.length === 0 && (
          <p className={`text-sm ${MUTED}`}>No unpaid carts.</p>
        )}
        {items.data && items.data.carts.length > 0 && (
          <ul className={LIST}>
            {items.data.carts.slice(0, PREVIEW).map(cart => (
              <li key={cart.id}>
                {cart.showName}
                <span className={MUTED}>
                  {' '}
                  · {cart.itemCount} {cart.itemCount === 1 ? 'entry' : 'entries'} ·{' '}
                  {formatCurrency(cart.totalCents / 100)} · last changed{' '}
                  {formatShortDate(cart.updatedAt)} ·{' '}
                </span>
                {cartState(cart)}
              </li>
            ))}
            {moreLine(items.data.carts.length, 'carts')}
          </ul>
        )}
      </SummarySection>
    </>
  );
}
