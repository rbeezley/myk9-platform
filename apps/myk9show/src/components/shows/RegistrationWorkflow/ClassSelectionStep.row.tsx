import React from 'react';
import { CheckCircle2 } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import type { FullClassChoice } from '@/types/show-registration-types';
import { FullClassChoiceField } from './FullClassChoiceField';
import type { PlacedJudge } from '@/features/_shared/judgePlacement';
import type { WaitlistPlace } from './ClassSelectionStep.types';

// ─── Waitlist Badge ─────────────────────────────────────────────────────────────

interface WaitlistBadgeProps {
  waitlistCount?: number | undefined;
}

const WaitlistBadge: React.FC<WaitlistBadgeProps> = ({ waitlistCount }) => (
  <Badge variant="secondary" className="text-xs h-5 px-1.5">
    Full: join waitlist
    {waitlistCount !== undefined && waitlistCount > 0 && (
      <span className="ml-1 text-muted-foreground">({waitlistCount} waiting)</span>
    )}
  </Badge>
);

// ─── Class Row ──────────────────────────────────────────────────────────────────

interface ClassRowProps {
  classId: string;
  /** MYK9-3430: who judges it; absent when that could not be read. */
  judge?: PlacedJudge | undefined;
  /** Screen-reader-only words that precede the class: dog and action. */
  namePrefix: string;
  element: string;
  displayLabel: string;
  isSelected: boolean;
  isAlreadyEntered: boolean;
  /** MYK9-3889: the dog's own place on this class's wait list. */
  waitlistPlace?: WaitlistPlace | undefined;
  isFull?: boolean | undefined;
  waitlistCount?: number | undefined;
  allowsWaitlist?: boolean | undefined;
  isAvailabilityUnknown?: boolean | undefined;
  isRegistrationBlocked?: boolean | undefined;
  registrationGuidance?: string | null | undefined;
  isClassClosed?: boolean | undefined;
  classClosedReason?: string | null | undefined;
  fullReason?: string | null | undefined;
  conflictReason?: string | undefined;
  fee: number;
  cartBlockedReason?: string | null | undefined;
  onToggle: (classId: string) => void;
  /** MYK9-3666: staff choose what a full class does. Absent for an exhibitor. */
  onFullClassChoice?: ((classId: string, choice: FullClassChoice | undefined) => void) | undefined;
  fullClassChoice?: FullClassChoice | undefined;
}

