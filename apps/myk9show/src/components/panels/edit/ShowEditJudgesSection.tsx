/**
 * Edit show's Judges section: who judges this show, how many classes each has, and the way to
 * add one or assign them to classes (MYK9-3661).
 */
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Plus, UserCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useJudgesWithQualifications } from '@/hooks/queries/useJudgesWithQualifications';
import { useAuthContext } from '@/hooks/useAuthContext';
import { PEOPLE_ROUTE_ROLES } from '@/routes/peopleRouteRoles';
import { toListedJudges } from '@/features/judges/listedJudges';
import { JudgesWaitForApprovalNote } from '@/features/clubs/DirectoryWaitsForApprovalNote';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import { useEditPanel } from './useEditPanel';
import type { ShowEditFormData } from './ShowEditPanel.types';
import { PanelSection } from './sections/PanelSections';
import { ShowEditAddJudgeDialog } from './ShowEditAddJudge';
import { useShowEditJudgeCreate } from './useShowEditJudgeCreate';
import { AffiliationRoster } from './JudgeAffiliationField';
import { AssignJudgesToClasses } from './JudgeClassAssignments';
import { ShowEditJudgeList } from './ShowEditJudgeList';
import { useJudgeClassCounts } from './useJudgeClassCounts';

/** `onAdded` hands back a judge the panel saved to the show. */
export type OpenAssignJudges = (
  ticked: ShowJudgeAssignment[],
  onAdded: (judge: { judgeId: string; judgeName: string }) => void
) => void;

const showLevelAssignment = (judgeId: string, judgeName: string): ShowJudgeAssignment => ({
  judgeId,
  judgeName,
  assignedDate: new Date().toISOString().split('T')[0],
  availableStartTime: 'Full Day',
  availableEndTime: 'Full Day',
  hasShowLevelAssignment: true,
});

