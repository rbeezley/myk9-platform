import React, { useEffect, useState } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { logger } from '@/services/LoggingService';
import { CloneFromShowCombobox } from './CloneFromShowCombobox';
import { CloneStatusBanner } from './CloneStatusBanner';
import { useWizardStore } from '@/store/wizardStore';
import { WizardStyleRow } from '@/features/premium/stylePicker/WizardStyleRow';
import { useClubStore } from '@/store/clubStore';
import { useUserStore } from '@/store/userStore';
import { useUserClubIds } from '@/hooks/useUserClubIds';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useDirectoryWaitsForApproval } from '@/features/clubs/directoryWaitsForApproval';
import { useCanWriteJudgeQualifications } from '@/features/judges/canWriteJudgeQualifications';
import { useClubShowCreateDenied } from '@/pages/secretary/ShowCreationWizard/clubShowCreatePermission';
import type { ShowDetailsStepProps } from './ShowDetailsStep.types';
import {
  filterClubs,
  resolveSelectedJudges,
  isValidDateRange,
  isValidEntryDates,
  canChangeShowOrganization,
} from './ShowDetailsStep.helpers';
import {
  BasicsSection,
  DatesEntrySection,
  FeesPaymentsSection,
  MoreOptionsSection,
  OfficialsSection,
  HostClubField,
} from './sections';
import { useShowDetailsStepActions } from './useShowDetailsStepActions';
import { useSuggestedShowName } from './useSuggestedShowName';

