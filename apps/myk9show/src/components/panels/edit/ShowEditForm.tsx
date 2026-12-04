/**
 * ShowEditForm - Internal form component for ShowEditPanel
 *
 * Renders the tabbed form (Basic Info, Officials, Judges, Fees, Venue & policies, Premium)
 * using the EditPanel context for data and update callbacks.
 */

import React, { useCallback, useEffect, useMemo } from 'react';
import { useEditPanel } from './useEditPanel';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Calendar, Users, UserCheck, DollarSign, FileText, MapPin, Plus } from 'lucide-react';
import { useTemplateStore } from '@/store/templateStore';
import { useClubStore } from '@/store/clubStore';
import { useUserStore } from '@/store/userStore';
import { useJudgesWithQualifications } from '@/hooks/queries/useJudgesWithQualifications';
import { useAuthContext } from '@/hooks/useAuthContext';
import { UserRole } from '@/types/auth-types';
import { isQualifiedForOrganization, judgeDisplayName } from '@/features/judges/qualifiedJudges';
import { ShowOfficialsEditor } from './ShowOfficialsEditor';
import type { PickedEntryMoment } from '@/features/_shared/entryWindowMoment';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { ShowEditFormData } from './ShowEditPanel.types';
import { ShowEditBasicInfoTab } from './ShowEditBasicInfoTab';
import { ShowEditFeesTab } from './ShowEditFeesTab';
import { ShowEditPremiumTab } from './ShowEditPremiumTab';
import { premiumOrgOf } from '@/features/premium/premiumOrg';
import { ShowEditVenueTab } from './ShowEditVenueTab';
import { ShowEditAddJudgeDialog } from './ShowEditAddJudge';
import { useShowEditJudgeCreate } from './useShowEditJudgeCreate';
import { AffiliationRoster, AssignedJudgeNote, JudgeAffiliation } from './JudgeAffiliationField';
import type { ShowEditTab } from '@/components/shows/showEditRoutes';

interface ShowEditFormProps {
  /**
   * The tab showing. The panel owns it (deep links seed it, F4/F12: a class surface
   * with no judges to offer points at the Judges tab, the one place that owns the
   * show's judge roster) so a failed Save can move it (MYK9-931).
   */
  activeTab: ShowEditTab;
  onTabChange: (tab: ShowEditTab) => void;
  /** The show's status when the panel opened; gates the Basic Info tab's
   * "Published" option (MYK9-579). */
  initialStatus?: string | undefined;
  /** The organization saved on the show; the Premium tab's Regenerate builds from it. */
  savedOrganization?: string | undefined;
  /** The show as saved; the Premium tab compares the narrative inputs against it (MYK9-2280). */
  savedFormData?: ShowEditFormData | undefined;
  /** Opens a trial's Edit Trial from the Basic Info tab's show dates (MYK9-2375). */
  onEditTrial?: ((trialId: string) => void) | undefined;
  /** Passed to the Premium tab: true while a Regenerate is pending (MYK9-2144). */
  onPremiumPendingChange?: ((pending: boolean) => void) | undefined;
  onPremiumEditedChange?: ((edited: boolean) => void) | undefined;
}

