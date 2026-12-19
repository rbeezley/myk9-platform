import React from 'react';
import { ChevronRight, Info, CheckCircle2, ClipboardList, AlertCircle } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { formatWeekdayLongMonthDay } from '@/lib/format/dates';
import type { Dog } from '@/types/dog-types';
import { formatTrialTypeLabel } from '@/types/template.types';
import type { LevelInfo } from './ClassSelectionStep.types';
import { RegistrationFixAction } from './OwnerAddressFix';

// ─── Dog Tab Trigger ───────────────────────────────────────────────────────────

interface DogTabTriggerProps {
  dogId: string;
  dog: Dog | undefined;
  isActive: boolean;
  existingEntryCount: number;
  cartCount: number;
  /** Chip text from `dogReadinessChipText` ("1 step to enter"); null when ready. */
  readinessText?: string | null | undefined;
  /** What is missing, for the chip's tooltip. */
  readinessDetail?: string | undefined;
}

export const DogTabTrigger: React.FC<DogTabTriggerProps> = ({
  dogId,
  dog,
  isActive,
  existingEntryCount,
  cartCount,
  readinessText = null,
  readinessDetail,
}) => (
  <TabsTrigger
    key={dogId}
    value={dogId}
    className={cn(
      'relative inline-flex items-center gap-2 px-3 py-3 -mb-[0.5px] sm:px-5',
      'border-0 border-b-2 font-medium text-sm transition-all duration-200',
      'bg-transparent rounded-none cursor-pointer',
      isActive
        ? 'text-primary border-primary font-semibold'
        : 'text-muted-foreground border-transparent hover:text-foreground'
    )}
  >
    <span>{dog?.callName || dog?.name || 'Unknown'}</span>
    <div className="flex items-center gap-1">
      {readinessText && (
        // A label, not a button: the tab is already a button. Selecting the tab
        // opens the panel whose fix buttons sit under the readiness note.
        <Badge
          variant="outline"
          className="h-5 px-1.5 text-xs gap-0.5 border-warning text-foreground"
          title={readinessDetail}
        >
          <AlertCircle className="h-3 w-3" aria-hidden="true" />
          {readinessText}
        </Badge>
      )}
      {existingEntryCount > 0 && (
        <Badge
          variant="default"
          className="h-5 px-1.5 text-xs bg-success text-success-foreground hover:bg-success/80"
          title={`Already entered in ${existingEntryCount} class${existingEntryCount !== 1 ? 'es' : ''}`}
        >
          <CheckCircle2 className="h-3 w-3 mr-0.5" />
          {existingEntryCount}
        </Badge>
      )}
      {cartCount > 0 && (
        <Badge
          variant={isActive ? 'default' : 'secondary'}
          className={cn(
            'h-5 px-1.5 text-xs flex items-center gap-0.5',
            isActive && 'bg-primary text-primary-foreground'
          )}
          title={`${cartCount} class${cartCount !== 1 ? 'es' : ''} in your entry`}
        >
          <ClipboardList className="h-3 w-3" />
          {cartCount}
        </Badge>
      )}
    </div>
  </TabsTrigger>
);

// ─── Trial Section (Collapsible) ────────────────────────────────────────────────

