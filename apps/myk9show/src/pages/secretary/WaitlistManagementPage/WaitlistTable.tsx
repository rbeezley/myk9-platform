/**
 * One class's queue on the Waitlist view, in position order: a card headed by the class and how
 * full it is, then a row per waiting dog (MYK9-3712). The next dog in line carries the one "Offer
 * spot" button; everything else is in the row's menu.
 */

import { MoreHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { getClosedShowEntryBlock } from '@/features/show-map/closedShowEntryBlock';
import { useIsShowClosedForEntries } from '@/components/entries/management/ClosedShowEntryContext';
import type { ClassSpotState } from '@/features/waiting-for-you';
import { formatMonthDay, formatWeekdayMonthDay } from '@/lib/format/dates';
import { SpotOpenNotice } from './SpotOpenNotice';
import { waitlistDogName } from './spotEntry';
import type { WaitlistEntry, ClassWithWaitlistCount, ActionDialogState } from './types';

interface WaitlistTableProps {
  entries: WaitlistEntry[];
  selectedClass: ClassWithWaitlistCount;
  /** The judge of this class, when the judge-day figures name one. */
  judgeName?: string | undefined;
  /** Owner's name by dog id (`useWaitlistOwnerNames`). */
  ownerNames?: Record<string, string> | undefined;
  /**
   * True once the show's random draw has run: positions came from the draw, not from who asked
   * first. Null (not read, or offline) says nothing about the order.
   */
  drawRun?: boolean | null | undefined;
  /** Offer and Remove are online calls: offline they are disabled, with the reason beside them. */
  offline?: boolean;
  /** Whether a spot is open in this class (`findOpenWaitlistSpots`); absent while it is not decided. */
  spot?: ClassSpotState | undefined;
  /**
   * The show's "Offer open spots automatically" setting: false recommends a dog, true offers no
   * recommendation, null (not read yet) shows no offer at all.
   */
  autoOffer?: boolean | null;
  /** The row behind `spot.nextInLine`, from the class's whole queue. */
  nextEntry?: WaitlistEntry | null;
  onSetActionDialog: (state: ActionDialogState) => void;
}

/**
 * How full the class is. An offer holds its place before it is paid, so while one is open the
 * places are "taken", never "entered" (MYK9-3498). It does not say whether the dog has paid:
 * an offer can stay open after a desk payment.
 */
function describeClassFill(cls: ClassWithWaitlistCount): string {
  const limit = cls.max_entries ? ` of ${cls.max_entries}` : '';
  const offered = cls.offered_count ?? 0;
  if (offered === 0) return `${cls.accepted_count}${limit} entered`;
  const places = (cls.max_entries || cls.accepted_count) === 1 ? 'place' : 'places';
  return `${cls.accepted_count}${limit} ${places} taken (${offered} ${offered === 1 ? 'offer' : 'offers'} open)`;
}

export function WaitlistTable({
  entries,
  selectedClass,
  judgeName,
  ownerNames,
  drawRun = null,
  offline = false,
  spot,
  autoOffer = null,
  nextEntry = null,
  onSetActionDialog,
}: WaitlistTableProps) {
  // A promoted waitlist dog is a re-expected dog: a closed show refuses it (MYK9-2622).
  const closedBlock = getClosedShowEntryBlock(useIsShowClosedForEntries(), 'accept');
  // Offer only where a spot is open (class and judge's day have room) and the setting is read.
  const canOffer = spot?.reason === 'open' && autoOffer !== null;
  const recommendedId = canOffer && autoOffer === false ? nextEntry?.id : undefined;
  // Only held mail-in spots are left: an online dog cannot take one (MYK9-3805).
  const canTake = (entry: WaitlistEntry) => !spot?.mailInOnly || entry.joined_via === 'mail_in';
  const offer = (entry: WaitlistEntry) => onSetActionDialog({ open: true, action: 'offer', entry });
  const trial = selectedClass.trial;

  return (
    <Card className="overflow-hidden">
      <CardHeader className="border-b py-3">
        <CardTitle className="text-base">
          {[
            `${selectedClass.class_number ? `#${selectedClass.class_number} - ` : ''}${selectedClass.name}`,
            trial?.name,
          ]
            .filter(Boolean)
            .join(' · ')}
        </CardTitle>
        <CardDescription>
          {[
            describeClassFill(selectedClass),
            judgeName,
            // A calendar date (no time), so it needs no timezone conversion.
            trial?.date ? formatWeekdayMonthDay(trial.date) : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </CardDescription>
        {drawRun !== null && (
          <CardDescription>
            {drawRun
              ? 'In drawn order, then later requests as they arrived'
              : 'In join order (first come, first served)'}
          </CardDescription>
        )}
      </CardHeader>
      <CardContent className="p-0">
        {spot && (
          <SpotOpenNotice
            spot={spot}
            nextEntry={nextEntry}
            autoOffer={autoOffer}
            offline={offline}
          />
        )}
        {canOffer && closedBlock !== null && (
          <p className="border-b px-4 py-2 text-xs text-muted-foreground">{closedBlock}</p>
        )}
        <ol className="divide-y">
          {entries.map(entry => {
            const name = waitlistDogName(entry);
            const registered = entry.dog?.name;
            const recommended = entry.id === recommendedId;
            return (
              <li
                key={entry.id}
                className="flex flex-wrap items-center gap-2 px-3 py-3 sm:gap-3 sm:px-4"
              >
                <span className="w-6 shrink-0 sm:w-7 font-semibold text-muted-foreground">
                  {entry.position}
                </span>
                <div className="min-w-0 flex-1 break-words">
                  <p className="font-medium">
                    {name}
                    {registered && registered !== name && (
                      <span className="block font-normal text-muted-foreground sm:ml-1 sm:inline">
                        ({registered})
                      </span>
                    )}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    {[
                      ownerNames?.[entry.dog_id],
                      entry.created_at
                        ? `joined ${formatMonthDay(new Date(entry.created_at))}`
                        : null,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                </div>
                {recommended && (
                  <Button
                    size="touch"
                    disabled={offline || closedBlock !== null}
                    aria-label={`Offer spot to ${name}`}
                    onClick={() => offer(entry)}
                  >
                    Offer spot
                  </Button>
                )}
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      className="h-11 w-11"
                      aria-label={`More for ${name}`}
                    >
                      <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {canOffer && canTake(entry) && !recommended && (
                      <DropdownMenuItem
                        className="min-h-11"
                        disabled={offline || closedBlock !== null}
                        onClick={() => offer(entry)}
                      >
                        Offer spot to {name}
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      className="min-h-11 text-destructive"
                      disabled={offline}
                      onClick={() => onSetActionDialog({ open: true, action: 'remove', entry })}
                    >
                      Remove from waitlist
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                {offline && (
                  <p
                    className="w-full text-xs text-muted-foreground"
                    data-testid="waitlist-online-only"
                  >
                    Online only
                  </p>
                )}
              </li>
            );
          })}
        </ol>
      </CardContent>
    </Card>
  );
}
