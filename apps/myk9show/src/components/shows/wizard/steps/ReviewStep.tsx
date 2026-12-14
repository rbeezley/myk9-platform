import { WIZARD_STEP } from '@/store/wizardSteps';
import {
  getReviewBlockingErrors,
  type ValidationScope,
} from '@/pages/secretary/ShowCreationWizard/showCreationWizardValidation';
import { TO_BE_ANNOUNCED_LABEL } from '@/lib/format/fallbackLabels';
import { trialScheduleLabel } from '@/components/trials/trialDateTime';
import { isWizardStepAllowed } from '@/pages/secretary/ShowCreationWizard/show-creation-wizard-types';
import React, { useEffect, useMemo } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Calendar, Trophy, Edit, Building2, FileText, Users } from 'lucide-react';
import { toast } from 'sonner';
import { useWizardStore } from '@/store/wizardStore';
import { useClubStore } from '@/store/clubStore';
import { useResolvePersonName } from '@/hooks/useResolvePersonName';
import { format } from 'date-fns';
import { formatFee } from '@/utils/format';
import { printableDayOfFee } from '@/features/_shared/dayOfFee';
import { formatTrialTypeLabel } from '@/types/template.types';
import { countLabel } from '@/utils/pluralize';
import type { WizardTrialView } from '@/utils/wizardTrialNames';
import { ReviewStepActions } from './ReviewStepActions';
import { ReviewClassFees } from './ReviewClassFees';
import { ReviewJuniorHandlerFee } from './ReviewJuniorHandlerFee';
import { ReviewErrorCard, ReviewReadinessNotices } from './ReviewNoticeCards';
import { entryPick, formatEntryPick } from '@/features/_shared/entryWindowPick';

interface ReviewStepProps {
  className?: string;
  isLoading?: boolean;
  onCreateShow?: () => void;
  onBack?: () => void;
  /** Override for the create button label. Defaults to "Add Show". */
  submitLabel?: string;
  /**
   * True when the show's existing officials could not be READ. The wizard draft
   * starts with empty officials arrays, so without this an unreadable list is
   * indistinguishable from an empty one -- and the blocking errors below would
   * demand a chairman and secretary the show may already have, with no way for
   * the secretary to see them.
   */
  officialsUnknown?: boolean | undefined;
  /** Shared naming and show-level trial context created by the wizard page. */
  trialView: WizardTrialView;
  /** What Review must satisfy; `class-selection` (add-classes) evaluates only the class rules. */
  scope?: ValidationScope;
  /** The id of the show being edited, when it already exists: its list comes from the server. */
  existingShowId?: string | undefined;
}

const { BASICS, TRIALS, CLASSES, REVIEW } = WIZARD_STEP;