interface TrialSectionProps {
  trialName: string;
  /**
   * The trial's calendar day (`trials.date`, a bare `YYYY-MM-DD` or its
   * midnight-UTC round-trip). Rendered beside the name so a multi-day show
   * can be entered by day — see MYK9-564.
   */
  trialDate?: string | null | undefined;
  trialType?: string | undefined;
  selectedCount: number;
  isExpanded: boolean;
  onToggle: () => void;
  /** MYK9-3092: the copy buttons, shown under the header when the section is open. */
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export const TrialSection: React.FC<TrialSectionProps> = ({
  trialName,
  trialDate,
  trialType,
  selectedCount,
  isExpanded,
  onToggle,
  actions,
  children,
}) => {
  // INTENT: exhibitors choose by DAY ("I can only come Saturday"); the trial
  // number is the secretary's vocabulary. Every trial row carries its own day
  // rather than hoisting a shared date into the step header, so a one-day show
  // and a three-day show read the same way and the label cannot drift from the
  // row it describes when a secretary adds another day (MYK9-564).
  const dayLabel = formatWeekdayLongMonthDay(trialDate);

  return (
    <div className="mb-4">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isExpanded}
        className="flex items-center justify-between gap-2 w-full pb-2 border-b cursor-pointer hover:bg-muted/30 -mx-1 px-1 rounded-sm transition-colors"
      >
        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-left">
          <ChevronRight
            className={cn(
              'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
              isExpanded && 'rotate-90'
            )}
          />
          <h4 className="font-medium text-sm">{trialName || 'Unnamed Trial'}</h4>
          {dayLabel && (
            <span data-testid="trial-day-label" className="text-sm text-muted-foreground">
              {/* The separator is part of the text node, not a `gap` or a
                  `::before`: under `flex-wrap` the name and the day can land on
                  separate lines, where proximity alone stops carrying the
                  relationship — and a CSS-only separator is invisible to the
                  button's accessible name, which would read "Trial 1 Friday,
                  Oct 30" as one run-on phrase. */}
              {`\u00b7 ${dayLabel}`}
            </span>
          )}
          {trialType && (
            <Badge variant="outline" className="text-xs">
              {formatTrialTypeLabel(trialType)}
            </Badge>
          )}
        </div>
        <span
          className={cn(
            'text-xs font-medium whitespace-nowrap',
            selectedCount > 0 ? 'text-primary' : 'text-muted-foreground'
          )}
        >
          {selectedCount} selected
        </span>
      </button>
      {isExpanded && actions}
      {isExpanded && <div className="mt-3 space-y-2 pl-6">{children}</div>}
    </div>
  );
};

// ─── Element Card ───────────────────────────────────────────────────────────────

interface ElementCardProps {
  element: string;
  levels: LevelInfo[];
  fee: number;
  isSingleClass: boolean;
  /**
   * The dog these checkboxes enter. Named in every checkbox so a screen-reader
   * user hears which dog and which class, not just "Select Novice" (MYK9-1181).
   */
  dogName: string;
  /**
   * Why no chip here may be toggled, as the caption the exhibitor reads, or
   * null when they may (MYK9-542). A string, not a boolean, because "still
   * opening" and "could not be opened" are different sentences and only the
   * first may say "Loading your cart…" (review D1).
   */
  cartBlockedReason?: string | null | undefined;
  onToggle: (classId: string) => void;
  onAddRegistration?: (() => void) | undefined;
  /** MYK9-1010: the fix for a class blocked on the owner's address. */
  ownerAddressAction?: React.ReactNode;
  /** MYK9-1963: the way on for a dog with no number, beside a registration block. */
  registrationHelp?: React.ReactNode;
}

