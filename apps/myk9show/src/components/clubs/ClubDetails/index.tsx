import React, { Suspense, useMemo, useRef } from 'react';
import { Calendar, Info, Users, CreditCard } from 'lucide-react';
import { TabsContent } from '@/components/ui/tabs';
import { PrimaryTabs, type PrimaryTabDef } from '@/components/common/PrimaryTabs';
import { PageShell } from '@/components/common/PageShell';
import { PageHeader } from '@/components/common/PageHeader';
import { Link, useSearchParams } from 'react-router-dom';
import { CloseDetailLink } from '@/components/layout/CloseDetailLink';
import { useEmbeddedDetail } from '@/components/layout/embeddedDetail';
import { clubsFilterQuery } from '@/components/clubs/browse/clubsFilterQuery';
import { logger } from '@/services/LoggingService';
import type { ClubDetailsProps, ClubTab } from './types';
import { ClubHeader } from './ClubHeader';
import { ClubFollowSettingCard } from '@/features/club-follows/ClubFollowSettingCard';
import { AboutTab } from './AboutTab';
import { MembersTab } from './MembersTab';
import { lazyWithRetry } from '@/utils/lazyWithRetry';
import { AdminTabFallback } from './AdminTabFallback';
import { ClubDialogs } from './ClubDialogs';
import { ClubShowsPanel } from './ClubShowsPanel';
import { useClubDetailsState } from './useClubDetailsState';
import { useLandOnClubTask } from './useLandOnClubTask';
import { RevokeClubAuthorizationDialog } from './RevokeClubAuthorizationDialog';

export type { ClubDetailsProps };

// Admin-only tabs: kept out of the chunk every guest loads for a public club page (MYK9-1293).
const ClubMembersManager = lazyWithRetry(() =>
  import('@/pages/club-admin/ClubMembersManager').then(m => ({ default: m.ClubMembersManager }))
);
const ClubPaymentsTab = lazyWithRetry(() =>
  import('./ClubPaymentsTab').then(m => ({ default: m.ClubPaymentsTab }))
);

