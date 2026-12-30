import React, { useCallback, useMemo } from 'react';
import { CalendarDays, ClipboardCheck, DollarSign } from 'lucide-react';
import { useEditPanel } from './useEditPanel';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useShowStore } from '@/store/showStore';
import { cn } from '@/lib/utils';
import { FormField } from '@/components/common/FormField';
import type {
  CurrentClassJudge,
  OutgoingJudge,
  TrialClassEditFormData,
} from './ClassEditPanel.types';
import { useLiveJudgeSync } from './useLiveJudgeSync';
import { ClassWaitlistFields } from './ClassWaitlistFields';
import { ClassEntryFeeField } from './ClassEntryFeeField';
import { ClassRingField } from './ClassRingField';
import { ClassJudgingTimeField } from './ClassJudgingTimeField';
import { ClassTimeLimitButton } from './ClassTimeLimitButton';
import { ClassFormSlotsContext } from './classFormSlots';
import { NoJudgesNotice } from '@/components/shows/NoJudgesNotice';
import { getJudgeNameById } from '@/utils/buildAssignedJudges';
import { formatJudgeAvailabilityWindow } from '@/utils/classJudgeDisplay';
import { JudgeChangeWarning } from '@/components/classes/JudgeChangeWarning';
import { resolveJudgeDisplay } from './resolveJudgeDisplay';
import { PanelSection, PanelSectionLayout, type PanelSectionItem } from './sections/PanelSections';
import {
  usePanelSections,
  type SectionMemory,
  type SectionRequest,
} from './sections/usePanelSections';
import type { ClassSection } from './classSections';

/**
 * Simple mode form for TrialClass. The class's element, level and entry count are in the panel's
 * title line, not in disabled fields here (MYK9-2856).
 */