export const ElementCard: React.FC<ElementCardProps> = ({
  element,
  levels,
  fee,
  isSingleClass,
  dogName,
  cartBlockedReason = null,
  onToggle,
  onAddRegistration,
  ownerAddressAction,
  registrationHelp,
}) => {
  const isCartPending = Boolean(cartBlockedReason);
  // MYK9-3160: one price in the header while every class here costs the same; when a class
  // has a fee of its own that differs, each chip names its own price instead.
  const feeOf = (level: LevelInfo) => level.fee ?? fee;
  const levelFees = levels.map(feeOf);
  const sharedFee = levelFees.every(f => f === levelFees[0]) ? (levelFees[0] ?? fee) : null;
  if (isSingleClass) {
    const cls = levels[0];
    if (!cls) return null;
    const singleDescription = cartBlockedReason
      ? cartBlockedReason
      : cls.isClassClosed
        ? cls.classClosedReason
        : cls.isFull && !cls.isAlreadyEntered
          ? cls.fullReason
          : null;
    return (
      <div className="myk9-element-card myk9-element-card-single">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Checkbox
              id={`single-${cls.classId}`}
              checked={cls.isSelected || cls.isAlreadyEntered}
              disabled={
                isCartPending ||
                cls.isAlreadyEntered ||
                // Selected + blocked or closed stays operable so a stale cart
                // line can be removed; see the LevelChip note.
                (cls.isRegistrationBlocked && !cls.isSelected) ||
                (cls.isClassClosed && !cls.isSelected) ||
                (cls.isFull && cls.allowsWaitlist === false)
              }
              aria-label={
                cls.isAlreadyEntered
                  ? `${dogName} is already entered in ${element}`
                  : `Enter ${dogName} in ${element}`
              }
              {...(singleDescription ? { 'aria-describedby': `single-reason-${cls.classId}` } : {})}
              onCheckedChange={() =>
                !isCartPending &&
                !cls.isAlreadyEntered &&
                (!cls.isClassClosed || cls.isSelected) &&
                onToggle(cls.classId)
              }
            />
            <Label
              htmlFor={`single-${cls.classId}`}
              className={cn(
                'font-semibold text-sm cursor-pointer',
                cls.isAlreadyEntered && 'text-success'
              )}
            >
              <span className="sr-only">Enter {dogName} in</span> {element}
            </Label>
            {cls.isAlreadyEntered && (
              <Badge variant="secondary" className="h-5 gap-1 text-xs text-success">
                <CheckCircle2 className="h-3 w-3" />
                Already entered
              </Badge>
            )}
            {cls.isSelected && !cls.isAlreadyEntered && (
              <Badge variant="outline" className="h-5 text-xs text-foreground">
                In your entry
              </Badge>
            )}
            {singleDescription && (
              <span id={`single-reason-${cls.classId}`} className="text-sm text-muted-foreground">
                {singleDescription}
              </span>
            )}
            {cls.isAvailabilityUnknown && !cls.isClassClosed && !cls.isAlreadyEntered && (
              <AvailabilityUnknownBadge />
            )}
            {cls.isFull &&
              cls.allowsWaitlist !== false &&
              !cls.isClassClosed &&
              !cls.isAlreadyEntered && <WaitlistBadge waitlistCount={cls.waitlistCount} />}
            {cls.isFull &&
              cls.allowsWaitlist === false &&
              !cls.isClassClosed &&
              !cls.isAlreadyEntered && (
                <Badge variant="destructive" className="h-5 text-xs">
                  Full
                </Badge>
              )}
            {cls.registrationGuidance && !cls.isRegistrationBlocked && (
              <span className="text-sm text-muted-foreground">{cls.registrationGuidance}</span>
            )}
          </div>
          <span className="text-xs text-muted-foreground">${feeOf(cls)}</span>
        </div>
        {cls.isRegistrationBlocked && cls.registrationGuidance && (
          <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-warning/10 p-2">
            <span className="text-sm text-foreground">{cls.registrationGuidance}</span>
            <RegistrationFixAction
              fix={cls.registrationFix}
              onAddRegistration={onAddRegistration}
              ownerAddressAction={ownerAddressAction}
              registrationHelp={registrationHelp}
            />
          </div>
        )}
      </div>
    );
  }

  const blockedRegistration = levels.find(
    level => level.isRegistrationBlocked && level.registrationGuidance
  );

  return (
    <div className="myk9-element-card">
      <div className="flex items-center justify-between mb-2.5">
        <span className="font-semibold text-sm text-card-foreground">{element}</span>
        {sharedFee !== null && (
          <span className="text-xs text-muted-foreground">${sharedFee}/class</span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        {levels.map(cls => (
          <LevelChip
            key={cls.classId}
            classId={cls.classId}
            namePrefix={
              cls.isAlreadyEntered
                ? `${dogName} is already entered in ${element}`
                : `Enter ${dogName} in ${element}`
            }
            displayLabel={cls.displayLabel}
            isSelected={cls.isSelected}
            isAlreadyEntered={cls.isAlreadyEntered}
            isFull={cls.isFull}
            waitlistCount={cls.waitlistCount}
            allowsWaitlist={cls.allowsWaitlist}
            isAvailabilityUnknown={cls.isAvailabilityUnknown}
            isRegistrationBlocked={cls.isRegistrationBlocked}
            registrationGuidance={cls.isRegistrationBlocked ? null : cls.registrationGuidance}
            isClassClosed={cls.isClassClosed}
            classClosedReason={cls.classClosedReason}
            fullReason={cls.fullReason}
            fee={sharedFee === null ? feeOf(cls) : undefined}
            cartBlockedReason={cartBlockedReason}
            onToggle={onToggle}
          />
        ))}
      </div>
      {blockedRegistration?.registrationGuidance && (
        <div className="mt-2 flex flex-wrap items-center gap-2 rounded-md bg-warning/10 p-2">
          <span className="text-sm text-foreground">
            {blockedRegistration.registrationGuidance}
          </span>
          <RegistrationFixAction
            fix={blockedRegistration.registrationFix}
            onAddRegistration={onAddRegistration}
            ownerAddressAction={ownerAddressAction}
            registrationHelp={registrationHelp}
          />
        </div>
      )}
    </div>
  );
};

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

// ─── Level Chip ─────────────────────────────────────────────────────────────────

interface LevelChipProps {
  classId: string;
  /** Screen-reader-only words that precede the level: dog, action and element. */
  namePrefix: string;
  displayLabel: string;
  isSelected: boolean;
  isAlreadyEntered: boolean;
  isFull?: boolean | undefined;
  waitlistCount?: number | undefined;
  allowsWaitlist?: boolean | undefined;
  isAvailabilityUnknown?: boolean | undefined;
  isRegistrationBlocked?: boolean | undefined;
  registrationGuidance?: string | null | undefined;
  isClassClosed?: boolean | undefined;
  classClosedReason?: string | null | undefined;
  fullReason?: string | null | undefined;
  /** Shown beside the label only when the classes in this element cost different amounts. */
  fee?: number | undefined;
  cartBlockedReason?: string | null | undefined;
  onToggle: (classId: string) => void;
}

const LevelChip: React.FC<LevelChipProps> = ({
  classId,
  namePrefix,
  displayLabel,
  isSelected,
  isAlreadyEntered,
  isFull,
  waitlistCount,
  allowsWaitlist = true,
  isAvailabilityUnknown = false,
  isRegistrationBlocked,
  registrationGuidance,
  isClassClosed = false,
  classClosedReason,
  fullReason,
  fee,
  cartBlockedReason = null,
  onToggle,
}) => {
  const isCartPending = Boolean(cartBlockedReason);
  const isChecked = isSelected || isAlreadyEntered;
  const descriptionId = `chip-reason-${classId}`;
  // A started class outranks a full one: it takes nothing at all, so offering a
  // waitlist or another day would be wrong, not merely redundant.
  // A blocked cart outranks both: nothing here is actionable while the cart is
  // unavailable, and saying WHY beats a chip that silently refuses.
  const description = cartBlockedReason
    ? cartBlockedReason
    : isClassClosed
      ? classClosedReason
      : isFull && !isAlreadyEntered
        ? fullReason
        : null;

  return (
    <div className="flex flex-col gap-1">
      <label
        className={cn(
          'myk9-level-chip',
          isAlreadyEntered && 'myk9-level-chip-entered',
          isSelected && !isAlreadyEntered && 'myk9-level-chip-selected'
        )}
      >
        <Checkbox
          id={`chip-${classId}`}
          checked={isChecked}
          disabled={
            isCartPending ||
            isAlreadyEntered ||
            // The same holds for a registration or owner-address block that
            // appeared after the class went in (MYK9-1010, Codex round 2).
            (isRegistrationBlocked && !isSelected) ||
            // A closed class that is ALREADY SELECTED stays operable, so the
            // exhibitor can uncheck it. Disabling it strands a stale cart line:
            // the class started after it went in, Payment now refuses the whole
            // submission, and the one control that would fix it is greyed out.
            (isClassClosed && !isSelected) ||
            (isFull && allowsWaitlist === false)
          }
          {...(description ? { 'aria-describedby': descriptionId } : {})}
          onCheckedChange={() =>
            !isCartPending &&
            !isAlreadyEntered &&
            (!isClassClosed || isSelected) &&
            onToggle(classId)
          }
          className="h-5 w-5"
        />
        {/* The wrapping <label> is the checkbox's single naming source. Do NOT add
            an aria-label here too — it stacks with the label text and doubles the
            accessible name (e.g. "Select Advanced Select Advanced"). */}
        <span className="sr-only">{namePrefix}</span>{' '}
        <span className="text-xs">{displayLabel}</span>
        {fee !== undefined && <span className="text-xs text-muted-foreground">${fee}</span>}
      </label>
      {description && (
        <span id={descriptionId} className="max-w-64 text-xs text-muted-foreground">
          {description}
        </span>
      )}
      {isAvailabilityUnknown && !isClassClosed && !isAlreadyEntered && <AvailabilityUnknownBadge />}
      {isFull && allowsWaitlist && !isClassClosed && !isAlreadyEntered && (
        <WaitlistBadge waitlistCount={waitlistCount} />
      )}
      {isFull && !allowsWaitlist && !isClassClosed && !isAlreadyEntered && (
        <Badge variant="destructive" className="h-5 text-xs">
          Full
        </Badge>
      )}
      {isAlreadyEntered && (
        <Badge variant="secondary" className="h-5 gap-1 text-xs text-success">
          <CheckCircle2 className="h-3 w-3" />
          Already entered
        </Badge>
      )}
      {isSelected && !isAlreadyEntered && (
        <Badge variant="outline" className="h-5 text-xs text-foreground">
          In your entry
        </Badge>
      )}
      {registrationGuidance && (
        <span className="max-w-64 text-sm text-muted-foreground">{registrationGuidance}</span>
      )}
    </div>
  );
};

const AvailabilityUnknownBadge: React.FC = () => (
  <Badge variant="outline" className="h-5 text-xs text-muted-foreground">
    Availability unknown
  </Badge>
);

// ─── Empty States ──────────────────────────────────────────────────────────────

interface NoTrialsAlertProps {
  isOrganizer?: boolean;
}

export const NoTrialsAlert: React.FC<NoTrialsAlertProps> = ({ isOrganizer }) => (
  <Alert>
    <Info className="h-4 w-4" />
    <AlertDescription>
      {isOrganizer
        ? 'This show has no trials yet. Add trials in the show management page before entering dogs.'
        : 'No trials found for this show. Please contact the show secretary.'}
    </AlertDescription>
  </Alert>
);

interface NoClassesAlertProps {
  trialCount: number;
  isOrganizer?: boolean;
}

export const NoClassesAlert: React.FC<NoClassesAlertProps> = ({ trialCount, isOrganizer }) => (
  // INTENT: never strand an entrant at the class step. Like NoTrialsAlert, give a recovery path —
  // organizers learn where to add classes; entrants are told to contact the organizer rather than
  // hitting an unexplained dead end (UX-P1-01, "This respects my time").
  <Alert>
    <Info className="h-4 w-4" />
    <AlertDescription>
      No classes available yet. Found {trialCount} trial{trialCount !== 1 ? 's' : ''} but no classes
      assigned.{' '}
      {isOrganizer
        ? 'Add classes in the show management page before entering dogs.'
        : 'Please contact the show secretary.'}
    </AlertDescription>
  </Alert>
);

/**
 * Shown when class availability could not be read at all — see
 * `isAvailabilityUnreadable` for why "not read" and "read as empty" are
 * indistinguishable without it. Deliberately does not block the step: the
 * selection is still worth building for any classes whose rows did resolve.
 */
export const AvailabilityUnreadableNotice: React.FC = () => (
  <Alert role="status" className="mb-3">
    <Info className="h-4 w-4" />
    <AlertDescription>
      We could not check which classes still have room. Classes marked “Availability unknown” have
      not been confirmed yet; classes with a resolved status remain available to choose.
    </AlertDescription>
  </Alert>
);