export const ClassRow: React.FC<ClassRowProps> = ({
  classId,
  judge,
  namePrefix,
  element,
  displayLabel,
  isSelected,
  isAlreadyEntered,
  waitlistPlace,
  isFull,
  waitlistCount,
  allowsWaitlist = true,
  isAvailabilityUnknown = false,
  isRegistrationBlocked,
  registrationGuidance,
  isClassClosed = false,
  classClosedReason,
  fullReason,
  conflictReason,
  fee,
  cartBlockedReason = null,
  onToggle,
  onFullClassChoice,
  fullClassChoice,
}) => {
  // A class the rules keep this dog out of offers no wait list either (MYK9-3686).
  const isConflicting = Boolean(conflictReason) && !isSelected;
  const isOpenFull = Boolean(isFull) && !isClassClosed && !isAlreadyEntered && !isConflicting;
  // Staff: exactly what she chose, whatever the class looks like now, so the row, the total and
  // Save agree.
  const isWaitlistRequest = onFullClassChoice
    ? fullClassChoice === 'waitlist'
    : isOpenFull && allowsWaitlist;
  // An offer writes its entry at once, so an offered class is "entered" too; say the offer.
  const isOffered = waitlistPlace?.status === 'offered';
  const place = isAlreadyEntered && !isOffered ? undefined : waitlistPlace;
  // An exhibitor already on the list has nothing to ask for; staff may still give the dog a spot.
  const waitsAlready = Boolean(place) && !onFullClassChoice;
  const isCartPending = Boolean(cartBlockedReason);
  const isChecked = isSelected || isAlreadyEntered;
  const descriptionId = `chip-reason-${classId}`;
  // Hidden from the checkbox's NAME and read as its description, so the name stays
  // "Enter <dog> in <element> <level>".
  const feeId = `chip-fee-${classId}`;
  const judgeId = `chip-judge-${classId}`;
  const placeId = `chip-place-${classId}`;
  // A started class outranks a full one: it takes nothing at all, so offering a
  // waitlist or another day would be wrong, not merely redundant.
  // A blocked cart outranks both: nothing here is actionable while the cart is
  // unavailable, and saying WHY beats a chip that silently refuses.
  const description = cartBlockedReason
    ? cartBlockedReason
    : isClassClosed
      ? classClosedReason
      : conflictReason
        ? conflictReason
        : isFull && !isAlreadyEntered && !waitsAlready
          ? fullReason
          : null;
  const describedBy = [feeId, judge && judgeId, description && descriptionId, place && placeId]
    .filter(Boolean)
    .join(' ');

  return (
    <div className="myk9-class-row">
      <label
        className={cn(
          'myk9-level-chip',
          isAlreadyEntered && 'myk9-level-chip-entered',
          isSelected && !isAlreadyEntered && 'myk9-level-chip-selected',
          judge?.onRow && 'myk9-level-chip-with-judge'
        )}
      >
        <Checkbox
          id={`chip-${classId}`}
          checked={isChecked}
          disabled={
            isCartPending ||
            isAlreadyEntered ||
            isConflicting ||
            // A full class would only answer with the place it already gave (MYK9-3889).
            (waitsAlready && isFull && !isSelected) ||
            // The same holds for a registration or owner-address block that
            // appeared after the class went in (MYK9-1010, Codex round 2).
            (isRegistrationBlocked && !isSelected) ||
            // A closed class that is ALREADY SELECTED stays operable, so the
            // exhibitor can uncheck it. Disabling it strands a stale cart line:
            // the class started after it went in, Payment now refuses the whole
            // submission, and the one control that would fix it is greyed out.
            (isClassClosed && !isSelected) ||
            // Same for a class that filled after it went in.
            (isFull && allowsWaitlist === false && !onFullClassChoice && !isSelected)
          }
          aria-describedby={describedBy}
          onCheckedChange={() =>
            !isCartPending &&
            !isAlreadyEntered &&
            (!isClassClosed || isSelected) &&
            onToggle(classId)
          }
          className="h-6 w-6 shrink-0"
        />
        {/* The wrapping <label> is the checkbox's single naming source. Do NOT add
            an aria-label here too — it stacks with the label text and doubles the
            accessible name (e.g. "Select Advanced Select Advanced"). */}
        <span className="sr-only">{namePrefix}</span>{' '}
        <span className="min-w-0 flex-1 break-words text-base">
          <span className="font-semibold">{element}</span>{' '}
          {displayLabel && <span>{displayLabel}</span>}
        </span>
        <span id={feeId} aria-hidden="true" className="whitespace-nowrap text-sm">
          ${fee}
        </span>
        {judge && (
          <span
            id={judgeId}
            aria-hidden="true"
            className={judge.onRow ? 'myk9-class-judge text-sm text-muted-foreground' : 'sr-only'}
          >
            {judge.text}
          </span>
        )}
      </label>
      <div className="myk9-class-row-status">
        {description && (
          <span id={descriptionId} className="basis-full text-sm text-muted-foreground">
            {description}
          </span>
        )}
        {isAvailabilityUnknown && !isClassClosed && !isAlreadyEntered && (
          <AvailabilityUnknownBadge />
        )}
        {isOpenFull && allowsWaitlist && !onFullClassChoice && !place && (
          <WaitlistBadge waitlistCount={waitlistCount} />
        )}
        {isOpenFull && (onFullClassChoice || (!allowsWaitlist && !place)) && (
          <Badge variant="destructive" className="h-5 text-xs">
            {allowsWaitlist && waitlistCount ? `Full (${waitlistCount} waiting)` : 'Full'}
          </Badge>
        )}
        {isAlreadyEntered && !isOffered && (
          <Badge variant="secondary" className="h-5 gap-1 text-xs text-success">
            <CheckCircle2 className="h-3 w-3" />
            Already entered
          </Badge>
        )}
        {place && (
          <Badge id={placeId} variant="secondary" className="h-5 text-xs text-foreground">
            {place.status === 'offered'
              ? 'Waitlist spot offered'
              : place.position
                ? `#${place.position} on the waitlist`
                : 'On the waitlist'}
          </Badge>
        )}
        {isSelected && !isAlreadyEntered && (
          <Badge variant="outline" className="h-5 text-xs text-foreground">
            {isWaitlistRequest ? 'On your waitlist request' : 'In your entry'}
          </Badge>
        )}
        {isSelected && onFullClassChoice && (isFull || fullClassChoice === 'waitlist') && (
          <FullClassChoiceField
            classId={classId}
            subject={`${namePrefix} ${element} ${displayLabel}`.trim()}
            value={fullClassChoice}
            isFull={isFull}
            allowsWaitlist={allowsWaitlist}
            onChange={choice => onFullClassChoice(classId, choice)}
          />
        )}
        {registrationGuidance && (
          <span className="basis-full text-sm text-muted-foreground">{registrationGuidance}</span>
        )}
      </div>
    </div>
  );
};

const AvailabilityUnknownBadge: React.FC = () => (
  <Badge variant="outline" className="h-5 text-xs text-muted-foreground">
    Availability unknown
  </Badge>
);
