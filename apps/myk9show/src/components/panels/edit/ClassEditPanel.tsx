import React from 'react';
import { EditPanelWrapper } from './EditPanelWrapper';
import { savedMessage } from './panelSaveErrors';
import { ClassData } from '@/components/classes/types/classTypes';
import { formatClassTitle } from '@/components/classes/ClassDetailsMain.helpers';
import { TrialClass } from '@/components/trials/types/trial.types';
import { z } from 'zod';
import { classSchemas } from '@/lib/validation';
import type {
  ClassEditPanelProps,
  ClassEditFormData,
  TrialClassEditFormData,
} from './ClassEditPanel.types';
import {
  classToFormData,
  trialClassToFormData,
  formDataToClass,
  formDataToTrialClass,
  hasLoadedCapacity,
  withoutLiveSettings,
} from './ClassEditPanel.helpers';
import { ClassEditForm } from './ClassEditForm';
import { TrialClassEditForm } from './TrialClassEditForm';
import { useEntriesByClassQuery } from '@/hooks/queries/useClassesDatabase';
import { countLabel } from '@/utils/pluralize';
import { usePanelValidationNavigation } from './usePanelValidationNavigation';
import { locateClassField, type ClassTabValue } from './ClassEditPanel.validationTab';
import type { OutgoingJudge } from './ClassEditPanel.types';
import { locateSimpleClassField, type ClassSection } from './classSections';
import { useSectionRequest } from './sections/useSectionRequest';

// Cast schemas to match the pre-existing form data interfaces.
// Needed because exactOptionalPropertyTypes causes structural mismatch
// between Zod's optional field output (T | undefined) and the interface's
// optional property syntax (prop?: T).
const classFullSchema = classSchemas.full as unknown as z.ZodSchema<ClassEditFormData>;
const classSimpleSchema = classSchemas.simple as unknown as z.ZodSchema<TrialClassEditFormData>;

/**
 * True when the class patch the form would send differs from the one it opened with, so a
 * Show-day-only Save sends no class patch (MYK9-2857). Compared as patches, not as raw form data:
 * the schema's parsed output has its own key order and shape, so a raw compare always read as
 * changed and sent the online-only class write, which fails offline.
 */
function patchChanged<T extends object>(
  toPatch: (form: T) => object,
  formData: T,
  initialFormData: T
): boolean {
  return JSON.stringify(toPatch(formData)) !== JSON.stringify(toPatch(initialFormData));
}

type CapacitySourceLike = Parameters<typeof hasLoadedCapacity>[0];