export const ShowEditForm: React.FC<ShowEditFormProps> = ({
  activeTab,
  onTabChange,
  initialStatus,
  savedOrganization,
  savedFormData,
  onEditTrial,
  onPremiumPendingChange,
  onPremiumEditedChange,
}) => {
  const { data, form } = useEditPanel<ShowEditFormData>();

  // Store data
  const { templates } = useTemplateStore();
  const { clubs, loadClubs } = useClubStore();
  const { people, loadUsers } = useUserStore();
  const { data: judges = [], isSuccess: judgesLoaded } = useJudgesWithQualifications();

  // Ensure clubs and people are loaded when the form opens
  useEffect(() => {
    if (clubs.length === 0) loadClubs();
    if (people.length === 0) loadUsers();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- load once on mount

  // Handle input changes
  const handleInputChange = useCallback(
    (field: keyof ShowEditFormData) =>
      (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        form?.setValue(field, e.target.value);
      },
    [form]
  );

  // Handle select changes
  const handleSelectChange = useCallback(
    (field: keyof ShowEditFormData) => (value: string) => {
      form?.setValue(field, value);
    },
    [form]
  );

  // MYK9-2679: the picked day and typed time, as chosen; a cleared side keeps its time.
  const handleEntryMomentChange = useCallback(
    (side: 'Open' | 'Close') => (moment: PickedEntryMoment | undefined) => {
      form?.setValue(`entry${side}Date`, moment?.day ?? '');
      if (moment) form?.setValue(`entry${side}Time`, moment.time);
      form?.touchField(`entry${side}Date`);
    },
    [form]
  );

  // Handle checkbox changes
  const handleCheckboxChange = useCallback(
    (field: keyof ShowEditFormData) => (checked: boolean) => {
      form?.setValue(field, checked);
    },
    [form]
  );

  const handleValueChange = useCallback(
    <K extends keyof ShowEditFormData>(field: K) =>
      (value: ShowEditFormData[K]) => {
        form?.setValue(field, value);
      },
    [form]
  );

  // Get available show types from active templates
  const availableShowTypes = useMemo(() => {
    const showTypesSet = new Set<string>();

    templates
      .filter(template => template.isActive)
      .forEach(template => {
        let trialType: string;
        if (typeof template.trialType === 'object') {
          trialType = String(Object.values(template.trialType)[0] || '');
        } else {
          trialType = String(template.trialType || '');
        }

        if (trialType && trialType.trim() !== '') {
          showTypesSet.add(trialType);
        }
      });

    return Array.from(showTypesSet).sort();
  }, [templates]);

  // Judges qualified for this show's organization. The RULE is shared with Setup →
  // Classes (`isQualifiedForOrganization`) rather than restated here -- the two had
  // already drifted once, and the class judge picker lost the organization test entirely. The
  // projection differs (this tab also renders each judge's qualification detail), so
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
  // Same roles as the /people/:id route guard; others would land on an access-denied page.
  const { hasRole } = useAuthContext();
  const canOpenPeople = hasRole(UserRole.SECRETARY) || hasRole(UserRole.SITE_ADMIN);

  // Only meaningful once the qualification read has succeeded: while loading, or
  // after a failed read, `judges` is empty and would wrongly flag every judge.
  const unlistedAssignedJudges = useMemo(
    () =>
      judgesLoaded
        ? data.assignedJudges.filter(aj => !availableJudges.some(j => j.id === aj.judgeId))
        : [],
    [judgesLoaded, data.assignedJudges, availableJudges]
  );

  // The create-then-assign operation and its modal dialog are owned here, above
  // the Tabs, so they do not depend on the Judges tab staying mounted.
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
    <div className="space-y-6 p-6">
      <Tabs
        value={activeTab}
        onValueChange={value => onTabChange(value as ShowEditTab)}
        className="w-full"
      >
        <TabsList className="flex w-full justify-start overflow-x-auto bg-transparent bg-gradient-to-r from-muted/50 to-muted/30 border border-border/30 rounded-xl p-1 transition-all duration-300 ease-out">
          <TabsTrigger
            value="basic"
            className="shrink-0 gap-2 rounded-lg transition-all duration-300"
          >
            <Calendar className="h-4 w-4" />
            Basic Info
          </TabsTrigger>
          <TabsTrigger
            value="personnel"
            className="shrink-0 gap-2 rounded-lg transition-all duration-300"
          >
            <Users className="h-4 w-4" />
            Officials
          </TabsTrigger>
          <TabsTrigger
            value="judges"
            className="shrink-0 gap-2 rounded-lg transition-all duration-300"
          >
            <UserCheck className="h-4 w-4" />
            Judges
          </TabsTrigger>
          <TabsTrigger
            value="fees"
            className="shrink-0 gap-2 rounded-lg transition-all duration-300"
          >
            <DollarSign className="h-4 w-4" />
            Fees
          </TabsTrigger>
          <TabsTrigger
            value="venue"
            className="shrink-0 gap-2 rounded-lg transition-all duration-300"
          >
            <MapPin className="h-4 w-4" />
            Venue &amp; policies
          </TabsTrigger>
          <TabsTrigger
            value="premium"
            className="shrink-0 gap-2 rounded-lg transition-all duration-300"
          >
            <FileText className="h-4 w-4" />
            Premium
          </TabsTrigger>
        </TabsList>

        {/* Basic Information Tab */}
        <ShowEditBasicInfoTab
          data={data}
          form={form}
          availableShowTypes={availableShowTypes}
          clubs={clubs}
          handleInputChange={handleInputChange}
          handleSelectChange={handleSelectChange}
          handleEntryMomentChange={handleEntryMomentChange}
          initialStatus={initialStatus}
          onEditTrial={onEditTrial}
        />

        {/* Personnel Tab */}
        <TabsContent
          value="personnel"
          className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Users className="h-5 w-5" />
                Officials
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {data.id ? (
                <ShowOfficialsEditor showId={data.id as string} />
              ) : (
                <p className="text-sm text-muted-foreground">
                  Save the show first to assign officials.
                </p>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Judges Tab */}
        <TabsContent
          value="judges"
          className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <UserCheck className="h-5 w-5" />
                Judge Assignments
              </CardTitle>
            </CardHeader>
            <CardContent>
              <AffiliationRoster />
              {judgeCreate.supportedOrg && (
                <Button
                  type="button"
                  variant="outline"
                  className="mb-4"
                  onClick={() => judgeCreate.onOpenChange(true)}
                >
                  <Plus className="h-4 w-4" aria-hidden="true" />
                  Add a new judge
                </Button>
              )}
              {data.organization ? (
                availableJudges.length > 0 || unlistedAssignedJudges.length > 0 ? (
                  <div className="space-y-4">
                    <p className="text-sm text-muted-foreground">
                      Select judges qualified for {data.organization} shows:
                    </p>
                    {availableJudges.map(judge => {
                      const isAssigned = data.assignedJudges.some(aj => aj.judgeId === judge.id);

                      return (
                        <div
                          key={judge.id}
                          className="border rounded-xl p-4 bg-muted/30 transition-all duration-200"
                        >
                          <div className="flex items-start gap-3">
                            <Checkbox
                              id={`judge-${judge.id}`}
                              checked={isAssigned}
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
                                    q =>
                                      q.organization === data.organization && q.status === 'Active'
                                  )
                                  .map(q => {
                                    const parts: string[] = [q.organization];
                                    if (q.judgeNumber) parts.push(`#${q.judgeNumber}`);
                                    if (q.showTypes?.length)
                                      parts.push(`— ${q.showTypes.join(', ')}`);
                                    return parts.join(' ');
                                  })
                                  .join('; ')}
                              </div>

                              {isAssigned && <AssignedJudgeNote judgeId={judge.id} />}
                            </div>
                          </div>
                        </div>
                      );
                    })}

                    {unlistedAssignedJudges.map(aj => {
                      // Unchecking removes only show-level rows. Offer it only when no class
                      // row would survive the save and reappear on reload.
                      const removable =
                        aj.hasShowLevelAssignment === true && !aj.assignedClasses?.length;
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
                              <div className="text-sm text-muted-foreground mt-1">
                                Not qualified for {data.organization} shows. Add an active{' '}
                                {data.organization} qualification to this judge
                                {removable
                                  ? ', or uncheck to remove them from this show.'
                                  : '. They are still assigned to a class, so change that class’s judge to remove them.'}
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
                        <strong>{data.assignedJudges.length} judge(s) assigned.</strong> These
                        judges will be available for class assignments when creating trials.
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
                  <h3 className="text-lg font-medium text-foreground mb-2">
                    Select Show Type First
                  </h3>
                  <p>Select a show type in the Basic Info tab to see available judges.</p>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Fees Tab */}
        <ShowEditFeesTab data={data} form={form} handleCheckboxChange={handleCheckboxChange} />

        <ShowEditVenueTab
          showId={typeof data.id === 'string' && data.id.length > 0 ? data.id : undefined}
          showStatus={initialStatus ?? data.status}
          isActive={activeTab === 'venue'}
        />

        <ShowEditPremiumTab
          data={data}
          clubId={data.clubId}
          showOrg={premiumOrgOf(data.organization)}
          savedOrganization={savedOrganization}
          savedFormData={savedFormData}
          isActive={activeTab === 'premium'}
          handleCheckboxChange={handleCheckboxChange}
          handleValueChange={handleValueChange}
          {...(onPremiumPendingChange ? { onPremiumPendingChange } : {})}
          {...(onPremiumEditedChange ? { onPremiumEditedChange } : {})}
        />
      </Tabs>
      {judgeCreate.supportedOrg && (
        <ShowEditAddJudgeDialog
          organization={judgeCreate.supportedOrg}
          open={judgeCreate.open}
          onOpenChange={judgeCreate.onOpenChange}
          onCreate={judgeCreate.createAndAssignJudge}
        />
      )}
    </div>
  );
};
