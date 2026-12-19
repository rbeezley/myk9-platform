import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EntryStatus } from '@/types/show-registration-types';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import type { BirthDateDoor, FormChecklist, FormChecklistItem } from './formChecklist';
import { EntryFormPaymentMoreOptions } from './EntryFormPaymentMoreOptions';
import { STATUS_COMMAND_LABELS } from './reviewStateLabels';
import { getClosedShowEntryBlock } from '@/features/show-map/closedShowEntryBlock';
import { checkInAllRunsLabel } from './checkInDesk/checkInResultLines';
import { useIsShowClosedForEntries } from './ClosedShowEntryContext';
import { registrationNumberListHref, type RegistrationNumberDoor } from './registrationNumberDoor';

interface EntryFormChecklistProps {
  checklist: FormChecklist;
  onBulkStatusChange: (entryIds: string[], status: EntryStatus) => void;
  onOpenArmbandDialog: (entry: EntryManagementEntry) => void;
  /**
   * Where "Add number" goes for a held entry (MYK9-2591). Omitted, or when the dog is not loaded,
   * it is a link to the Registration number needed list. Never the Change handler sheet.
   */
  registrationNumberDoor?: ((entry: EntryManagementEntry) => RegistrationNumberDoor) | undefined;
  /** Opens the dog's edit from a "no date of birth" item (MYK9-2648). Omitted, the item has no button. */
  birthDateDoor?: BirthDateDoor | undefined;
  /** "Check in all" on a show day; omitted, a check-in item renders without its button. */
  onCheckInAll?: ((entryIds: string[]) => void) | undefined;
  /** True while any of the form's check-in writes is in flight. */
  checkInBusy?: boolean | undefined;
  /** Show-day eligibility is not known (schedule loading or failed): never claim "All set". */
  checkInUnknown?: boolean | undefined;
  /** The same openers the Payment section's menu uses (no second implementation). */
  payment: {
    openFullPayment: (method: 'cash' | 'check') => void;
    openPartialPayment: () => void;
    askMarkPaidOnline: () => void;
  };
}

function ItemCard({
  item,
  actions,
  stacked = false,
}: {
  item: FormChecklistItem;
  actions: ReactNode;
  /**
   * MYK9-3247: the payment line stays one column at every width. Its text is an amount sentence
   * and its controls are three buttons, so a side-by-side split at a container width squeezed the
   * amounts onto five lines right at the 40rem edge. Stacked, the summary gets the full row and
   * the buttons wrap on their own line.
   */
  stacked?: boolean;
}) {
  // MYK9-2970: a line, not a box. Title left, actions right where the form pane is wide, stacked
  // under the title where it is not (container query, so an open side list counts).
  return (
    <li
      className={
        'grid grid-cols-1 gap-x-3 gap-y-1 border-t border-border/60 py-1.5 first:border-t-0 ' +
        (stacked
          ? ''
          : '[@container(min-width:40rem)]:grid-cols-[minmax(0,1fr)_auto] [@container(min-width:40rem)]:items-center')
      }
    >
      <div className="min-w-0">
        <p className="font-semibold">{item.title}</p>
        {item.detail && <p className="text-sm text-muted-foreground">{item.detail}</p>}
      </div>
      {actions && (
        <div
          className={
            'flex flex-wrap items-center gap-2' +
            (stacked ? '' : ' [@container(min-width:40rem)]:justify-end')
          }
        >
          {actions}
        </div>
      )}
    </li>
  );
}

/**
 * "To finish this form": one line per open item, each button a door to an existing dialog or
 * handler (MYK9-1600). Only the first open item's main button is filled (MYK9-2970): the form's
 * next step. With nothing open it collapses to one green line saying what was done.
 */
