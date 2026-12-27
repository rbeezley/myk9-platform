/**
 * Edit show's Judges section: who judges this show, how many classes each has, and the way to
 * add one or assign them to classes (MYK9-3661).
 */
import { useCallback, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Plus, UserCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { useJudgesWithQualifications } from '@/hooks/queries/useJudgesWithQualifications';
import { useAuthContext } from '@/hooks/useAuthContext';
import { PEOPLE_ROUTE_ROLES } from '@/routes/peopleRouteRoles';
import { isQualifiedForOrganization, judgeDisplayName } from '@/features/judges/qualifiedJudges';
import { JudgesWaitForApprovalNote } from '@/features/clubs/DirectoryWaitsForApprovalNote';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import { useEditPanel } from './useEditPanel';
import type { ShowEditFormData } from './ShowEditPanel.types';
import { PanelSection } from './sections/PanelSections';
import { ShowEditAddJudgeDialog } from './ShowEditAddJudge';
import { useShowEditJudgeCreate } from './useShowEditJudgeCreate';
import { AffiliationRoster, AssignedJudgeNote, JudgeAffiliation } from './JudgeAffiliationField';
import { AssignJudgesToClasses, JudgeClassCount } from './JudgeClassAssignments';
import { useJudgeClassCounts } from './useJudgeClassCounts';

/**
 * Whether a judge can be taken off the show, and if not, why. Unchecking removes only show-level
 * rows, so a class row on record (`assignedClasses`) would survive the save and bring them back.
 * That record can outlive the class it names, so what to tell the secretary follows the classes
 * they have now (`counts`, the number shown beside them).
 */
function removalBlock(
  assignment: ShowJudgeAssignment,
  counts: ReadonlyMap<string, number> | null
): string | null {
  if (assignment.hasShowLevelAssignment === true && !assignment.assignedClasses?.length) {
    return null;
  }
  return counts && !counts.get(assignment.judgeId)
    ? 'An earlier class assignment is still on record, so they stay on the show.'
    : 'To remove them, change the judge on each of their classes.';
}

export function ShowEditJudgesSection({
  reached,
  onAssignJudges,
}: {
  /** True once the section has been scrolled to, so its class reads can wait until then. */
  reached: boolean;
  /** Opens Select classes. Without it the link is not offered. */
  onAssignJudges?: (() => void) | undefined;
}) {
  const { data, form } = useEditPanel<ShowEditFormData>();
  const { data: judges = [], isSuccess: judgesLoaded } = useJudgesWithQualifications();
  const classCounts = useJudgeClassCounts(
    reached && typeof data.id === 'string' && data.id.length > 0 ? data.id : undefined
  );

  // Judges qualified for this show's organization. The RULE is shared with Setup →
  // Classes (`isQualifiedForOrganization`) rather than restated here -- the two had
  // already drifted once, and the class judge picker lost the organization test entirely. The
  // projection differs (this section also renders each judge's qualification detail), so
  // only the predicate is shared.
  const availableJudges = useMemo(() => {
    if (!data.organization) return [];

    return judges
      .filter(judge => isQualifiedForOrganization(judge, data.organization))
      .map(judge => ({
        id: judge.id,
        name: judgeDisplayName(judge),
        qualifications: judge.judgeQualifications || [],
      }));
  }, [judges, data.organization]);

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
        const newAssignment: ShowJudgeAssignment = {
          judgeId,
          judgeName,
          assignedDate: new Date().toISOString().split('T')[0],
          availableStartTime: 'Full Day',
          availableEndTime: 'Full Day',
          hasShowLevelAssignment: true,
        };
        const updatedJudges = [...data.assignedJudges, newAssignment];
        form?.setValue('assignedJudges', updatedJudges);
      } else {
        const updatedJudges = data.assignedJudges.filter(judge => judge.judgeId !== judgeId);
        form?.setValue('assignedJudges', updatedJudges);
      }
    },
    [data.assignedJudges, form]
  );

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
                {onAssignJudges && <AssignJudgesToClasses onAssign={onAssignJudges} />}
              </div>
            )}
            {data.organization ? (
              availableJudges.length > 0 || unlistedAssignedJudges.length > 0 ? (
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Select judges qualified for {data.organization} shows:
                  </p>
                  {availableJudges.map(judge => {
                    const assignment = data.assignedJudges.find(aj => aj.judgeId === judge.id);
                    const isAssigned = assignment !== undefined;
                    const blocked = assignment ? removalBlock(assignment, classCounts) : null;

                    return (
                      <div
                        key={judge.id}
                        className="border rounded-xl p-4 bg-muted/30 transition-all duration-200"
                      >
                        <div className="flex items-start gap-3">
                          <Checkbox
                            id={`judge-${judge.id}`}
                            checked={isAssigned}
                            disabled={blocked !== null}
                            onCheckedChange={checked =>
                              handleJudgeToggle(judge.id, judge.name, checked as boolean)
                            }
                          />
                          <div className="flex-1">
                            <label
                              htmlFor={`judge-${judge.id}`}
                              className="font-medium cursor-pointer"
                            >
                              {judge.name}
                            </label>
                            <div className="text-sm text-muted-foreground mt-1">
                              {judge.qualifications
                                .filter(
                                  q => q.organization === data.organization && q.status === 'Active'
                                )
                                .map(q => {
                                  const parts: string[] = [q.organization];
                                  if (q.judgeNumber) parts.push(`#${q.judgeNumber}`);
                                  if (q.showTypes?.length)
                                    parts.push(`· ${q.showTypes.join(', ')}`);
                                  return parts.join(' ');
                                })
                                .join('; ')}
                            </div>

                            {isAssigned && (
                              <>
                                <JudgeClassCount judgeId={judge.id} counts={classCounts} />
                                {blocked && (
                                  <p className="text-sm text-muted-foreground">{blocked}</p>
                                )}
                                <AssignedJudgeNote judgeId={judge.id} />
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {unlistedAssignedJudges.map(aj => {
                    const blocked = removalBlock(aj, classCounts);
                    const removable = blocked === null;
                    return (
                      <div
                        key={aj.judgeId}
                        className="border border-warning rounded-xl p-4 bg-warning/10 transition-all duration-200"
                      >
                        {/* Unchecking only removes show-level rows; a class-only judge must be changed on the class. */}
                        <div className="flex items-start gap-3">
                          {removable && (
                            <Checkbox
                              id={`judge-${aj.judgeId}`}
                              checked
                              onCheckedChange={checked =>
                                handleJudgeToggle(aj.judgeId, aj.judgeName, checked as boolean)
                              }
                            />
                          )}
                          <div className="flex-1">
                            {removable ? (
                              <label
                                htmlFor={`judge-${aj.judgeId}`}
                                className="font-medium cursor-pointer"
                              >
                                {aj.judgeName}
                              </label>
                            ) : (
                              <div className="font-medium">{aj.judgeName}</div>
                            )}
                            <JudgeClassCount judgeId={aj.judgeId} counts={classCounts} />
                            <div className="text-sm text-muted-foreground mt-1">
                              Not qualified for {data.organization} shows. Add an active{' '}
                              {data.organization} qualification to this judge
                              {removable
                                ? ', or uncheck to remove them from this show.'
                                : `. ${blocked}`}
                            </div>
                            {canOpenPeople && (
                              <Link
                                to={`/people/${aj.judgeId}`}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex min-h-[44px] items-center text-sm font-medium text-primary underline mt-2"
                              >
                                Open judge record to add a qualification
                              </Link>
                            )}
                            <JudgeAffiliation judgeId={aj.judgeId} />
                          </div>
                        </div>
                      </div>
                    );
                  })}

                  {data.assignedJudges.length > 0 && (
                    <div className="text-sm text-muted-foreground bg-info/10 p-4 rounded-xl">
                      <strong>{data.assignedJudges.length} judge(s) assigned.</strong> These judges
                      will be available for class assignments when creating trials.
                    </div>
                  )}
                </div>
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
