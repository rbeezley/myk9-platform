/**
 * Class Details Page
 *
 * Displays class information, entries, and results
 */

import { startTransition, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatTrialLabel } from '@myk9/core';
import { ClipboardList } from 'lucide-react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useEnsureShowLoaded } from '@/hooks/useEnsureShowLoaded';
import { PastShowNotDownloadedNotice } from '@/components/shows/PastShowNotDownloadedNotice';
import { usePublishPageManagerView } from '@/features/admin-help/pageManagerView';
import ClassDetailsMain from '@/components/classes/ClassDetailsMain';
import { ClassEditPanel } from '@/components/panels/edit/ClassEditPanel';
import { ClassCompactHeader } from '@/components/classes/ClassCompactHeader';
import { ClassRequirementsPanel } from '@/components/classes/ClassRequirementsPanel';
import { formatClassTitle } from '@/components/classes/ClassDetailsMain.helpers';
import type { ClassData } from '@/components/classes/types/classTypes';
import { Button } from '@/components/ui/button';

import { usePageEditAction } from '@/features/actions/pageEditTarget';
import { useClassReleasedResults } from '@/hooks/queries/useClassReleasedResults';
import { useClassEditActions } from '@/hooks/useClassEditActions';
import { useClassDetailsData } from './useClassDetailsData';
import { useClassDetailsDialogs } from './useClassDetailsDialogs';
import {
  ClassNotFoundState,
  EmptyClassState,
  GuestClassNotFoundState,
  GuestClassUnavailableState,
  LoadingClassState,
} from './ClassStates';
import { classDeleteDetail } from '@/features/delete';
import { getTrialTimezone } from '@/features/registries';
import { isAccountSession } from '@/hooks/guestServerRead';
import { ExhibitorClassCallout } from './ExhibitorClassCallout';
import { ClassReadinessStrip } from './ClassReadinessStrip';
// Shared primitives
import { PageShell } from '@/components/common/PageShell';
import { PageHeader } from '@/components/common/PageHeader';
import { heroViewerFromUser } from '@/components/common/heroParentLink';
import { ShowPresenceProvider } from '@/features/show-presence/ShowPresenceProvider';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { getShowMapReportHref } from '@/features/show-map/showMapRoutes';
import { RelatedContextLinks } from '@/components/common/RelatedContextLinks';
import { buildClassDetailsRelatedLinks } from './classDetailsRelatedLinks';
import { ShowDeskReturnLink } from '@/features/show-map/cockpit/ShowDeskReturnLink';
import { getClassDetailHref } from '@/utils/classDetailHref';
import { isClassScoredOnPaper } from '@/utils/showEntryRunQueue';
import { pastClassStatusLabel } from '@/utils/pastClassStatus';

