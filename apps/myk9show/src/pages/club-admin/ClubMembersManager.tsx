/**
 * Club members manager: the club admin's one list of everyone with a role in the club (members,
 * admins, show secretaries, officers), with its Add menu, requests card and Event Committee card,
 * rendered as the Members tab of the club page for the admin of THAT club (MYK9-1293, one concern
 * one page; MYK9-2364, one list). Everyone else keeps the read-only MembersTab.
 */

import React, { useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { TableSkeleton } from '@/components/common/SkeletonLoaders';
import { ListFilterBar, ListResultLine, ListViewTabs } from '@/components/list-toolkit';
import { AlertTriangle } from 'lucide-react';
import { AddMemberDialog, AssignOfficerDialog } from './ClubMemberDialogs';
import { ClubRequestsCard } from './ClubRequestsCard';
import { ClubRoleNotices } from './ClubRoleNotices';
import { ClubAddMenu } from './ClubAddMenu';
import { AddAdminDialog } from './AddAdminDialog';
import { MembersTable } from './ClubMemberTables';
import { ClubAdminDialogs } from './ClubAdminDialogs';
import { useClubPeopleList } from './useClubPeopleList';
import type { RoleActions } from './MemberActionMenu';
import { AppointSecretaryDialog } from './AppointSecretaryDialog';
import { ClubRemovalDialogs } from './ClubRemovalDialogs';
import { ClubCommitteeSection } from '@/components/committee/ClubCommitteeSection';
import { useClubMembersManager } from './useClubMembersManager';
import { useStepUpPromptPending } from '@/features/step-up/ensureRecentReauth';

const MEMBER_NOUN = ['person', 'people'] as const;

const ROLE_EXPLAINER =
  "Admins manage the club: members, payments and branding. Show secretaries create and run the club's shows. Officer titles print in your premium list and change nothing else.";

const ROLES_UNAVAILABLE_LINE = "Roles couldn't load right now, so everyone is shown";

interface ClubMembersManagerProps {
  clubId: string;
  clubName: string;
}

export const ClubMembersManager: React.FC<ClubMembersManagerProps> = ({ clubId, clubName }) => {
  const {
    people,
    searchQuery,
    setSearchQuery,
    showAddMember,
    setShowAddMember,
    showAssignOfficer,
    setShowAssignOfficer,
    showAppointSecretary,
    setShowAppointSecretary,
    removalDialogs,
    officersQuery,
    showManagersQuery,
    upcomingShowsQuery,
    members,
    activeMemberCount,
    officers,
    showManagers,
    showManagerIds,
    addMemberMutation,
    addOfficerMutation,
    toggleShowAccessMutation,
    membershipRequests,
    roleRequestsProps,
    handleChangeType,
    handleChangeStatus,
    handleRemoveMember,
    handleRemoveOfficer,
    handleToggleShowAccess,
    handleAppointSecretary,
    existingMemberPersonIds,
    rosterLoading,
    rosterError,
    officersUnavailable,
    showAccessUnavailable,
    retryRoster,
  } = useClubMembersManager(clubId);
  const stepUpPromptPending = useStepUpPromptPending();

  // MYK9-2364: one merged list. A source that failed to load is passed as null so its badges read
  // as unknown, never as absent.
  const list = useClubPeopleList({
    clubId,
    members,
    officers: officersUnavailable ? null : officers,
    showManagers: showAccessUnavailable ? null : showManagers,
    searchQuery,
  });
  const [titleFor, setTitleFor] = useState<{ personId: string; name: string } | null>(null);
  const roleActions: RoleActions = {
    onMakeAdmin: list.makeAdmin,
    onRemoveAdmin: list.removeAdmin,
    onSetOfficerTitle: row => {
      if (row.personId) setTitleFor({ personId: row.personId, name: row.name });
    },
    onRemoveOfficer: handleRemoveOfficer,
  };

  // Loading state
  if (rosterLoading) {
    return (
      <div role="status" aria-label="Loading club members" className="space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div className="h-4 w-80 max-w-full animate-pulse rounded-md bg-muted" />
          <div className="h-10 w-32 animate-pulse rounded-md bg-muted" />
        </div>
        <div className="h-10 w-full animate-pulse rounded-md bg-muted" />
        <TableSkeleton rows={5} columns={4} />
      </div>
    );
  }

  // Error state — distinguish a failed load from a genuinely empty roster, so an
  // admin never mistakes "couldn't load" for "no members yet".
  if (rosterError) {
    return (
      <div className="flex items-center justify-center py-12">
        <Card className="border-border ">
          <CardContent className="pt-6 flex flex-col items-center text-center max-w-sm">
            <div className="bg-destructive/10 rounded-full p-4 mb-4">
              <AlertTriangle className="h-8 w-8 text-destructive" />
            </div>
            <h2 className="text-lg font-semibold text-foreground mb-1">
              We couldn&apos;t load your roster
            </h2>
            <p className="text-muted-foreground mb-4">
              Something went wrong reaching the roster. Check your connection and try again.
            </p>
            <Button onClick={retryRoster}>Try again</Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <>
      <div className="space-y-6" aria-label={`${clubName} members`}>
        {/* The task, named for the club: a link here lands with this at the top (MYK9-3004). */}
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
          <div className="space-y-2">
            <h2 className="text-lg font-semibold text-foreground">{clubName} members</h2>
            <div className="flex flex-wrap items-center gap-2">
              <Badge className="bg-primary/10 text-primary border-primary/20">
                {activeMemberCount} active member{activeMemberCount !== 1 ? 's' : ''}
              </Badge>
              {/* No count while the officers query is failed: `officers`
                  falls back to [] there, and "0 officers" is a claim we
                  cannot support. */}
              <Badge className="bg-[color:var(--chip-stone-bg)] text-[color:var(--chip-stone-fg)] border-transparent hover:bg-[color:var(--chip-stone-bg)]">
                {officersUnavailable
                  ? 'Officers unavailable'
                  : `${officers.length} officer${officers.length !== 1 ? 's' : ''}`}
              </Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Use Add to bring someone in as a member, club admin, show secretary or officer.
            </p>
          </div>
          <ClubAddMenu
            onAddMember={() => setShowAddMember(true)}
            onAddAdmin={list.addAdminForm.show}
            onAppointSecretary={() => setShowAppointSecretary(true)}
            onAddOfficer={() => setShowAssignOfficer(true)}
            adminOffline={list.adminsOffline}
            secretariesUnknown={showAccessUnavailable}
          />
        </div>

        {/* Pending requests stay their own card above the list (MYK9-2364). */}
        <ClubRequestsCard membership={membershipRequests.listProps} secretary={roleRequestsProps} />

        <Card className="border border-border rounded-2xl shadow-sm ">
          <CardContent className="space-y-4 p-4 sm:p-6">
            <p className="text-sm text-muted-foreground">{ROLE_EXPLAINER}</p>
            <ClubRoleNotices
              showAccessUnavailable={showAccessUnavailable}
              onRetryShowAccess={() => void showManagersQuery.refetch()}
              officersUnavailable={officersUnavailable}
              onRetryOfficers={() => void officersQuery.refetch()}
              adminsUnavailable={list.adminsUnavailable}
              adminsOffline={list.adminsOffline}
              onRetryAdmins={list.retryAdmins}
              secretaryCount={showManagerIds.size}
              upcomingShowCount={upcomingShowsQuery.data ?? 0}
            />

            {/* Views, search and result line: the list toolkit (docs/plan-list-toolkit.md,
                MYK9-797). No bulk bar: no bulk action was drafted for club members. */}
            <ListViewTabs
              label="Member views"
              views={list.views}
              activeId={list.view}
              onSelect={list.selectView}
              disabled={!list.complete}
            />
            {/* Until every role source loads, search and Status are not offered: everyone
                is shown. Their values stay in the URL and apply once roles load. */}
            {list.complete && (
              <ListFilterBar
                searchValue={searchQuery}
                onSearchChange={setSearchQuery}
                searchPlaceholder="Search people"
                fields={[list.statusField]}
              />
            )}
            {list.complete ? (
              <ListResultLine
                shown={list.filteredRows.length}
                total={list.rows.length}
                noun={MEMBER_NOUN}
                filtered={list.hasActiveFilters}
                // The empty table offers its own Show all button: one button, one place.
                showAllInEmptyState={list.filteredRows.length === 0}
                // One URL update: separate setters would each clone the same snapshot.
                onShowAll={list.showAll}
              />
            ) : (
              <p role="status" className="text-sm text-muted-foreground">
                {ROLES_UNAVAILABLE_LINE}
              </p>
            )}

            <MembersTable
              rows={list.filteredRows}
              roleActions={roleActions}
              searchQuery={searchQuery}
              filtered={list.hasActiveFilters}
              rolesUnavailable={!list.complete}
              onShowAll={list.showAll}
              onAddMember={() => setShowAddMember(true)}
              onChangeType={handleChangeType}
              onChangeStatus={handleChangeStatus}
              onRemove={handleRemoveMember}
              onToggleShowAccess={handleToggleShowAccess}
            />
          </CardContent>
        </Card>

        {/* MYK9-2064: the Event Committee the premium prints, its own card under the list. */}
        <Card className="border border-border rounded-2xl shadow-sm ">
          <CardContent className="p-6">
            <ClubCommitteeSection clubId={clubId} people={people} />
          </CardContent>
        </Card>
      </div>

      <ClubRemovalDialogs {...removalDialogs} />

      <ClubAdminDialogs clubName={clubName} {...list.adminDialogProps} />

      <AddAdminDialog
        // A new key per open starts the form from the kept address without an effect.
        key={list.addAdminForm.open ? `open-${list.addAdminForm.initialEmail}` : 'closed'}
        open={list.addAdminForm.open}
        onClose={list.addAdminForm.close}
        onSubmit={list.addAdminForm.submit}
        initialEmail={list.addAdminForm.initialEmail}
      />

      <AssignOfficerDialog
        // A new key per person (and on close) starts the dialog fresh without an effect.
        key={titleFor?.personId ?? 'closed'}
        open={titleFor !== null}
        onClose={() => setTitleFor(null)}
        onSave={(target, position) =>
          addOfficerMutation.mutate({ ...target, position }, { onSuccess: () => setTitleFor(null) })
        }
        members={members}
        people={people}
        isSaving={addOfficerMutation.isPending}
        fixedPerson={titleFor}
      />

      <AddMemberDialog
        open={showAddMember}
        onClose={() => setShowAddMember(false)}
        onSave={(personId, membershipType) =>
          addMemberMutation.mutate({ personId, membershipType })
        }
        people={people}
        existingMemberIds={existingMemberPersonIds}
        isSaving={addMemberMutation.isPending}
      />

      <AppointSecretaryDialog
        // Remounts per open, so a successful appoint (closed by the parent) leaves no selection.
        key={showAppointSecretary ? 'open' : 'closed'}
        open={showAppointSecretary}
        onClose={() => setShowAppointSecretary(false)}
        onAppoint={handleAppointSecretary}
        people={people}
        appointedIds={showManagerIds}
        isSaving={toggleShowAccessMutation.isPending && !stepUpPromptPending}
      />

      <AssignOfficerDialog
        open={showAssignOfficer}
        onClose={() => setShowAssignOfficer(false)}
        onSave={(target, position) => addOfficerMutation.mutate({ ...target, position })}
        members={members}
        people={people}
        isSaving={addOfficerMutation.isPending}
      />
    </>
  );
};