export const ShowDetailsStep: React.FC<ShowDetailsStepProps> = ({
  className,
  part,
  mode = 'create',
  persistedOrganization,
}) => {
  logger.debug('ShowDetailsStep component loaded', 'wizard');
  const {
    show,
    trials,
    cloneHydration,
    cloneGeneration,
    suggestedShowName,
    setSuggestedShowName,
    updateShowData,
    addJudgeToShow,
    removeJudgeFromShow,
    judgeDetails,
  } = useWizardStore(
    useShallow(state => ({
      show: state.show,
      trials: state.trials,
      cloneHydration: state.cloneHydration,
      cloneGeneration: state.cloneGeneration,
      suggestedShowName: state.suggestedShowName,
      setSuggestedShowName: state.setSuggestedShowName,
      updateShowData: state.updateShowData,
      addJudgeToShow: state.addJudgeToShow,
      removeJudgeFromShow: state.removeJudgeFromShow,
      judgeDetails: state.judgeDetails,
    }))
  );
  const { clubs, loadClubs, syncClubs } = useClubStore(
    useShallow(state => ({
      clubs: state.clubs,
      loadClubs: state.loadClubs,
      syncClubs: state.syncClubs,
    }))
  );
  const { people, loadPeople, loadUsers, isLoading } = useUserStore(
    useShallow(state => ({
      people: state.people,
      loadPeople: state.loadPeople,
      loadUsers: state.loadUsers,
      isLoading: state.isLoading,
    }))
  );
  const { userWithRoles } = useAuthContext();
  const cloneHydrating = cloneHydration.status === 'hydrating';

  const organizationEditable = canChangeShowOrganization({
    mode,
    selectedClassCount: trials.reduce((count, trial) => count + trial.classes.length, 0),
  });
  const isExistingShow = mode === 'add-trials' || mode === 'add-classes';
  // MYK9-887: tell the secretary at the club field, not at submit, that the RPC would refuse.
  const clubCreateDenied = useClubShowCreateDenied(show.clubId || undefined, !isExistingShow);
  const organizationHint = isExistingShow
    ? 'This is an existing show. Its sanctioning organization cannot change in this wizard; create a separate show instead.'
    : !organizationEditable
      ? 'To change the organization, clear all selected classes first.'
      : undefined;

  const handleUpdateShow = (patch: Parameters<typeof updateShowData>[0]) => {
    if ('organization' in patch && !organizationEditable) return;
    updateShowData(patch);
  };

  // Only surface a "loading" state on the pickers during the initial fetch —
  // not during unrelated create/update mutations that also flip isLoading.
  const peopleLoading = isLoading && people.length === 0;

  const selectedChairmanId = show.officials.chairman[0];
  const selectedSecretaryId = show.officials.secretary[0];

  // Scope clubs to user's assigned clubs (secretaries/club admins see only their clubs)
  const userClubIds = useUserClubIds();

  const scopedClubs = React.useMemo(
    () => (userClubIds ? clubs.filter(c => userClubIds.has(c.id)) : clubs),
    [clubs, userClubIds]
  );

  // Ensure clubs are available — try local cache first, then fetch from Supabase
  useEffect(() => {
    if (clubs.length === 0) {
      loadClubs().then(() => {
        // If IndexedDB was empty (e.g. after clearing site data), sync from Supabase
        if (useClubStore.getState().clubs.length === 0) {
          syncClubs();
        }
      });
    }
  }, [clubs.length, loadClubs, syncClubs]);

  // Load people on mount so pickers have data regardless of navigation path
  useEffect(() => {
    if (people.length === 0) {
      loadPeople();
    }
  }, [people.length, loadPeople]);

  // Auto-fill secretary with the logged-in user (overridable). New shows only: an existing
  // show's officials are loaded, and a guess here would replace them on save (MYK9-3571).
  useEffect(() => {
    if (cloneHydrating || isExistingShow) return;
    if (!show.officials.secretary[0] && userWithRoles?.databaseUserId) {
      updateShowData({
        officials: { ...show.officials, secretary: [userWithRoles.databaseUserId] },
      });
    }
  }, [
    cloneHydrating,
    isExistingShow,
    show.officials,
    userWithRoles?.databaseUserId,
    updateShowData,
  ]);

  // Search states
  const [clubSearchTerm, setClubSearchTerm] = useState('');
  const [showClubSearch, setShowClubSearch] = useState(false);

  // Auto-select club if user has exactly one
  useEffect(() => {
    if (cloneHydrating) return;
    if (!show.clubId && scopedClubs.length === 1) {
      updateShowData({ clubId: scopedClubs[0].id });
    }
  }, [cloneHydrating, show.clubId, scopedClubs, updateShowData]);

  // Suggest the show name from the club and dates; never over a name that is hers.
  const setShowName = React.useCallback(
    (name: string) => updateShowData({ name }),
    [updateShowData]
  );
  useSuggestedShowName({
    enabled: !cloneHydrating,
    draftGeneration: cloneGeneration,
    clubName: scopedClubs.find(club => club.id === show.clubId)?.name,
    startDate: show.startDate,
    name: show.name,
    setName: setShowName,
    suggestedName: suggestedShowName,
    setSuggestedName: setSuggestedShowName,
  });

  // Derived data
  const filteredClubsList = React.useMemo(
    () => filterClubs(scopedClubs, clubSearchTerm),
    [scopedClubs, clubSearchTerm]
  );

  const selectedJudges = React.useMemo(
    () => resolveSelectedJudges(show.judgeIds, people, judgeDetails, show.organization),
    [show.judgeIds, people, judgeDetails, show.organization]
  );

  const { handleCreateOfficialPerson, handleSaveJudgeCredentials, handleCreateNewJudge } =
    useShowDetailsStepActions();
  // A club admin can open the wizard but not write qualifications (RLS), so only
  // secretaries and site admins are offered "Add new judge" or "add credentials".
  const canWriteJudgeQualifications = useCanWriteJudgeQualifications();
  const waitsForApproval = useDirectoryWaitsForApproval();

  // Entry close date is set manually by the secretary — no auto-populate.

  const dateRangeValid = isValidDateRange(show.startDate, show.endDate);
  const entryDatesValid = isValidEntryDates(
    show.entryOpenDate,
    show.entryCloseDate,
    show.entryOpenTime,
    show.entryCloseTime,
    show.timezone
  );

  const handleAddJudge = (personId: string, created?: { name: string; email: string }) => {
    // A just-created judge is not in the `people` this render captured (MYK9-3409).
    const p = people.find(x => x.id === personId);
    const judge = created ?? (p && { name: `${p.firstName} ${p.lastName}`, email: p.email ?? '' });
    if (!judge) return;
    addJudgeToShow(personId, { ...judge, phone: '' });
  };

  return (
    <div className={className}>
      <div className="space-y-8">
        {/* Clone from previous show — optional, prefills every step after it. Create-only: a
            clone replaces the organization, which an existing show cannot change. Shown on
            Basics only (MYK9-3047). */}
        {part === 'basics' && !isExistingShow && (
          <>
            <CloneFromShowCombobox clubId={show.clubId || undefined} />
            {/* Sibling, not child: the clone's status and recovery never depend on the
                picker's show-list query. */}
            <CloneStatusBanner />
          </>
        )}

        <div
          data-testid="clone-locked-show-details"
          inert={cloneHydrating}
          aria-busy={cloneHydrating}
        >
          {part === 'basics' && (
            <>
              <BasicsSection
                show={show}
                onUpdate={handleUpdateShow}
                organizationDisabled={!organizationEditable}
                organizationValue={isExistingShow ? persistedOrganization : undefined}
                organizationHint={organizationHint}
                clubField={
                  <HostClubField
                    clubId={show.clubId}
                    clubs={clubs}
                    filteredClubs={filteredClubsList}
                    showSearch={showClubSearch}
                    setShowSearch={setShowClubSearch}
                    searchTerm={clubSearchTerm}
                    setSearchTerm={setClubSearchTerm}
                    onSelectClub={clubId => updateShowData({ clubId })}
                    clubCreateDenied={clubCreateDenied}
                    canAddClub={!isExistingShow}
                  />
                }
              />

              <DatesEntrySection
                part="show"
                show={show}
                dateRangeValid={dateRangeValid}
                entryDatesValid={entryDatesValid}
                onUpdate={updateShowData}
              />
            </>
          )}

          {part === 'entries' && (
            <>
              <DatesEntrySection
                part="entry"
                show={show}
                dateRangeValid={dateRangeValid}
                entryDatesValid={entryDatesValid}
                onUpdate={updateShowData}
              />

              <FeesPaymentsSection
                show={show}
                onUpdate={updateShowData}
                juniorHandlerFeeEditable={!isExistingShow}
              />

              {!isExistingShow && (
                <WizardStyleRow
                  show={show}
                  trialTypes={trials.map(trial => trial.trialType)}
                  onUpdate={updateShowData}
                />
              )}

              <MoreOptionsSection show={show} onUpdate={updateShowData} />
            </>
          )}

          {part === 'officials' && (
            <OfficialsSection
              people={people}
              peopleLoading={peopleLoading}
              selectedChairmanId={selectedChairmanId}
              selectedSecretaryId={selectedSecretaryId}
              secretaryIsSelf={selectedSecretaryId === userWithRoles?.databaseUserId}
              selectedJudges={selectedJudges}
              showOrganization={show.organization}
              onOpenOfficialPicker={() => void loadUsers()}
              onSelectChairman={id =>
                updateShowData({ officials: { ...show.officials, chairman: [id] } })
              }
              onSelectSecretary={id =>
                updateShowData({ officials: { ...show.officials, secretary: [id] } })
              }
              onCreatePerson={handleCreateOfficialPerson}
              onAddJudge={handleAddJudge}
              onRemoveJudge={removeJudgeFromShow}
              onSaveCredentials={
                canWriteJudgeQualifications ? handleSaveJudgeCredentials : undefined
              }
              onCreateJudge={canWriteJudgeQualifications ? handleCreateNewJudge : undefined}
              waitsForApproval={waitsForApproval}
            />
          )}
        </div>
      </div>
    </div>
  );
};

export default ShowDetailsStep;