const ClassDetailsPage: React.FC = () => {
  const navigate = useNavigate();
  const { user } = useAuthContext();

  // Data hook
  const {
    classId,
    showId,
    trialId,
    classes,
    currentClass,
    trialClasses,
    guestClassState,
    retryGuestClassRead,
    dbRawEntries,
    staffShowRawEntries,
    classEntries,
    entriesLoading,
    entriesError,
    parentTrial,
    parentShow,
    manageScope,
    updateClass,
  } = useClassDetailsData();

  // MYK9-2913: a completed show is loaded when opened (a first sync leaves it out).
  const pastShowLoad = useEnsureShowLoaded(showId ?? parentShow?.id);

  const { saveClass } = useClassEditActions({
    showId: parentShow?.id,
    updateClass,
  });

  // Dialog state
  const dialogs = useClassDetailsDialogs();
  const [requirementsPanelOpen, setRequirementsPanelOpen] = useState(false);

  // Operational gate for this page's class-lifecycle controls (Edit Class,
  // Delete Class). This route is PUBLIC — exhibitors land here from a show
  // page — so the controls were previously rendered to everyone, contradicting
  // the read-only copy beside them (MYK9-123). Club-scoped so a club admin
  // keeps the same class controls they already have one level up on Trial
  // Details, and no more. The separate `isStaff` view flag below uses this same
  // scoped result so cross-club staff receive the public results view.
  // Reuse the page's single ownership gate rather than recomputing it — the two
  // copies drifted apart repeatedly while this was two independent calls.
  const canManageClass = manageScope.canManage;
  // Staff see the same class page an exhibitor sees (MYK9-2119); a class is run on Show Desk, and
  // `isStaff` only decides whether the Show Desk link and the readiness strip render. Operational
  // staff are held as staff while the scope is still settling so a legitimate secretary never
  // flashes the exhibitor-only callout; cross-club staff resolve to `false`.
  const isStaff =
    manageScope.canOperate ||
    (manageScope.hasOperationalStaffRole && manageScope.status !== 'resolved');
  // AskQ's page-guide link follows the view this page actually shows, which `isStaff` decides.
  usePublishPageManagerView(isStaff);
  // A SCOPE failure is not an entry-load failure: when ownership was never verified, any rows
  // present came from the PUBLIC query, so the readiness strip must not report them as staff data.
  const scopeUnverified = manageScope.status === 'unavailable';
  const releasedResults = useClassReleasedResults(classId, currentClass?.results_released_at);
  const showReleasedResults = releasedResults.isReleased;
  const exhibitorClassEntries = showReleasedResults ? releasedResults.entryData : classEntries;
  const exhibitorRawEntries = showReleasedResults ? releasedResults.rawEntries : dbRawEntries;

  // Handlers
  // The shared delete dialog has deleted the class (soft, with Undo) and purged it from this
  // device; leave the page of a class that is gone.
  const handleClassDeleted = () => {
    startTransition(() => {
      if (trialId) {
        navigate(`/trials/${trialId}`);
      } else if (currentClass?.trialId) {
        navigate(`/trials/${currentClass.trialId}`);
      } else {
        navigate(parentShow?.id ? `/shows/${parentShow.id}` : '/shows');
      }
    });
  };

  const classTitle = currentClass ? formatClassTitle(currentClass) || undefined : undefined;
  const parentTrialLabel = parentTrial
    ? formatTrialLabel({ name: parentTrial.name, trialNumber: parentTrial.trialNumber })
    : undefined;

  // Rejects on failure so ClassEditPanel stays open with the user's edits.
  const handleSaveClassEdit = async (data: Partial<typeof currentClass>) => {
    if (classId && currentClass) {
      await saveClass(
        classId,
        data as Partial<ClassData>,
        currentClass.trialId,
        (currentClass as unknown as Record<string, unknown>).judgeId as string | undefined
      );
    }
  };

  // Breadcrumbs
  const breadcrumbs = useMemo(() => {
    const crumbs = [{ label: 'Shows', href: '/shows' }];
    if (parentShow) {
      crumbs.push({ label: parentShow.name, href: `/shows/${parentShow.id}` });
    }
    if (parentTrial) {
      const trialLabel = formatTrialLabel({
        name: parentTrial.name,
        trialNumber: parentTrial.trialNumber,
      });
      crumbs.push({ label: trialLabel, href: `/trials/${parentTrial.id}` });
    }
    const classLabel = currentClass ? formatClassTitle(currentClass) || 'Class' : 'Class';
    crumbs.push({
      label: classLabel,
      href:
        parentShow && parentTrial && classId
          ? getClassDetailHref(parentShow.id, parentTrial.id, classId)
          : `/classes/${classId}`,
    });
    return crumbs;
  }, [parentShow, parentTrial, currentClass, classId]);

  // Every action on this class is in the header Actions menu (CRUD standard decision 6).
  // Requirements stays on the page as a plain button: it shows the class's rules to
  // anyone viewing it, so it is information rather than an action, and putting it in the
  // menu would give an exhibitor a header button that costs the phone wordmark its room.
  const headerActions = useMemo(
    () => (
      <Button variant="outline" size="sm" onClick={() => setRequirementsPanelOpen(true)}>
        <ClipboardList className="mr-1.5 h-3.5 w-3.5" />
        Requirements
      </Button>
    ),
    [setRequirementsPanelOpen]
  );

  // Edit class is the header Actions menu's (MYK9-928), behind the same gate the hero Edit
  // button had. Registered with the panel's opener, so it opens THIS page's panel.
  const classShowId = parentShow?.id;
  const classTrialId = trialId || currentClass?.trialId || null;
  usePageEditAction({
    kind: 'class',
    enabled: canManageClass && !!currentClass,
    run: dialogs.openEditClassPanel,
    title: classTitle,
    // The class's entries on Entry Management, and its score sheet on the show's Reports
    // page: both existing surfaces, behind this page's own staff gate.
    extras:
      canManageClass && classShowId
        ? [
            {
              id: 'manage-entries',
              label: 'Manage entries',
              icon: 'entry-forms',
              run: () =>
                navigate(
                  getEntryManagementHref({
                    showId: classShowId,
                    trialId: classTrialId,
                    classId: classId || null,
                  })
                ),
            },
            ...(classTrialId && classId
              ? [
                  {
                    id: 'score-sheets',
                    label: 'Print score sheets',
                    icon: 'reports' as const,
                    run: () =>
                      navigate(
                        getShowMapReportHref({
                          reportId: 'scoresheet',
                          scope: {
                            kind: 'class',
                            showId: classShowId,
                            trialId: classTrialId,
                            classId,
                          },
                        })
                      ),
                  },
                ]
              : []),
          ]
        : [],
  });

  // Early returns for different states. A guest's class is the server's
  // answer only (MYK9-785), so its states never fall through to the ones below.
  if (guestClassState === 'loading') return <LoadingClassState />;
  if (guestClassState === 'offline' || guestClassState === 'error') {
    return (
      <GuestClassUnavailableState
        offline={guestClassState === 'offline'}
        onRetry={retryGuestClassRead}
      />
    );
  }
  if (guestClassState === 'ready' && !currentClass) {
    return <GuestClassNotFoundState showId={showId} />;
  }

  if (
    classId &&
    (pastShowLoad === 'downloading' || (!currentClass && pastShowLoad === 'loading'))
  ) {
    return <LoadingClassState />;
  }

  if (
    classId &&
    !currentClass &&
    (pastShowLoad === 'not-downloaded' || pastShowLoad === 'failed')
  ) {
    return (
      <PageShell>
        <PastShowNotDownloadedNotice state={pastShowLoad} />
      </PageShell>
    );
  }

  if (classId && !currentClass && trialClasses.length > 0) {
    return <ClassNotFoundState showId={showId} trialId={trialId} />;
  }

  if (!classId || !currentClass) {
    if (classes.length === 0) {
      return <EmptyClassState />;
    }
    return <LoadingClassState />;
  }

  const className = formatClassTitle(currentClass) || 'Class';

  const relatedLinks = buildClassDetailsRelatedLinks({
    isStaff,
    showId: parentShow?.id,
    trialId: trialId || currentClass.trialId,
    classId,
    classDay: parentTrial?.trialDate,
  });

  return (
    // INTENT: per-show presence boundary so edit-awareness works on the staff
    // entry/results edit here (no-op until features.showEditAwareness is on, and
    // for anonymous viewers with no presence identity). One channel per show/tab.
    <ShowPresenceProvider showId={parentShow?.id}>
      <PageShell>
        <PastShowNotDownloadedNotice state={pastShowLoad} />
        <ShowDeskReturnLink showId={parentShow?.id} />
        <PageHeader breadcrumbs={breadcrumbs} title={className} omitTitle />

        <ClassCompactHeader
          classData={currentClass}
          parentTrial={parentTrial}
          parentShow={parentShow}
          actions={headerActions}
          viewer={heroViewerFromUser(user)}
          statusLabel={
            isStaff || canManageClass
              ? undefined
              : pastClassStatusLabel({
                  status: currentClass.status,
                  trialDate: parentTrial?.trialDate,
                  trialTimezone: parentTrial ? getTrialTimezone(parentTrial) : undefined,
                })
          }
        />

        <RelatedContextLinks items={relatedLinks} />

        {!isStaff && (
          <ExhibitorClassCallout
            classId={classId}
            releasedRows={releasedResults.rawEntries}
            resultsReleasedAt={currentClass?.results_released_at}
            judgeSignedOffAt={currentClass?.judge_signed_off_at}
            scoresOnPaper={isClassScoredOnPaper(
              currentClass?.scoresOnPaper,
              parentShow?.usesDeviceScoring
            )}
            trialDate={parentTrial?.trialDate}
            trialTimezone={parentTrial ? getTrialTimezone(parentTrial) : undefined}
            showId={parentShow?.id}
          />
        )}

        {isStaff && (
          <ClassReadinessStrip
            isStaff={isStaff}
            classData={currentClass}
            entries={dbRawEntries}
            scopeEntries={staffShowRawEntries}
            showId={parentShow?.id}
            trialId={trialId || currentClass.trialId}
            classId={classId}
            isLoading={entriesLoading}
            error={!scopeUnverified && dbRawEntries.length > 0 ? null : entriesError}
          />
        )}

        <ClassDetailsMain
          classData={currentClass}
          classEntries={exhibitorClassEntries}
          rawEntries={exhibitorRawEntries}
          parentShow={parentShow}
        />
      </PageShell>

      {/* Outside PageShell: SlideOverPanel is not portaled, so inside the shell's `space-y-6` a
          fixed overlay would pick up a 24px top margin. */}
      <>
        {/* Dialogs */}
        {/* Class-lifecycle panels are mounted only for staff, not merely left
            closed: an unmounted panel cannot be opened by a stray handler and
            never subscribes to class data the viewer should not be editing. */}
        {canManageClass && (
          <>
            <ClassEditPanel
              open={dialogs.editClassPanelOpen}
              onClose={dialogs.closeEditClassPanel}
              classId={currentClass?.id || ''}
              className={currentClass?.element || ''}
              initialClassData={currentClass || {}}
              {...(parentShow?.id !== undefined && { showId: parentShow.id })}
              // Delete class is the panel's footer button (CRUD standard Phase 3). This block is
              // staff-only, and the server's class gate (can_manage_trial) is the same rule.
              onDelete={
                classId && currentClass
                  ? {
                      kind: 'class',
                      objectLabel: 'class',
                      targets: [
                        {
                          id: classId,
                          name: classTitle ?? 'this class',
                          detail: classDeleteDetail({
                            level: currentClass.level,
                            element: currentClass.element,
                            trialLabel: parentTrialLabel,
                          }),
                          context: {
                            showId: parentShow?.id,
                            trialId: currentClass.trialId ?? trialId,
                            classId,
                          },
                        },
                      ],
                      onDeleted: handleClassDeleted,
                    }
                  : undefined
              }
              onSave={async classData => {
                if (currentClass?.id) {
                  // The panel's patch only; the snapshot is stale by now (MYK9-998).
                  await handleSaveClassEdit(classData as Partial<typeof currentClass>);
                }
              }}
            />
          </>
        )}

        <ClassRequirementsPanel
          open={requirementsPanelOpen}
          onClose={() => setRequirementsPanelOpen(false)}
          organization={parentShow?.organization || null}
          element={currentClass?.element || ''}
          level={currentClass?.level || ''}
          // A guest's class is the server's answer only; the device's replica is never read.
          classId={isAccountSession(user) ? currentClass?.id : undefined}
          timeZone={parentTrial ? getTrialTimezone(parentTrial) : undefined}
        />
      </>
    </ShowPresenceProvider>
  );
};

export default ClassDetailsPage;