// Main component
export const ClassEditPanel: React.FC<ClassEditPanelProps> = ({
  open,
  onClose,
  className,
  initialClassData,
  onSave,
  enableAutoSave = false,
  classId,
  showId,
  mode = 'full',
  onDelete,
  liveSettings,
  showDay,
  liveJudge = false,
  currentJudge,
}) => {
  // A failed Save moves to the tab holding the first invalid field (MYK9-931).
  const { activeTab, setActiveTab, handleValidationFail } =
    usePanelValidationNavigation<ClassTabValue>('basic', locateClassField, open);

  // The same, for the one-page form's sections (MYK9-3659).
  const sections = useSectionRequest<ClassSection>(open, 'showday', 'showday');

  const isSimpleMode =
    mode === 'simple' ||
    ('judgeId' in (initialClassData || {}) &&
      !('estimatedJudgingTime' in (initialClassData || {})));

  const capacityLoaded = hasLoadedCapacity(initialClassData as CapacitySourceLike);
  // The class as it is now: the judge and status may have moved since the panel opened.
  const initialRecord = {
    ...(initialClassData ?? {}),
    ...(currentJudge && {
      judgeId: currentJudge.id ?? '',
      judge: currentJudge.name ?? '',
      judgeName: currentJudge.name ?? '',
    }),
  } as Partial<ClassData> & Partial<TrialClass>;
  // The judge this panel opened with: the one a change replaces (MYK9-2015).
  const outgoingJudge: OutgoingJudge = {
    classId,
    classStatus: currentJudge?.status ?? initialRecord.status,
    outgoingJudgeId: initialRecord.judgeId,
    outgoingJudgeName: initialRecord.judgeName || initialRecord.judge,
  };

  // The facts the form used to repeat in disabled fields (MYK9-2856).
  const entries = useEntriesByClassQuery(classId ?? '', open && Boolean(classId));
  const entryCount = entries.data?.length;
  // Callers disagree on `className` (the trial's class list passes the element alone).
  const subtitle = [
    formatClassTitle(initialRecord as ClassData) || className,
    initialRecord.trial === 'Unknown Trial' ? undefined : initialRecord.trial,
    entryCount === undefined ? undefined : countLabel(entryCount, 'entry', 'entries'),
  ]
    .filter(Boolean)
    .join(' · ');

  const commonProps = {
    open,
    onClose,
    title: 'Edit Class',
    subtitle,
    size: '2xl' as const,
    enableAutoSave,
    saveLabel: 'Save changes',
    cancelLabel: 'Cancel',
    onDelete,
    successMessage: savedMessage(className, 'Class'),
    // MYK9-2805: the Show day draft is unsaved work too; it enables Save and asks before Cancel.
    forceHasChanges: showDay?.dirty ?? false,
    hasUntrackedInput: showDay?.dirty ?? false,
  };

  if (isSimpleMode) {
    const initialFormData = trialClassToFormData(initialRecord);

    const handleSave = async (formData: TrialClassEditFormData) => {
      await showDay?.confirm();
      const classData = formDataToTrialClass(formData);
      // The Show day draft writes status and judge: only a judge picked in this form is still unsaved.
      const judgeEdited = formData.judgeId !== initialFormData.judgeId;
      if (onSave && (!showDay || patchChanged(formDataToTrialClass, formData, initialFormData))) {
        await onSave(
          liveSettings ? withoutLiveSettings(classData, { keepJudge: judgeEdited }) : classData
        );
      }
      await showDay?.save();
    };

    return (
      <EditPanelWrapper<TrialClassEditFormData>
        {...commonProps}
        initialData={initialFormData}
        onSave={handleSave}
        schema={classSimpleSchema}
        onValidationFail={field => {
          const location = locateSimpleClassField(field);
          if (location) sections.jumpTo(location.section, location.targetId);
        }}
      >
        <TrialClassEditForm
          classId={classId}
          capacityLoaded={capacityLoaded}
          outgoingJudge={outgoingJudge}
          liveSettings={liveSettings}
          liveJudge={liveJudge}
          currentJudge={currentJudge}
          sectionRequest={sections.request}
          onSectionRequestHandled={sections.handled}
          sectionMemory={sections.memory}
          {...(showId !== undefined && { showId })}
        />
      </EditPanelWrapper>
    );
  }

  const initialFormData = classToFormData(initialRecord);

  const handleSave = async (formData: ClassEditFormData) => {
    await showDay?.confirm();
    const classData = formDataToClass(formData);
    // The Show day draft writes status and judge: only a judge picked in this form is still unsaved.
    const judgeEdited = formData.judgeId !== initialFormData.judgeId;
    if (onSave && (!showDay || patchChanged(formDataToClass, formData, initialFormData))) {
      await onSave(
        liveSettings ? withoutLiveSettings(classData, { keepJudge: judgeEdited }) : classData
      );
    }
    await showDay?.save();
  };

  return (
    <EditPanelWrapper<ClassEditFormData>
      {...commonProps}
      initialData={initialFormData}
      onSave={handleSave}
      schema={classFullSchema}
      onValidationFail={handleValidationFail}
    >
      <ClassEditForm
        classId={classId}
        activeTab={activeTab}
        outgoingJudge={outgoingJudge}
        onTabChange={setActiveTab}
        capacityLoaded={capacityLoaded}
        liveSettings={liveSettings}
        liveJudge={liveJudge}
        currentJudge={currentJudge}
        {...(showId !== undefined && { showId })}
      />
    </EditPanelWrapper>
  );
};

export default ClassEditPanel;