const ClubDetails: React.FC<ClubDetailsProps> = ({ selectedClub }) => {
  logger.debug('ClubDetails render start', 'clubs', {
    selectedClub,
    selectedClubType: typeof selectedClub,
    selectedClubKeys: selectedClub ? Object.keys(selectedClub) : null,
  });

  const state = useClubDetailsState(selectedClub);
  // Beside the Clubs list (a master-detail pane), Close goes back to the list with its search.
  const embedded = useEmbeddedDetail();
  const [searchParams] = useSearchParams();
  const closeTo = `/clubs${clubsFilterQuery(searchParams.get('search') ?? '')}`;
  // MYK9-3004: a link to Members or Payments lands with that task at the top of the screen.
  const tabsRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  useLandOnClubTask(
    searchParams.get('tab') ?? '',
    state.activeTab,
    !state.rbacLoading,
    tabsRef,
    headerRef
  );

  // Build tab definitions — must be before early returns (rules of hooks)
  const { upcomingShows, pastShows, showsStatus } = state;
  const tabDefs: PrimaryTabDef[] = useMemo(() => {
    // Shows first, then the club's own work. Counts ride the tabs, not cards above them.
    const tabs: PrimaryTabDef[] = [
      { id: 'shows', label: 'Shows', icon: Calendar },
      {
        id: 'members',
        label: 'Members',
        icon: Users,
        // MYK9-2467: a count only for someone who can read the whole roster, once it is read.
        ...(state.memberCountReady ? { count: state.activeMembers.length } : {}),
      },
    ];
    if (state.canManageClubAdmin) {
      tabs.push({ id: 'payments', label: 'Payments', icon: CreditCard });
    }
    tabs.push({ id: 'about', label: 'About', icon: Info });
    return tabs;
  }, [state.activeMembers.length, state.memberCountReady, state.canManageClubAdmin]);

  if (!selectedClub) {
    return <div className="flex items-center justify-center text-gray-500">No club selected.</div>;
  }

  if (!selectedClub.id || !selectedClub.name) {
    logger.error('Invalid club data', 'clubs', { selectedClub });
    return <div className="flex items-center justify-center text-gray-500">Invalid club data.</div>;
  }

  return (
    <>
      <PageShell>
        <PageHeader
          breadcrumbs={[
            { label: 'Clubs', href: '/clubs' },
            { label: selectedClub.name, href: `/clubs/${selectedClub.id}` },
          ]}
          title={selectedClub.name}
          omitTitle
          actions={embedded ? <CloseDetailLink to={closeTo} label="Close club" /> : undefined}
        />

        {/* The hero: logo, name, badges, facts, officials */}
        <div ref={headerRef}>
          <ClubHeader
            club={selectedClub}
            onEditPhoto={state.handleEditPhoto}
            canEditBranding={state.canEditBranding}
            canAuthorizeClub={state.canAuthorizeClub}
            isClubAuthorized={state.isClubAuthorized}
          />
        </div>
        <RevokeClubAuthorizationDialog
          open={state.showRevokeConfirm}
          onOpenChange={state.setShowRevokeConfirm}
          clubName={selectedClub.name}
          onConfirm={state.handleRevokeAuthorization}
        />

        {!state.canEditClub && (
          <div className="rounded-md border border-border bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
            You can view this club, but you do not have permission to edit club details.
          </div>
        )}

        {/* Tabs Section */}
        <div
          ref={tabsRef}
          className="scroll-mt-[calc(var(--app-top-inset,3rem)+4.5rem)] md:scroll-mt-[calc(var(--app-top-inset,3rem)+1rem)]"
        >
          <PrimaryTabs
            fit
            ariaLabel="Club sections"
            tabs={tabDefs}
            value={state.activeTab}
            onValueChange={value => state.setActiveTab(value as ClubTab)}
          >
            <TabsContent value="shows" className="pt-4">
              {/* Add show also lives in the header Actions menu (CRUD standard decision 6). */}
              <ClubShowsPanel
                upcomingShows={upcomingShows}
                pastShows={pastShows}
                status={showsStatus}
                onRetry={state.retryShows}
                onViewShowDetails={state.handleViewShowDetails}
                onRegisterForShow={state.handleRegisterForShow}
                onAddShow={state.canAddShow ? state.handleAddShow : undefined}
              />
            </TabsContent>

            <TabsContent value="about" className="pt-4">
              <AboutTab club={selectedClub} />
            </TabsContent>

            <TabsContent value="members" className="pt-4">
              {/* MYK9-1293: the admin of THIS club manages the roster here; everyone else
                  keeps the read-only list. */}
              {state.canManageClubAdmin ? (
                <Suspense fallback={<AdminTabFallback label="Loading club members" />}>
                  <div className="space-y-6">
                    <ClubFollowSettingCard clubId={selectedClub.id} />
                    <ClubMembersManager clubId={selectedClub.id} clubName={selectedClub.name} />
                  </div>
                </Suspense>
              ) : (
                <div className="space-y-6">
                  {/* The club's trial secretary may switch follower alerts without being a club admin;
                      the card renders nothing for anyone the server refuses. */}
                  <ClubFollowSettingCard clubId={selectedClub.id} />
                  <MembersTab
                    club={selectedClub}
                    members={state.activeMembers}
                    isLoading={state.isMembersLoading}
                    isRefreshing={state.isMembersRefreshing}
                    isError={state.isMembersError}
                    onRetry={() => void state.retryMembers()}
                    canManageMembers={state.canManageMembers}
                    canSeeFullRoster={state.canReadRoster}
                    onAddMember={state.handleAddMember}
                  />
                </div>
              )}
            </TabsContent>

            {state.canManageClubAdmin && (
              <TabsContent value="payments" className="pt-4">
                <Suspense fallback={<AdminTabFallback label="Loading club payments" />}>
                  <ClubPaymentsTab clubId={selectedClub.id} clubName={selectedClub.name} />
                </Suspense>
              </TabsContent>
            )}
          </PrimaryTabs>
        </div>

        {/* The directory stays one click away without competing with the club's own work. */}
        <p className="text-sm text-muted-foreground">
          Looking for other clubs?{' '}
          <Link
            to="/clubs"
            className="inline-flex min-h-11 items-center font-medium text-primary underline underline-offset-4"
          >
            Browse the club directory
          </Link>
        </p>
      </PageShell>

      {/* All Dialogs and Panels: OUTSIDE PageShell. SlideOverPanel is not portaled, so inside
          the shell's `space-y-6` a fixed overlay would pick up a 24px top margin. */}
      <ClubDialogs
        club={selectedClub}
        showEditPanel={state.showEditPanel}
        onCloseEditPanel={() => state.setShowEditPanel(false)}
        onSaveEdit={state.handleClubEditComplete}
        showPhotoDialog={state.showPhotoDialog}
        onPhotoDialogChange={state.setShowPhotoDialog}
        previewImage={state.previewImage}
        isDragging={state.isDragging}
        onPhotoDrop={state.handlePhotoDrop}
        onPhotoDragOver={state.handlePhotoDragOver}
        onPhotoDragLeave={state.handlePhotoDragLeave}
        onPhotoFileInput={state.handlePhotoFileInput}
        onPhotoCancel={state.handlePhotoCancel}
        onPhotoSave={state.handlePhotoSave}
        canDeleteClub={state.canDeleteClub}
        onClubDeleted={state.handleClubDeleted}
        showAddMemberDialog={state.showAddMemberDialog}
        onAddMemberDialogChange={state.setShowAddMemberDialog}
        members={state.clubMembers}
      />
    </>
  );
};

export { ClubDetails };