export const TrialClassEditForm: React.FC<{
  showId?: string;
  classId?: string;
  capacityLoaded: boolean;
  outgoingJudge: OutgoingJudge;
  liveSettings?: React.ReactNode;
  liveJudge: boolean;
  currentJudge: CurrentClassJudge | undefined;
  sectionRequest: SectionRequest<ClassSection> | null;
  onSectionRequestHandled: () => void;
  sectionMemory: SectionMemory<ClassSection>;
}> = ({
  showId,
  classId,
  capacityLoaded,
  outgoingJudge,
  liveSettings,
  liveJudge,
  currentJudge,
  sectionRequest,
  onSectionRequestHandled,
  sectionMemory,
}) => {
  const { data, form } = useEditPanel<TrialClassEditFormData>();
  const { shows } = useShowStore();

  const assignedJudges = useMemo(() => {
    if (!showId) return [];
    const currentShow = shows.find((show: { id: string }) => show.id === showId);
    return currentShow?.assignedJudges || [];
  }, [shows, showId]);

  const handleSelectChange = useCallback(
    (field: keyof TrialClassEditFormData) => (value: string) => {
      form?.setValue(field, value);
      form?.touchField(field);
      if (field === 'judgeId') {
        form?.setValue('judgeName', getJudgeNameById(assignedJudges, value) ?? '');
      }
    },
    [form, assignedJudges]
  );

  useLiveJudgeSync(currentJudge, data.judgeId, (id, name) => {
    form?.setValue('judgeId', id);
    form?.setValue('judgeName', name);
  });

  // Scoring and stewards come with Show Desk's settings; the fee and limit only when loaded.
  const hasShowDay = Boolean(liveSettings);
  const hasEntries = capacityLoaded || Boolean(data.entryFeeLoaded);
  const items = useMemo(() => {
    const list: PanelSectionItem<ClassSection>[] = [
      { id: 'showday', label: hasShowDay ? 'Show day' : 'Class details', icon: CalendarDays },
    ];
    if (hasShowDay) list.push({ id: 'scoring', label: 'Scoring', icon: ClipboardCheck });
    if (hasEntries) list.push({ id: 'entries', label: 'Entries and fee', icon: DollarSign });
    return list;
  }, [hasShowDay, hasEntries]);
  const sectionIds = useMemo(() => items.map(item => item.id), [items]);
  const { containerRef, current, jumpTo } = usePanelSections(
    sectionIds,
    sectionRequest,
    onSectionRequestHandled,
    sectionMemory
  );

  const judgeError = form?.getError('judgeId');
  const statusError = form?.getError('status');

  // In the Show day card the "Judge" heading is the card's own; the field keeps its name for readers.
  const judgeField = (judgeLabel: React.ReactNode) =>
    liveJudge ? null : (
      <FormField label={judgeLabel} fieldId="judgeId" error={judgeError}>
        {/*
                F12: the same dead end as the full form -- a DISABLED
                "No judges assigned to this show" option, naming the problem inside the
                control that cannot solve it. Which of the two forms renders is decided
                by the shape of `initialClassData`, so both need the way out.
              */}
        {showId && assignedJudges.length === 0 && (
          <NoJudgesNotice
            showId={showId}
            message="No judges on this show yet, so there is nobody to assign to this class."
            className="mb-2"
          />
        )}
        {/* See the note in ClassEditForm: a stale assignment still needs TBD. */}
        {(assignedJudges.length > 0 || !!data.judgeId) && (
          <Select value={data.judgeId} onValueChange={handleSelectChange('judgeId')}>
            <SelectTrigger
              id="judgeId"
              className={cn(judgeError && 'border-destructive')}
              aria-invalid={!!judgeError}
              aria-describedby={judgeError ? 'judgeId-error' : undefined}
            >
              <SelectValue placeholder="Select a judge">
                {/* Resolve UUID → name explicitly: the Select doesn't re-resolve
                        the SelectItem display when assignedJudges loads after
                        the form mounts, so the trigger would otherwise show the
                        raw judgeId. */}
                {resolveJudgeDisplay(data.judgeId, data.judgeName, assignedJudges)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {assignedJudges.map(judge => (
                <SelectItem key={judge.judgeId} value={judge.judgeId}>
                  {judge.judgeName}
                  {formatJudgeAvailabilityWindow(judge) && (
                    <span className="text-xs text-muted-foreground ml-2">
                      {formatJudgeAvailabilityWindow(judge)}
                    </span>
                  )}
                </SelectItem>
              ))}
              <SelectItem value="TBD">TBD</SelectItem>
            </SelectContent>
          </Select>
        )}
        <JudgeChangeWarning {...outgoingJudge} selectedJudgeId={data.judgeId} />
      </FormField>
    );

  return (
    <div className="space-y-6 p-6">
      <PanelSectionLayout
        items={items}
        current={current}
        onJump={jumpTo}
        containerRef={containerRef}
      >
        {liveSettings ? (
          <ClassFormSlotsContext.Provider
            value={{
              judge: judgeField(<span className="sr-only">Judge</span>),
              ...(!liveJudge && { judgeId: data.judgeId }),
              ring: data.ringLoaded ? <ClassRingField compact /> : null,
              judgingTime: data.judgingTimeLoaded ? <ClassJudgingTimeField compact /> : null,
              timeLimit: classId ? <ClassTimeLimitButton classId={classId} labelled /> : null,
            }}
          >
            {liveSettings}
          </ClassFormSlotsContext.Provider>
        ) : (
          <PanelSection section="showday" aria-label="Class details">
            <Card>
              <CardHeader>
                <CardTitle>Class Details</CardTitle>
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-1 items-start gap-4 sm:grid-cols-2">
                  {judgeField('Judge')}
                  <FormField label="Status" fieldId="trialStatus" required error={statusError}>
                    <Select value={data.status} onValueChange={handleSelectChange('status')}>
                      <SelectTrigger
                        id="trialStatus"
                        className={cn(statusError && 'border-destructive')}
                        aria-invalid={!!statusError}
                        aria-describedby={statusError ? 'trialStatus-error' : undefined}
                      >
                        <SelectValue placeholder="Select status" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Upcoming">Upcoming</SelectItem>
                        <SelectItem value="In Progress">In Progress</SelectItem>
                        <SelectItem value="Completed">Completed</SelectItem>
                        <SelectItem value="Cancelled">Cancelled</SelectItem>
                      </SelectContent>
                    </Select>
                  </FormField>
                </div>
                <ClassRingField />
                <ClassJudgingTimeField />
                <ClassTimeLimitButton classId={classId} />
              </CardContent>
            </Card>
          </PanelSection>
        )}

        {hasEntries && (
          <PanelSection section="entries" aria-label="Entries and fee">
            {capacityLoaded ? (
              <ClassWaitlistFields
                showId={showId}
                feeField={
                  data.entryFeeLoaded ? (
                    <ClassEntryFeeField showId={showId} classId={classId} bare />
                  ) : undefined
                }
              />
            ) : (
              <ClassEntryFeeField showId={showId} classId={classId} />
            )}
          </PanelSection>
        )}
      </PanelSectionLayout>
    </div>
  );
};
