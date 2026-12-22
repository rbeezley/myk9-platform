import { OWNER_NAME_NOT_ON_DEVICE } from '@/hooks/entryDisplayNames';
import { useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { useNotificationStore } from '@/store/notificationStore';
import { useCanSendTargetedShowMessages } from '@/features/messages/hooks/useCanSendTargetedShowMessages';
import { useTrialSecretaryOnlyReason } from '@/features/actions/TrialSecretaryAccessContext';
import { buildAddEntryForExhibitorPath } from '@/pages/RegistrationWizardPage.routes';
import { formatConfirmationNumberLabel } from '@/features/registration/confirmationNumberDisplay';
import type { EntryManagementEntry } from '@/types/entry-management-types';
import type { EntryStatus } from '@/types/show-registration-types';
import { EntryFormNotes } from '@/features/entry-form-notes/EntryFormNotes';
import { ExhibitorNoteCallout } from '@/features/exhibitor-notes/ExhibitorNoteCallout';
import { EnrollmentCard } from './EnrollmentCard';
import type { EnrollmentCardProps } from './EnrollmentCard.types';
import type { ShowRegistrationGroup } from './showRegistrationProjection';
import { getRegistrationReviewLabel } from './reviewStateLabels';
import { EntryFormChecklist } from './EntryFormChecklist';
import type { RegistrationNumberDoor } from './registrationNumberDoor';
import { EntryFormFooter } from './EntryFormFooter';
import { getClosedShowEntryBlock } from '@/features/show-map/closedShowEntryBlock';
import { useIsShowClosedForEntries } from './ClosedShowEntryContext';
import { EntryFormHeaderMenu } from './EntryFormHeaderMenu';
import { buildFormChecklist, entryDogKey, type BirthDateDoor } from './formChecklist';
import { toast } from 'sonner';
import { formCheckedInLine } from './checkInDesk/checkInResultLines';
import { EntryFormCheckInProvider, useEntryFormCheckIn } from './useEntryFormCheckIn';
import { useEnrollmentDialogControls } from './useEnrollmentDialogControls';
import type { EntriesRefresh } from '@/components/entries/management/checkInDesk/entriesRefresh';

interface EntryFocusedRegistrationProps extends Omit<EnrollmentCardProps, 'group'> {
  registration: ShowRegistrationGroup;
  /** Accept/Reject for the checklist and the header menu (the shared bulk handler). */
  onBulkStatusChange: (entryIds: string[], status: EntryStatus) => void;
  onBack?: () => void;
  /**
   * Move focus to the form's heading when it opens. On a narrow screen the form replaces the
   * list, so the row that was tapped is gone and focus would otherwise fall to the page.
   */
  focusHeadingOnMount?: boolean;
  /** Re-reads the page's entries after a check-in, handed the ids whose writes were stored. */
  onRefreshEntries?: EntriesRefresh | undefined;
  /** Where the checklist's "Add number" goes for a held entry (MYK9-2591). */
  registrationNumberDoor?: ((entry: EntryManagementEntry) => RegistrationNumberDoor) | undefined;
  /** Where the checklist's "no date of birth" warning opens the dog's edit (MYK9-2648). */
  birthDateDoor?: BirthDateDoor | undefined;
}

const reviewLabel = getRegistrationReviewLabel;

export function EntryFocusedRegistration({
  registration: loadedRegistration,
  onBack,
  onBulkStatusChange,
  focusHeadingOnMount = false,
  onRefreshEntries,
  registrationNumberDoor,
  birthDateDoor,
  ...enrollmentCardProps
}: EntryFocusedRegistrationProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  // On mount only: the form is keyed by registration, so each open is one mount, and a resize
  // into the narrow layout with a form already open does not move focus.
  useEffect(() => {
    if (focusHeadingOnMount) headingRef.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Check-in on the form (MYK9-1691): the Check-in desk's write and eligibility. Everything below
  // reads the form's entries as the page has them, so the count, the rows and the chip agree.
  const checkIn = useEntryFormCheckIn(
    loadedRegistration.entries[0]?.showId ?? '',
    loadedRegistration.entries,
    onRefreshEntries
  );
  const registration = loadedRegistration;
  const [noteFocusRequest, setNoteFocusRequest] = useState(0);
  const controls = useEnrollmentDialogControls(registration, enrollmentCardProps.paymentLedger);
  const checklist = buildFormChecklist(
    registration,
    controls,
    checkIn.eligibleIds,
    birthDateDoor?.missing,
    controls.canRecordPayment
  );
  // The checklist owns "Assign armband" for each dog it lists (MYK9-1672); the entry cards below
  // keep only "Change armband". A dog the checklist does not list keeps the card's Assign.
  const checklistArmbandDogs = new Set(
    checklist.items.flatMap(item => (item.kind === 'armband' ? [entryDogKey(item.entry)] : []))
  );
  const hideAssignArmband = (entry: EntryManagementEntry) =>
    checklistArmbandDogs.has(entryDogKey(entry));
  // Another class or dog for someone already entered (MYK9-1594). The exhibitor is the dogs'
  // owner, who is also whose enrollment the new entries join.
  const secretaryOnlyReason = useTrialSecretaryOnlyReason();
  const closedShowAddReason = getClosedShowEntryBlock(useIsShowClosedForEntries(), 'add');
  const firstEntry = registration.entries[0];
  // MYK9-3247: a form can hold several owners' dogs, and a display name can be a handler or
  // "Unknown". Name the form only when every entry has a recorded owner and it is the same person.
  const ownerIds = new Set(registration.entries.map(entry => entry.ownerId ?? null));
  const singleOwnerName =
    ownerIds.size === 1 &&
    !ownerIds.has(null) &&
    registration.exhibitorName !== OWNER_NAME_NOT_ON_DEVICE
      ? registration.exhibitorName
      : undefined;
  const exhibitorId = firstEntry?.ownerId ?? firstEntry?.handlerId ?? null;
  // Only a form with an enrollment row: new entries join that enrollment (one per person per
  // show). An online-checkout group (`pi:`/`entry:` key) has none, so the new entries would land
  // on a different form; the header Actions → Add entry stays the path there.
  const addEntry =
    firstEntry && exhibitorId && registration.enrollmentId
      ? {
          href: buildAddEntryForExhibitorPath(
            firstEntry.showId,
            exhibitorId,
            registration.groupKey
          ),
          // A late add re-expects a dog on a closed show (MYK9-2622); the permission reason leads.
          disabledReason: secretaryOnlyReason ?? closedShowAddReason ?? undefined,
        }
      : undefined;

  // "Email exhibitor…" opens the show message composer, locked to this exhibitor and show
  // (MYK9-1693). The decision-email dialog stays on the Communication section.
  const openComposeFor = useNotificationStore(s => s.openComposeFor);
  const ownerId = firstEntry?.ownerId;
  const canSendTargeted = useCanSendTargetedShowMessages();
  const emailExhibitor =
    canSendTargeted && firstEntry && ownerId
      ? () =>
          openComposeFor({
            showId: firstEntry.showId,
            personId: ownerId,
            personName: registration.exhibitorName,
          })
      : undefined;

  // MYK9-2970: red only when information is missing, amber while review is pending, grey otherwise.
  const statusDot = registration.attentionReasons.includes('missing_information')
    ? 'bg-destructive'
    : registration.attentionReasons.includes('pending_review')
      ? 'bg-warning'
      : 'bg-muted-foreground/60';

  return (
    <section
      // The scroll margin puts `revealForm` at the pane's pinned spot; keep in step with the cockpit.
      // Below lg the document's own scroll padding already clears the app header.
      className="scroll-mt-4 overflow-hidden rounded-xl border bg-card shadow-sm [container-type:inline-size] lg:scroll-mt-[calc(var(--app-top-inset,3rem)+var(--show-header-h,0px)+3rem+1rem)]"
      aria-label={`Entry form for ${registration.exhibitorName}`}
    >
      <header className="px-5 pb-1.5 pt-1.5">
        {onBack && (
          <Button variant="ghost" size="sm" className="-ml-2 gap-2" onClick={onBack}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back to list
          </Button>
        )}
        <div className="flex items-center gap-3">
          <h2
            ref={headingRef}
            tabIndex={-1}
            className="min-w-0 flex-1 break-words text-xl font-bold focus:outline-none"
          >
            {registration.exhibitorName}
          </h2>
          <EntryFormHeaderMenu
            exhibitorName={registration.exhibitorName}
            entries={registration.entries}
            onBulkStatusChange={onBulkStatusChange}
            addEntry={addEntry}
            onEmailExhibitor={emailExhibitor}
            onAddNote={
              registration.enrollmentId ? () => setNoteFocusRequest(n => n + 1) : undefined
            }
          />
        </div>
        <p className="mt-0.5 text-sm leading-snug text-muted-foreground">
          <span
            className={cn('mr-1.5 inline-block h-2 w-2 rounded-full align-middle', statusDot)}
            aria-hidden
          />
          {[
            reviewLabel(registration),
            registration.confirmationNumber
              ? formatConfirmationNumberLabel(registration.confirmationNumber)
              : 'No confirmation number',
            registration.exhibitorEmail || 'No email',
            `${registration.entryCount}\u00a0${registration.entryCount === 1 ? 'entry' : 'entries'}, ${registration.dogCount}\u00a0${registration.dogCount === 1 ? 'dog' : 'dogs'}`,
          ].join(' · ')}
        </p>
      </header>

      <div className="px-5 pb-2">
        {registration.exhibitorNote && (
          <div className="pb-2">
            <ExhibitorNoteCallout
              note={registration.exhibitorNote}
              notByDogOwner={!!ownerId && registration.exhibitorNote.authorId !== ownerId}
            />
          </div>
        )}
        <div className="border-t border-border/60 py-2" data-form-checklist>
          <EntryFormChecklist
            checklist={checklist}
            onBulkStatusChange={onBulkStatusChange}
            onOpenArmbandDialog={enrollmentCardProps.onOpenArmbandDialog}
            registrationNumberDoor={registrationNumberDoor}
            birthDateDoor={birthDateDoor}
            onCheckInAll={entryIds =>
              void checkIn.checkIn(registration.exhibitorName, entryIds).then(applied => {
                if (applied.length > 0 && applied.length === entryIds.length) {
                  toast.success(formCheckedInLine(registration.exhibitorName, applied.length));
                }
              })
            }
            checkInBusy={checkIn.busyIds.size > 0}
            checkInUnknown={checkIn.scheduleFailed}
            formName={singleOwnerName}
            payment={controls}
          />
        </div>

        {checkIn.scheduleFailed && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-3 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            <span>Couldn't load the show schedule, so check-in is unavailable.</span>
            <Button
              size="sm"
              variant="outline"
              className="min-h-11"
              onClick={checkIn.retrySchedule}
            >
              Try again
            </Button>
          </div>
        )}

        {checkIn.error && (
          <p
            role="status"
            className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
          >
            {checkIn.error}
          </p>
        )}

        <div className="border-t border-border/60 py-3">
          <EntryFormCheckInProvider value={checkIn}>
            <EnrollmentCard
              group={registration}
              {...enrollmentCardProps}
              hideAssignArmband={hideAssignArmband}
              dialogControls={controls}
            />
          </EntryFormCheckInProvider>
        </div>

        {registration.enrollmentId && (
          <div className="border-t border-border/60 py-3">
            <EntryFormNotes
              enrollmentId={registration.enrollmentId}
              showId={registration.entries[0]?.showId ?? ''}
              focusRequest={noteFocusRequest}
            />
          </div>
        )}
      </div>

      <EntryFormFooter
        totalDollars={controls.totalDollars}
        paidDollars={controls.paidDollars}
        remainingDollars={controls.remainingDollars}
        amountUnknown={controls.amountUnknown}
      />
    </section>
  );
}