export function EntryFormChecklist({
  checklist,
  onBulkStatusChange,
  onOpenArmbandDialog,
  registrationNumberDoor,
  birthDateDoor,
  onCheckInAll,
  checkInBusy = false,
  checkInUnknown = false,
  payment,
}: EntryFormChecklistProps) {
  const { items, done } = checklist;
  const acceptBlock = getClosedShowEntryBlock(useIsShowClosedForEntries(), 'accept');
  // The form's next step is the first item that offers an action: an informational row, or an
  // item whose door is unavailable here, never takes the highlight from the one after it.
  const offersAction = (item: FormChecklistItem): boolean => {
    switch (item.kind) {
      case 'review':
        // A closed show disables Accept; it must not hold the highlight.
        return acceptBlock === null;
      case 'armband':
        return true;
      case 'payment':
        return item.canRecord;
      case 'registration-number':
        return (registrationNumberDoor?.(item.entry).kind ?? 'link') !== 'unavailable';
      case 'date-of-birth':
        return birthDateDoor !== undefined;
      case 'check-in':
        return onCheckInAll !== undefined;
      case 'missing-information':
        return false;
    }
  };
  const nextId = items.find(offersAction)?.id;
  const mainVariant = (id: string) => (id === nextId ? 'default' : 'outline');

  if (items.length === 0 && checkInUnknown) return null;

  if (items.length === 0) {
    return (
      <div className="flex items-center gap-2.5 px-1 py-1 text-sm text-success">
        <Check className="h-5 w-5 shrink-0" aria-hidden />
        <p>
          <strong className="font-bold">All set.</strong>
          {done.length > 0 && <> {done.join(' · ')}</>}
        </p>
      </div>
    );
  }

  return (
    <section aria-label="To finish this form">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted-foreground">
          To finish this form
        </h3>
        <span className="text-sm text-muted-foreground">{items.length} to do</span>
      </div>
      <ul className="mt-1 flex flex-col">
        {items.map(item => {
          switch (item.kind) {
            case 'review':
              return (
                <ItemCard
                  key={item.id}
                  item={item}
                  actions={
                    <>
                      <Button
                        size="sm"
                        variant={mainVariant(item.id)}
                        className="min-h-11"
                        disabled={acceptBlock !== null}
                        onClick={() => onBulkStatusChange(item.entryIds, EntryStatus.ACCEPTED)}
                      >
                        {STATUS_COMMAND_LABELS[EntryStatus.ACCEPTED]}
                      </Button>
                      {acceptBlock !== null && (
                        <span className="self-center text-sm text-muted-foreground">
                          {acceptBlock}
                        </span>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="min-h-11 text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => onBulkStatusChange(item.entryIds, EntryStatus.REJECTED)}
                      >
                        {STATUS_COMMAND_LABELS[EntryStatus.REJECTED]}
                      </Button>
                    </>
                  }
                />
              );
            case 'payment':
              return (
                <ItemCard
                  key={item.id}
                  item={item}
                  stacked
                  actions={
                    item.canRecord ? (
                      <>
                        <Button
                          size="sm"
                          variant={mainVariant(item.id)}
                          className="min-h-11"
                          onClick={() => payment.openFullPayment('cash')}
                        >
                          Record cash payment
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          className="min-h-11"
                          onClick={() => payment.openFullPayment('check')}
                        >
                          Record check payment
                        </Button>
                        <EntryFormPaymentMoreOptions
                          openPartialPayment={payment.openPartialPayment}
                          askMarkPaidOnline={payment.askMarkPaidOnline}
                        />
                      </>
                    ) : null
                  }
                />
              );
            case 'armband':
              return (
                <ItemCard
                  key={item.id}
                  item={item}
                  actions={
                    <Button
                      size="sm"
                      variant={mainVariant(item.id)}
                      className="min-h-11"
                      aria-label={`Assign armband to ${item.entry.dogName}`}
                      onClick={() => onOpenArmbandDialog(item.entry)}
                    >
                      Assign
                    </Button>
                  }
                />
              );
            case 'registration-number': {
              const door = registrationNumberDoor?.(item.entry) ?? {
                kind: 'link' as const,
                href: registrationNumberListHref(item.entry.showId),
              };
              const label = `Add registration number for ${item.entry.dogName}`;
              return (
                <ItemCard
                  key={item.id}
                  item={item}
                  actions={
                    door.kind === 'unavailable' ? (
                      <p className="max-w-56 text-sm text-muted-foreground">
                        This show&apos;s trial is not loaded on this device. Reconnect so the show
                        can load, then try again.
                      </p>
                    ) : door.kind === 'add' ? (
                      <Button
                        size="sm"
                        variant={mainVariant(item.id)}
                        className="min-h-11"
                        aria-label={label}
                        onClick={door.open}
                      >
                        Add number
                      </Button>
                    ) : (
                      <Button
                        asChild
                        size="sm"
                        variant={mainVariant(item.id)}
                        className="min-h-11"
                        aria-label={label}
                      >
                        <Link to={door.href}>Add number</Link>
                      </Button>
                    )
                  }
                />
              );
            }
            case 'date-of-birth':
              return (
                <ItemCard
                  key={item.id}
                  item={item}
                  actions={
                    birthDateDoor ? (
                      <Button
                        size="sm"
                        variant={mainVariant(item.id)}
                        className="min-h-11"
                        aria-label={`Add date of birth for ${item.entry.dogName}`}
                        onClick={() => birthDateDoor.open(item.entry.dogId)}
                      >
                        Add
                      </Button>
                    ) : null
                  }
                />
              );
            case 'check-in':
              return (
                <ItemCard
                  key={item.id}
                  item={item}
                  actions={
                    onCheckInAll ? (
                      <Button
                        size="sm"
                        variant={mainVariant(item.id)}
                        className="min-h-11"
                        disabled={checkInBusy}
                        onClick={() => onCheckInAll(item.entryIds)}
                      >
                        {checkInBusy ? 'Checking in...' : checkInAllRunsLabel(item.entryIds.length)}
                      </Button>
                    ) : null
                  }
                />
              );
            case 'missing-information':
              return <ItemCard key={item.id} item={item} actions={null} />;
          }
        })}
      </ul>
      {done.length > 0 && (
        <p className="mt-2.5 text-xs text-muted-foreground">Done: {done.join(' · ')}</p>
      )}
    </section>
  );
}