export function ShowEditJudgesSection({
  reached,
  savedOrganization,
  onAssignJudges,
}: {
  /** True once the section has been scrolled to, so its class reads can wait until then. */
  reached: boolean;
  /** The show type saved on the show, which its classes still belong to. */
  savedOrganization?: string | undefined;
  /** Opens the Assign judges panel with the judges ticked here. Without it, no button. */
  onAssignJudges?: OpenAssignJudges | undefined;
}) {
  const { data, form } = useEditPanel<ShowEditFormData>();
  const { data: judges = [], isSuccess: judgesLoaded } = useJudgesWithQualifications();
  const classCounts = useJudgeClassCounts(
    reached && typeof data.id === 'string' && data.id.length > 0 ? data.id : undefined
  );

  // Judges qualified for this show's organization, by the rule Setup → Classes and the Assign
  // judges panel share.
  const availableJudges = useMemo(
    () => toListedJudges(judges, data.organization),
    [judges, data.organization]
  );

  // Assignments the list above cannot show (judge no longer qualified for this org).
  // They still count toward "N judge(s) assigned", so they must stay visible and removable.
  // The link opens a judge's record, which belongs to no show: it reads the
  // /people/:id route's own admission list, so it shows exactly when the route
  // admits (MYK9-2634; a show-scoped check here would disagree with the route).
  const { hasRole } = useAuthContext();
  const canOpenPeople = PEOPLE_ROUTE_ROLES.some(role => hasRole(role));

  // Only meaningful once the qualification read has succeeded: while loading, or
  // after a failed read, `judges` is empty and would wrongly flag every judge.
  const unlistedAssignedJudges = useMemo(
    () =>
      judgesLoaded
        ? data.assignedJudges.filter(aj => !availableJudges.some(j => j.id === aj.judgeId))
        : [],
    [judgesLoaded, data.assignedJudges, availableJudges]
  );

  // The create-then-assign operation and its modal dialog.
  const judgeCreate = useShowEditJudgeCreate(form, data.organization);

  // Handle judge assignment toggle
  const handleJudgeToggle = useCallback(
    (judgeId: string, judgeName: string, checked: boolean) => {
      if (checked) {
        const updatedJudges = [...data.assignedJudges, showLevelAssignment(judgeId, judgeName)];
        form?.setValue('assignedJudges', updatedJudges);
      } else {
        const updatedJudges = data.assignedJudges.filter(judge => judge.judgeId !== judgeId);
        form?.setValue('assignedJudges', updatedJudges);
      }
    },
    [data.assignedJudges, form]
  );

  const openAssignJudges = () => {
    const ticked = data.assignedJudges;
    onAssignJudges?.(ticked, ({ judgeId, judgeName }) => {
      // The same entry on both sides: a tick made here before is now saved, not pending.
      const entry =
        ticked.find(judge => judge.judgeId === judgeId) ?? showLevelAssignment(judgeId, judgeName);
      form?.markSaved('assignedJudges', current =>
        current.some(judge => judge.judgeId === judgeId)
          ? current.map(judge => (judge.judgeId === judgeId ? entry : judge))
          : [...current, entry]
      );
    });
  };

  return (
    <>
      <PanelSection section="judges" aria-label="Judges">
        <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <UserCheck className="h-5 w-5" />
              Judge Assignments
            </CardTitle>
          </CardHeader>
          <CardContent>
            <AffiliationRoster />
            <JudgesWaitForApprovalNote className="mb-4" />
            {(judgeCreate.supportedOrg || onAssignJudges) && (
              <div className="mb-4 flex flex-wrap items-start gap-3">
                {judgeCreate.supportedOrg && (
                  <Button
                    type="button"
                    variant="outline"
                    size="touch"
                    onClick={() => judgeCreate.onOpenChange(true)}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Add a new judge
                  </Button>
                )}
                {onAssignJudges && (
                  <AssignJudgesToClasses
                    onAssign={openAssignJudges}
                    needsSave={
                      savedOrganization !== undefined && data.organization !== savedOrganization
                    }
                  />
                )}
              </div>
            )}
            {data.organization ? (
              availableJudges.length > 0 || unlistedAssignedJudges.length > 0 ? (
                <ShowEditJudgeList
                  organization={data.organization}
                  judges={availableJudges}
                  unlisted={unlistedAssignedJudges}
                  assigned={data.assignedJudges}
                  classCounts={classCounts}
                  canOpenPeople={canOpenPeople}
                  onToggle={handleJudgeToggle}
                />
              ) : (
                <div className="text-sm text-muted-foreground bg-warning/10 p-4 rounded-xl">
                  <p className="mb-2">No qualified judges found for {data.organization} shows.</p>
                  <p className="text-xs">
                    A person becomes selectable here once they hold an active {data.organization}{' '}
                    judge qualification.
                  </p>
                  {/*
                  This used to end at "add judge qualifications to people in the Users
                  section" -- prose naming a screen, with no way to reach it. That is the
                  same dead end as F4/F12 one hop further on: a secretary sent here by
                  the "Add a judge" link would arrive and be told to go somewhere else
                  again. Make it a link.
                */}
                  <Button asChild variant="outline" size="sm" className="mt-3">
                    <Link to="/people" className="gap-2">
                      <UserCheck className="h-4 w-4" />
                      Manage judge qualifications
                    </Link>
                  </Button>
                </div>
              )
            ) : (
              <div className="text-sm text-muted-foreground text-center py-8">
                <UserCheck className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="text-lg font-medium text-foreground mb-2">Select Show Type First</h3>
                <p>Select a show type under Basic Info to see available judges.</p>
              </div>
            )}
          </CardContent>
        </Card>
      </PanelSection>
      {judgeCreate.supportedOrg && (
        <ShowEditAddJudgeDialog
          organization={judgeCreate.supportedOrg}
          open={judgeCreate.open}
          onOpenChange={judgeCreate.onOpenChange}
          onCreate={judgeCreate.createAndAssignJudge}
        />
      )}
    </>
  );
}