export const ReviewStep: React.FC<ReviewStepProps> = ({
  className,
  isLoading = false,
  onCreateShow,
  onBack,
  submitLabel = 'Add Show',
  officialsUnknown = false,
  trialView,
  scope = 'full',
  existingShowId,
}) => {
  const { show, trials, judgeDetails, markStepCompleted, setCurrentStep, allowedSteps } =
    useWizardStore();
  const dayOfFee = printableDayOfFee(show.dayOfShowFee);
  // MYK9-2679: the entry window as picked, so Review prints the day and time that will be saved.
  const entryOpen = entryPick(show.entryOpenDate, show.entryOpenTime, 'open');
  const entryClose = entryPick(show.entryCloseDate, show.entryCloseTime, 'close');
  // Edit modes can lock steps (add-classes: no Basics..Trials). Their edit links and
  // the notices that only link to them are not offered, rather than rendered as dead buttons.
  const canEditDetails = scope === 'full' && isWizardStepAllowed(allowedSteps, BASICS);
  const canEditTrials = isWizardStepAllowed(allowedSteps, TRIALS);
  const { clubs } = useClubStore();
  const resolvePersonName = useResolvePersonName();
  const effectiveTrialNames = useMemo(
    () => trials.map(trial => trialView.effectiveNamesByTrialId.get(trial.id) ?? ''),
    [trials, trialView]
  );

  // Blocking issues are already listed in the error card above; this names them
  // at the moment of action so the refusal is explained rather than silent.

  // Calculate summary stats
  const totalClasses = trials.reduce((sum, trial) => sum + trial.classes.length, 0);
  const totalJudges = show.judgeIds.length;

  // Derive validation errors from current state (no useState needed). One choke point shared
  // with the step validators; add-classes only ever evaluates the class rules.
  const errors = useMemo(
    () =>
      getReviewBlockingErrors({
        show,
        trials,
        officialsUnknown,
        scope,
        trialNameOf: id => trialView.effectiveNamesByTrialId.get(id) ?? '',
      }),
    [show, trials, officialsUnknown, scope, trialView]
  );

  const reportBlockingErrors = () => {
    const [first] = errors;
    toast.error(
      errors.length === 1
        ? `${first} — fix that before creating this show.`
        : `${errors.length} things still need attention, starting with: ${first}.`
    );
  };

  const handleCreateShowGuarded = () => {
    if (errors.length > 0) {
      reportBlockingErrors();
      return;
    }
    onCreateShow?.();
  };

  // Mark step complete when valid
  useEffect(() => {
    if (errors.length === 0) {
      markStepCompleted(REVIEW);
    }
  }, [errors.length, markStepCompleted]);

  // Count unique judges assigned across all trials
  const assignedJudgeIds = trials.flatMap(trial =>
    trial.classes.map(cls => cls.judgeId).filter(Boolean)
  );
  const uniqueAssignedJudges = new Set(assignedJudgeIds).size;
  const classesWithJudges = assignedJudgeIds.length;

  // Pool judges (selected on Show Details) who were never assigned to a class.
  // The wizard writes CLASS-LEVEL judge_assignments, and the judge dashboard is
  // class-centric, so an unassigned pool judge will not see this show. Surface a
  // non-blocking warning — this is allowed (validation never requires per-class
  // judges), but the secretary should know before saving.
  const assignedJudgeIdSet = new Set(assignedJudgeIds);
  const unassignedPoolJudgeNames = show.judgeIds
    .filter(id => !assignedJudgeIdSet.has(id))
    .map(id => judgeDetails[id]?.name || 'Unknown Judge');

  // Find Shows plots only pinned venues, so a typed address alone hides the show there.
  const missingVenuePin =
    Boolean(show.location?.trim()) && (show.latitude == null || show.longitude == null);

  return (
    <div className={className}>
      <div className="space-y-6">
        <div className="max-w-6xl mx-auto space-y-6">
          {/* Validation Errors */}
          {errors.length > 0 && <ReviewErrorCard errors={errors} />}

          <ReviewReadinessNotices
            unassignedPoolJudgeNames={unassignedPoolJudgeNames}
            clubId={show.clubId || undefined}
            entryOpenDate={show.entryOpenDate}
            entryCloseDate={show.entryCloseDate}
            entryOpenTime={show.entryOpenTime}
            entryCloseTime={show.entryCloseTime}
            timezone={show.timezone}
            missingVenuePin={missingVenuePin}
            canEditDetails={canEditDetails}
            existingShowId={existingShowId}
            onGoToStep={setCurrentStep}
          />

          {/* Overview Stats — flat warm-paper summary; ink counts on card-white,
              no saturated gradients (DESIGN.md: warm-paper palette, not cold glass). */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
            {/* Trials Card */}
            <div className="relative overflow-hidden rounded-xl border border-border bg-card p-6 shadow-sm">
              <Calendar className="absolute -right-3 -bottom-3 h-20 w-20 text-muted-foreground/10" />
              <div className="relative">
                <p className="text-sm font-medium text-muted-foreground">Trials</p>
                <p className="text-4xl font-bold mt-1 text-foreground">{trials.length}</p>
              </div>
            </div>

            {/* Classes Card */}
            <div className="relative overflow-hidden rounded-xl border border-border bg-card p-6 shadow-sm">
              <Trophy className="absolute -right-3 -bottom-3 h-20 w-20 text-muted-foreground/10" />
              <div className="relative">
                <p className="text-sm font-medium text-muted-foreground">Classes</p>
                <p className="text-4xl font-bold mt-1 text-foreground">{totalClasses}</p>
              </div>
            </div>

            {/* Show Dates Card */}
            <div className="relative overflow-hidden rounded-xl border border-border bg-card p-6 shadow-sm">
              <Calendar className="absolute -right-3 -bottom-3 h-20 w-20 text-muted-foreground/10" />
              <div className="relative">
                <p className="text-sm font-medium text-muted-foreground">Show Dates</p>
                <p className="text-lg font-bold mt-1 text-foreground">
                  {show.startDate
                    ? format(new Date(show.startDate), 'MMM d')
                    : TO_BE_ANNOUNCED_LABEL}
                  {show.endDate && show.endDate !== show.startDate && (
                    <span> – {format(new Date(show.endDate), 'MMM d')}</span>
                  )}
                </p>
              </div>
            </div>

            {/* Entry Window Card */}
            <div className="relative overflow-hidden rounded-xl border border-border bg-card p-6 shadow-sm">
              <FileText className="absolute -right-3 -bottom-3 h-20 w-20 text-muted-foreground/10" />
              <div className="relative">
                <p className="text-sm font-medium text-muted-foreground">Entry Window</p>
                <p className="text-lg font-bold mt-1 text-foreground">
                  {entryOpen ? formatEntryPick(entryOpen, 'MMM d', false) : TO_BE_ANNOUNCED_LABEL}
                  {entryClose && <span> – {formatEntryPick(entryClose, 'MMM d', false)}</span>}
                </p>
              </div>
            </div>

            {/* Judges Card */}
            <div className="relative overflow-hidden rounded-xl border border-border bg-card p-6 shadow-sm">
              <Users className="absolute -right-3 -bottom-3 h-20 w-20 text-muted-foreground/10" />
              <div className="relative">
                {/* F5: this used to read uniqueAssignedJudges/totalJudges -- judges
                    USED over judges ADDED -- under the label "Judges Assigned". Two
                    classes sharing one judge showed 1/1, and a show with no judges and
                    two uncovered classes showed 0/0, which reads as complete. A
                    readiness tile has to count the thing that must be covered, so it
                    now counts classes, agreeing with the "n of m classes need judges"
                    line below rather than contradicting it. */}
                <p className="text-sm font-medium text-muted-foreground">Classes with a Judge</p>
                <p className="text-4xl font-bold mt-1 text-foreground">
                  {classesWithJudges}
                  <span className="text-2xl text-muted-foreground">/{totalClasses}</span>
                </p>
                <p className="text-xs text-muted-foreground mt-1">
                  {countLabel(uniqueAssignedJudges, 'judge')} of {countLabel(totalJudges, 'judge')}{' '}
                  added
                </p>
              </div>
            </div>
          </div>

          {/* Show Details */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Building2 className="h-5 w-5" />
                  Show Details
                </div>
                {canEditDetails && (
                  <Button variant="ghost" size="sm" onClick={() => setCurrentStep(BASICS)}>
                    <Edit className="h-4 w-4 mr-1" />
                    Edit
                  </Button>
                )}
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="grid grid-cols-1 md:grid-cols-4 gap-6">
                <div>
                  <div className="text-sm text-muted-foreground">Show Name</div>
                  <div className="text-foreground font-medium">{show.name}</div>
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Organization</div>
                  <div className="text-foreground font-medium">{show.organization}</div>
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Start Date</div>
                  <div className="text-foreground font-medium">
                    {show.startDate && format(new Date(show.startDate), "MMM d, yyyy 'at' h:mm a")}
                  </div>
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">End Date</div>
                  <div className="text-foreground font-medium">
                    {show.endDate && format(new Date(show.endDate), "MMM d, yyyy 'at' h:mm a")}
                  </div>
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Location</div>
                  <div className="text-foreground font-medium">
                    {show.location || 'Not specified'}
                  </div>
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Chair</div>
                  <div className="text-foreground font-medium">
                    {resolvePersonName(show.officials.chairman[0])}
                  </div>
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Secretary</div>
                  <div className="text-foreground font-medium">
                    {resolvePersonName(show.officials.secretary[0])}
                  </div>
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Host Club</div>
                  <div className="text-foreground font-medium">
                    {clubs.find(c => c.id === show.clubId)?.name || 'Not specified'}
                  </div>
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Entry Open</div>
                  <div className="text-foreground font-medium">
                    {entryOpen && formatEntryPick(entryOpen, 'MMM d, yyyy')}
                  </div>
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Entry Close</div>
                  <div className="text-foreground font-medium">
                    {entryClose && formatEntryPick(entryClose, 'MMM d, yyyy')}
                  </div>
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Pre-Entry Fee</div>
                  <div className="text-foreground font-medium">{formatFee(show.preEntryFee)}</div>
                </div>

                <div>
                  <div className="text-sm text-muted-foreground">Day-of-Show Fee</div>
                  <div className="text-foreground font-medium">
                    {/* A blank or 0 day-of fee follows the pre-entry fee; never "$0.00" (MYK9-2644). */}
                    {dayOfFee === null ? 'None (pre-entry fee applies)' : formatFee(dayOfFee)}
                  </div>
                </div>

                <ReviewJuniorHandlerFee show={show} />
              </div>
            </CardContent>
          </Card>

          {/* Consolidated Trials & Classes Review */}
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Trophy className="h-5 w-5" />
                  Trials & Classes Review
                </div>
                <div className="flex gap-2">
                  {canEditTrials && (
                    <Button variant="ghost" size="sm" onClick={() => setCurrentStep(TRIALS)}>
                      <Edit className="h-4 w-4 mr-1" />
                      Edit Trials
                    </Button>
                  )}
                  <Button variant="ghost" size="sm" onClick={() => setCurrentStep(CLASSES)}>
                    <Edit className="h-4 w-4 mr-1" />
                    Edit Classes
                  </Button>
                </div>
              </CardTitle>
            </CardHeader>
            <CardContent>
              <div className="space-y-6">
                {trials.map((trial, trialIndex) => (
                  <div key={trial.id} className="border rounded-lg p-5 bg-muted/30">
                    {/* Trial Header */}
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-3">
                        <Badge variant="outline" className="bg-background">
                          Trial {trialIndex + 1}
                        </Badge>
                        <h4 className="font-semibold text-lg">{effectiveTrialNames[trialIndex]}</h4>
                      </div>
                    </div>

                    {/* Trial Details */}
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-6 mb-4">
                      <div>
                        <div className="text-sm text-muted-foreground">Date & Time</div>
                        <div className="text-foreground font-medium">
                          {trialScheduleLabel(trial)}
                        </div>
                      </div>
                      <div>
                        <div className="text-sm text-muted-foreground">Trial Type</div>
                        <div className="text-foreground font-medium">
                          {formatTrialTypeLabel(trial.trialType)}
                        </div>
                      </div>
                      {show.organization !== 'UKC' && (
                        <div>
                          <div className="text-sm text-muted-foreground">Event Number</div>
                          <div className="text-foreground font-medium">
                            {trial.eventNumber ? `#${trial.eventNumber}` : 'Not set'}
                          </div>
                        </div>
                      )}
                      <div>
                        <div className="text-sm text-muted-foreground">Classes</div>
                        <div className="text-foreground font-medium">{trial.classes.length}</div>
                      </div>
                    </div>

                    {/* Classes Grid */}
                    {trial.classes.length > 0 ? (
                      <div className="space-y-3">
                        <h5 className="font-medium text-sm text-foreground">
                          Classes & Judge Assignments
                        </h5>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                          {trial.classes.map((cls, index) => {
                            const judgeId = cls.judgeId;
                            const judge =
                              judgeId && judgeDetails[judgeId] ? judgeDetails[judgeId] : null;
                            const isUnassigned = !judge;

                            return (
                              <div key={index} className="bg-card border p-3 rounded-lg shadow-sm">
                                <div className="space-y-2">
                                  <div className="font-medium text-sm">
                                    {(cls.customizations?.className as string) || 'Class Name'}
                                  </div>
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs text-muted-foreground">Judge:</span>
                                    <Badge
                                      variant={isUnassigned ? 'destructive' : 'default'}
                                      className="text-xs"
                                    >
                                      {judge ? judge.name : 'Unassigned'}
                                    </Badge>
                                  </div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    ) : (
                      <div className="text-center py-6 bg-card rounded-lg border">
                        <Trophy className="h-8 w-8 text-muted-foreground mx-auto mb-2" />
                        <p className="text-sm text-muted-foreground">
                          No classes configured for this trial
                        </p>
                      </div>
                    )}

                    {/* Trial Summary */}
                    <div className="mt-4 pt-3 border-t border-border">
                      <div className="grid grid-cols-3 gap-4 text-center">
                        <div>
                          <div className="text-lg font-semibold text-info ">
                            {trial.classes.length}
                          </div>
                          <div className="text-xs text-muted-foreground">Classes</div>
                        </div>
                        <div>
                          <div className="text-lg font-semibold text-success">
                            {
                              trial.classes.filter(cls => cls.judgeId && judgeDetails[cls.judgeId])
                                .length
                            }
                          </div>
                          <div className="text-xs text-muted-foreground">Assigned</div>
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>

          {!existingShowId && (
            <ReviewClassFees trials={trials} showFee={show.preEntryFee} onEdit={setCurrentStep} />
          )}
          <ReviewStepActions
            errorCount={errors.length}
            showName={show.name}
            trialCount={trials.length}
            totalClasses={totalClasses}
            totalJudges={totalJudges}
            classesWithJudges={classesWithJudges}
            isLoading={isLoading}
            submitLabel={submitLabel}
            onBack={onBack}
            onCreateShow={handleCreateShowGuarded}
          />
        </div>
      </div>
    </div>
  );
};

export default ReviewStep;
