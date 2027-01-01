import React from 'react';
import { ChevronRight, Info, CheckCircle2, AlertCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { TabsTrigger } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';
import { formatWeekdayLongMonthDay } from '@/lib/format/dates';
import type { Dog } from '@/types/dog-types';
import { formatTrialTypeLabel } from '@/types/template.types';
import type { FullClassChoice } from '@/types/show-registration-types';
import type { LevelInfo } from './ClassSelectionStep.types';
import { ClassRow } from './ClassSelectionStep.row';
import type { JudgePlacement } from '@/features/_shared/judgePlacement';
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
      // A long call name or several badges wrap inside the button, never past the screen.
      'inline-flex min-h-11 min-w-0 max-w-full flex-none flex-wrap items-center gap-2 whitespace-normal rounded-full border px-4 py-1.5',
      'cursor-pointer text-sm font-semibold',
      isActive
        ? 'border-primary bg-primary/10 text-primary'
        : 'border-border bg-card text-foreground hover:border-primary/50'
    )}
  >
    <span className="min-w-0 break-words">{dog?.callName || dog?.name || 'Unknown'}</span>
    <div className="flex flex-wrap items-center gap-1">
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
          {cartCount} picked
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
  /** MYK9-3430: one judge for every class, shown open or closed. */
  judgeLine?: string | null | undefined;
  /** MYK9-3430: the judges' names, shown while the trial is closed. */
  judgeSummary?: string | null | undefined;
  isExpanded: boolean;
  onToggle: () => void;
  /** MYK9-3672: said whether the section is open or closed. */
  notice?: React.ReactNode;
  /** MYK9-3092: the copy buttons, shown under the header when the section is open. */
  actions?: React.ReactNode;
  children: React.ReactNode;
}

export const TrialSection: React.FC<TrialSectionProps> = ({
  trialName,
  trialDate,
  trialType,
  selectedCount,
  judgeLine = null,
  judgeSummary = null,
  isExpanded,
  onToggle,
  notice,
  actions,
  children,
}) => {
  // INTENT: exhibitors choose by DAY ("I can only come Saturday"); the trial
  // number is the secretary's vocabulary. Every trial row carries its own day
  // rather than hoisting a shared date into the step header, so a one-day show
  // and a three-day show read the same way and the label cannot drift from the
  // row it describes when a secretary adds another day (MYK9-564).
  const dayLabel = formatWeekdayLongMonthDay(trialDate);
  const judges = judgeLine ?? (isExpanded ? null : judgeSummary);

  return (
    <div className="mb-4">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isExpanded}
        className="-mx-1 flex min-h-11 w-full cursor-pointer flex-wrap items-center justify-between gap-x-2 gap-y-0.5 rounded-sm px-1 pb-2 transition-colors hover:bg-muted/30 sm:flex-nowrap"
      >
        <div className="flex min-w-0 flex-1 items-start gap-2 text-left">
          <ChevronRight
            className={cn(
              'mt-1 h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-200',
              isExpanded && 'rotate-90'
            )}
          />
          <div className="min-w-0">
            {dayLabel && (
              <h4 data-testid="trial-day-label" className="text-base font-semibold">
                {dayLabel}
              </h4>
            )}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-sm text-muted-foreground">{trialName || 'Unnamed Trial'}</span>
              {trialType && (
                <Badge variant="outline" className="text-xs">
                  {formatTrialTypeLabel(trialType)}
                </Badge>
              )}
            </div>
            {judges && (
              <span className="block break-words text-sm text-muted-foreground">{judges}</span>
            )}
          </div>
        </div>
        {selectedCount > 0 && (
          // MYK9-3871: beside the trial this squeezed the type pill and judge line on a phone,
          // so there it takes its own line, under the text (pl-6 clears the chevron).
          <span className="basis-full whitespace-nowrap pl-6 text-left text-sm font-medium text-primary sm:basis-auto sm:pl-0">
            {selectedCount} {selectedCount === 1 ? 'class' : 'classes'} picked
          </span>
        )}
      </button>
      {notice}
      {isExpanded && actions}
      {isExpanded && <div className="myk9-class-list mt-2">{children}</div>}
    </div>
  );
};

// ─── Element Card ───────────────────────────────────────────────────────────────

interface ElementCardProps {
  element: string;
  levels: LevelInfo[];
  fee: number;
  isSingleClass: boolean;
  /** MYK9-3430: where this trial's judges are named. */
  judges?: JudgePlacement | undefined;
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
  /** MYK9-3666: staff only. */
  onFullClassChoice?: ((classId: string, choice: FullClassChoice | undefined) => void) | undefined;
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
  judges,
  dogName,
  cartBlockedReason = null,
  onToggle,
  onFullClassChoice,
  onAddRegistration,
  ownerAddressAction,
  registrationHelp,
}) => {
  const rows = isSingleClass ? levels.slice(0, 1) : levels;
  const blockedRegistration = rows.find(
    level => level.isRegistrationBlocked && level.registrationGuidance
  );

  const elementJudge = judges?.elementLines.get(element);

  return (
    <div className="myk9-element-card">
      {elementJudge && <p className="myk9-element-judge">{elementJudge}</p>}
      {rows.map(cls => (
        <ClassRow
          key={cls.classId}
          classId={cls.classId}
          judge={judges?.classes.get(cls.classId)}
          namePrefix={
            cls.isAlreadyEntered ? `${dogName} is already entered in` : `Enter ${dogName} in`
          }
          element={element}
          displayLabel={cls.displayLabel}
          isSelected={cls.isSelected}
          isAlreadyEntered={cls.isAlreadyEntered}
          waitlistPlace={cls.waitlistPlace}
          isFull={cls.isFull}
          waitlistCount={cls.waitlistCount}
          allowsWaitlist={cls.allowsWaitlist}
          isAvailabilityUnknown={cls.isAvailabilityUnknown}
          isRegistrationBlocked={cls.isRegistrationBlocked}
          registrationGuidance={cls.isRegistrationBlocked ? null : cls.registrationGuidance}
          isClassClosed={cls.isClassClosed}
          classClosedReason={cls.classClosedReason}
          fullReason={cls.fullReason}
          conflictReason={cls.conflictReason}
          // MYK9-3160: a class with a fee of its own shows that; the rest show the element's.
          fee={cls.fee ?? fee}
          cartBlockedReason={cartBlockedReason}
          onToggle={onToggle}
          onFullClassChoice={onFullClassChoice}
          fullClassChoice={cls.fullClassChoice}
        />
      ))}
      {blockedRegistration?.registrationGuidance && (
        <div className="col-span-full m-2 flex flex-wrap items-center gap-2 rounded-md bg-warning/10 p-2">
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
