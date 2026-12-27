import React, { useCallback, useMemo } from 'react';
import { z } from 'zod';
import { EditPanelWrapper, type EditPanelDeleteOption } from './EditPanelWrapper';
import { savedMessage } from './panelSaveErrors';
import { useEditPanel } from './useEditPanel';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Clock, Info, Settings } from 'lucide-react';
import type { Trial } from '@/components/trials/types/trial.types';
import type { ClassStatusValue } from '@myk9/core';
import { cn } from '@/lib/utils';
import { FormField } from '@/components/common/FormField';
import { ClockTimeInput } from '@myk9/scoring-ui';
import { TrialDateField } from '@/components/trials/TrialDateField';
import { TrialStartTimeField } from '@/components/trials/TrialStartTimeField';
import { parseLocalDateString } from '@/utils/dateLocal';
import { clockOnDateToIso, hasTrialTime, isoToClock } from '@/components/trials/trialDateTime';
import { getTrialTimezone } from '@/features/registries';
import { format } from 'date-fns';
import { trialEditTypeOptions, storedTrialNumberForEdit } from './trialEditTypeOptions';
import { formatTrialTypeLabel } from '@/types/template.types';
import { useTrialOpenBaseline, withoutUntouchedLiveFields } from './trialEditBaseline';
import { usePanelValidationNavigation, type FieldLocation } from './usePanelValidationNavigation';

interface TrialEditPanelProps {
  open: boolean;
  onClose: () => void;
  trialId: string;
  trialName: string;
  initialTrialData: Partial<Trial>;
  onSave?: (trialData: Partial<Trial>) => Promise<void>;
  enableAutoSave?: boolean;
  showAdvancedFields?: boolean;
  organization?: string;
  /** "Delete trial" in the footer. Omit for a viewer who cannot delete. */
  onDelete?: EditPanelDeleteOption | undefined;
  /** The tab to open on; Show Edit's "Change day" opens Scheduling (MYK9-3281). */
  initialTab?: TrialEditTab | undefined;
}

// Form data interface extending Trial for edit panel needs
interface TrialEditFormData extends Record<string, unknown> {
  name: string;
  showId: string;
  showName: string;
  trialDate: string;
  trialNumber: string;
  status: ClassStatusValue;
  plannedStartTime: string;
  timeStarted?: string;
  timeEnded?: string;
  eventNumber: string;
  type?: string;
  order: string;
  trialType?: string;
  // Additional optional fields
  image?: string;
  /** MYK9-1514: ask the judge about stale classes (unset means on). */
  askAboutStaleClasses: boolean;
}

const ACTUAL_TIME_MESSAGE = 'Please enter a valid time (e.g., 9:00 AM)';
const isBlankOrTrialTime = (value: string | undefined) => !value?.trim() || hasTrialTime(value);

// Zod schema for trial edit form validation
const trialEditSchemaBase = z.object({
  name: z.string().min(1, 'Please enter a trial name'),
  trialNumber: z.string().min(1, 'Please enter a trial number'),
  trialDate: z.string().min(1, 'Please select a trial date'),
  eventNumber: z.string(),
  status: z.string().min(1, 'Please select a status'),
  plannedStartTime: z.string().refine(hasTrialTime, 'Please enter a valid time (e.g., 9:00 AM)'),
  order: z.string().refine(
    val => {
      const n = parseInt(val, 10);
      return !isNaN(n) && n >= 0;
    },
    { message: 'Order must be a number' }
  ),
  showId: z.string().optional().or(z.literal('')),
  showName: z.string().optional().or(z.literal('')),
  type: z.string().optional().or(z.literal('')),
  trialType: z.string().optional().or(z.literal('')),
  image: z.string().optional().or(z.literal('')),
  askAboutStaleClasses: z.boolean(),
  // Blank clears the time; anything else must be a readable clock time, or the save would drop it.
  timeStarted: z.string().optional().refine(isBlankOrTrialTime, ACTUAL_TIME_MESSAGE),
  timeEnded: z.string().optional().refine(isBlankOrTrialTime, ACTUAL_TIME_MESSAGE),
});

/**
 * UKC trials have no event number (owner, MYK9-1086): the field is hidden there. It is never
 * required: AKC may not have assigned it yet, so AKC (and an unknown organization) get a
 * reminder while it is blank instead (owner, MYK9-3658).
 */
export function trialEventNumberRules(organization: string | undefined): {
  show: boolean;
  remind: boolean;
} {
  if (organization === 'UKC') return { show: false, remind: false };
  return { show: true, remind: !organization || organization === 'AKC' };
}

/**
 * A trial that opened with no number can still save other changes (MYK9-3658). One that has a
 * number cannot have it erased.
 */
const buildTrialEditSchema = (requireTrialNumber: boolean) =>
  (requireTrialNumber
    ? trialEditSchemaBase
    : trialEditSchemaBase.extend({
        trialNumber: z.string(),
      })) as unknown as z.ZodSchema<TrialEditFormData>;

/** A time field with a visible Clear, so a wrong actual time can be reset (MYK9-1086). */
const ClearableTime: React.FC<{
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}> = ({ id, label, value, onChange }) => (
  <div className="flex items-center gap-2">
    <ClockTimeInput id={id} value={value} onChange={onChange} />
    {value && (
      <Button
        type="button"
        variant="outline"
        className="h-10 shrink-0"
        onClick={() => onChange('')}
        aria-label={`Clear ${label}`}
      >
        Clear
      </Button>
    )}
  </div>
);

// Convert Trial to form data. Actual times are stored as instants and shown as clock text
// in the trial's own zone (MYK9-1086).
const trialToFormData = (trial: Partial<Trial>): TrialEditFormData => {
  const timeZone = getTrialTimezone(trial);
  return {
    name: trial.name || '',
    showId: trial.showId || '',
    showName: trial.showName || '',
    trialDate: trial.trialDate || '',
    trialNumber: storedTrialNumberForEdit(trial.trialNumber),
    status: trial.status || 'Upcoming',
    plannedStartTime: trial.plannedStartTime || '',
    timeStarted: isoToClock(trial.timeStarted, timeZone),
    timeEnded: isoToClock(trial.timeEnded, timeZone),
    eventNumber: trial.eventNumber || '',
    type: trial.type || '',
    order: trial.order || '1',
    trialType: trial.trialType || '',
    image: trial.image || '',
    askAboutStaleClasses: trial.autoCompleteStaleClasses !== false,
  };
};

/**
 * Clock text -> instant on the trial date. Blank stays '' (the store clears the column); text
 * that cannot be read is dropped rather than written raw into a timestamptz column.
 */
const actualTimeToSave = (clock: string | undefined, date: string, timeZone: string) => {
  if (!clock?.trim()) return '';
  return clockOnDateToIso(date, clock, timeZone) ?? undefined;
};

// Convert form data back to Trial
const formDataToTrial = (formData: TrialEditFormData, timeZone: string): Partial<Trial> => ({
  name: formData.name,
  showId: formData.showId,
  showName: formData.showName,
  trialDate: formData.trialDate,
  // Blank only when it opened blank; sending '' would erase an old name-valued number.
  ...(formData.trialNumber && { trialNumber: formData.trialNumber }),
  status: formData.status,
  plannedStartTime: formData.plannedStartTime,
  timeStarted: actualTimeToSave(formData.timeStarted, formData.trialDate, timeZone),
  timeEnded: actualTimeToSave(formData.timeEnded, formData.trialDate, timeZone),
  eventNumber: formData.eventNumber,
  type: formData.type,
  order: formData.order,
  trialType: formData.trialType,
  image: formData.image,
  autoCompleteStaleClasses: formData.askAboutStaleClasses,
});

// Tab type
export type TrialEditTab = 'basic' | 'scheduling' | 'advanced';
type TabId = TrialEditTab;

// Fields that belong to each tab (for touch-on-leave validation)
const TAB_FIELDS: Record<TabId, (keyof TrialEditFormData)[]> = {
  basic: ['name', 'trialNumber', 'eventNumber', 'status', 'trialType'],
  scheduling: ['trialDate', 'order', 'plannedStartTime', 'timeStarted', 'timeEnded'],
  advanced: ['type', 'image', 'askAboutStaleClasses'],
};

// Form content component
interface TrialEditFormProps {
  eventNumber: { show: boolean; remind: boolean };
  trialNumberRequired: boolean;
  organization: string | undefined;
  /** The saved sport, which stays selectable after another one is picked. */
  storedTrialType: string | undefined;
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
}

const TrialEditForm: React.FC<TrialEditFormProps> = ({
  activeTab,
  onTabChange,
  eventNumber,
  trialNumberRequired,
  organization,
  storedTrialType,
}) => {
  const { form } = useEditPanel<TrialEditFormData>();

  // Touch all fields on the departing tab before switching
  const handleTabChange = useCallback(
    (newTab: string) => {
      if (form && TAB_FIELDS[activeTab]) {
        TAB_FIELDS[activeTab].forEach(field => form.touchField(field));
      }
      onTabChange(newTab as TabId);
    },
    [form, activeTab, onTabChange]
  );

  // Handle input changes
  const handleInputChange = useCallback(
    (field: keyof TrialEditFormData) =>
      (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        form?.setValue(field, e.target.value);
      },
    [form]
  );

  // Handle select changes
  const handleSelectChange = useCallback(
    (field: keyof TrialEditFormData) => (value: string) => {
      form?.setValue(field, value);
    },
    [form]
  );

  // The date control writes only the date; the start time is its own field.
  const handleDateChange = useCallback(
    (value: Date | undefined) => {
      form?.setValue('trialDate', value ? format(value, 'yyyy-MM-dd') : '');
    },
    [form]
  );

  // Pre-compute error states (safe with optional chaining when form is null)
  const nameError = form?.getError('name');
  const trialNumberError = form?.getError('trialNumber');
  const eventNumberError = form?.getError('eventNumber');
  const statusError = form?.getError('status');
  const trialDateError = form?.getError('trialDate');
  const orderError = form?.getError('order');
  const plannedStartTimeError = form?.getError('plannedStartTime');
  const timeStartedError = form?.getError('timeStarted');
  const timeEndedError = form?.getError('timeEnded');

  // Per-tab error counts for tab badges
  const tabErrorCounts = useMemo(
    () => ({
      basic: [nameError, trialNumberError, eventNumberError, statusError].filter(Boolean).length,
      scheduling: [
        trialDateError,
        orderError,
        plannedStartTimeError,
        timeStartedError,
        timeEndedError,
      ].filter(Boolean).length,
      advanced: 0,
    }),
    [
      nameError,
      trialNumberError,
      eventNumberError,
      statusError,
      trialDateError,
      orderError,
      plannedStartTimeError,
      timeStartedError,
      timeEndedError,
    ]
  );
  if (!form) return null;

  return (
    <div className="space-y-6 p-6">
      <Tabs value={activeTab} onValueChange={handleTabChange} className="w-full">
        <TabsList className="grid w-full grid-cols-3 bg-transparent bg-gradient-to-r from-muted/50 to-muted/30 border border-border/30 rounded-xl p-1 transition-all duration-300 ease-out">
          <TabsTrigger value="basic" className="gap-2 rounded-lg transition-all duration-300">
            <Info className="h-4 w-4" />
            Basic Info
            {tabErrorCounts.basic > 0 && (
              <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium leading-none text-destructive-foreground">
                {tabErrorCounts.basic}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="scheduling" className="gap-2 rounded-lg transition-all duration-300">
            <Clock className="h-4 w-4" />
            Scheduling
            {tabErrorCounts.scheduling > 0 && (
              <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium leading-none text-destructive-foreground">
                {tabErrorCounts.scheduling}
              </span>
            )}
          </TabsTrigger>
          <TabsTrigger value="advanced" className="gap-2 rounded-lg transition-all duration-300">
            <Settings className="h-4 w-4" />
            Advanced
            {tabErrorCounts.advanced > 0 && (
              <span className="ml-1.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-medium leading-none text-destructive-foreground">
                {tabErrorCounts.advanced}
              </span>
            )}
          </TabsTrigger>
        </TabsList>

        {/* Basic Information Tab */}
        <TabsContent
          value="basic"
          className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Info className="h-5 w-5" />
                Trial Information
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField label="Trial Name" fieldId="name" required error={nameError}>
                <Input
                  id="name"
                  value={form.data.name}
                  onChange={handleInputChange('name')}
                  onBlur={() => form.touchField('name')}
                  placeholder="Enter trial name (e.g., Scent Work, Agility, Obedience)"
                  className={cn(nameError && 'border-destructive')}
                  {...form.getFieldProps('name')}
                />
              </FormField>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField
                  label="Trial Number"
                  fieldId="trialNumber"
                  required={trialNumberRequired}
                  error={trialNumberError}
                  hint={
                    !trialNumberRequired && !form.data.trialNumber
                      ? 'This trial has no number yet. You can add it later.'
                      : undefined
                  }
                >
                  <Input
                    id="trialNumber"
                    type="number"
                    min={1}
                    max={10}
                    value={form.data.trialNumber}
                    onChange={handleInputChange('trialNumber')}
                    onBlur={() => form.touchField('trialNumber')}
                    placeholder="Set trial number"
                    className={cn(trialNumberError && 'border-destructive')}
                    {...form.getFieldProps('trialNumber')}
                  />
                </FormField>

                {eventNumber.show && (
                  <FormField
                    label="Event Number"
                    fieldId="eventNumber"
                    error={eventNumberError}
                    hint={
                      eventNumber.remind && !form.data.eventNumber.trim()
                        ? 'Not added yet. Add it when it is assigned.'
                        : undefined
                    }
                  >
                    <Input
                      id="eventNumber"
                      value={form.data.eventNumber}
                      onChange={handleInputChange('eventNumber')}
                      onBlur={() => form.touchField('eventNumber')}
                      placeholder="Assigned by organization"
                      className={cn(eventNumberError && 'border-destructive')}
                      {...form.getFieldProps('eventNumber')}
                    />
                  </FormField>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <FormField label="Trial Type" fieldId="trialType">
                  <Select
                    value={form.data.trialType || ''}
                    onValueChange={handleSelectChange('trialType')}
                  >
                    <SelectTrigger id="trialType">
                      <SelectValue placeholder="Select trial type" />
                    </SelectTrigger>
                    <SelectContent>
                      {trialEditTypeOptions(
                        organization,
                        storedTrialType || form.data.trialType
                      ).map(type => (
                        <SelectItem key={type} value={type}>
                          {formatTrialTypeLabel(type)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </FormField>

                <FormField label="Status" fieldId="status" required error={statusError}>
                  <Select value={form.data.status} onValueChange={handleSelectChange('status')}>
                    <SelectTrigger
                      id="status"
                      className={cn(statusError && 'border-destructive')}
                      {...form.getFieldProps('status')}
                      onBlur={() => form.touchField('status')}
                    >
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="upcoming">Upcoming</SelectItem>
                      <SelectItem value="in_progress">In Progress</SelectItem>
                      <SelectItem value="completed">Completed</SelectItem>
                      <SelectItem value="cancelled">Cancelled</SelectItem>
                    </SelectContent>
                  </Select>
                </FormField>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Scheduling Tab */}
        <TabsContent
          value="scheduling"
          className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Clock className="h-5 w-5" />
                Scheduling Details
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <TrialDateField
                  id="trialDate"
                  value={
                    form.data.trialDate ? parseLocalDateString(form.data.trialDate) : undefined
                  }
                  onChange={handleDateChange}
                  error={trialDateError}
                  onBlur={() => form.touchField('trialDate')}
                />

                <FormField label="Display Order" fieldId="order" required error={orderError}>
                  <Input
                    id="order"
                    type="number"
                    value={form.data.order}
                    onChange={handleInputChange('order')}
                    onBlur={() => form.touchField('order')}
                    placeholder="Display order"
                    min="1"
                    className={cn(orderError && 'border-destructive')}
                    {...form.getFieldProps('order')}
                  />
                </FormField>
              </div>

              <TrialStartTimeField
                id="plannedStartTime"
                value={form.data.plannedStartTime}
                onChange={value => form.setValue('plannedStartTime', value)}
                error={plannedStartTimeError}
                onBlur={() => form.touchField('plannedStartTime')}
              />

              <Separator />

              <div className="space-y-4">
                <h4 className="text-sm font-medium text-muted-foreground uppercase tracking-wide">
                  Actual Times (optional)
                </h4>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <FormField label="Actual Start" fieldId="timeStarted" error={timeStartedError}>
                    <ClearableTime
                      id="timeStarted"
                      label="Actual Start"
                      value={form.data.timeStarted || ''}
                      onChange={value => form.setValue('timeStarted', value)}
                    />
                  </FormField>

                  <FormField label="Actual Finish" fieldId="timeEnded" error={timeEndedError}>
                    <ClearableTime
                      id="timeEnded"
                      label="Actual Finish"
                      value={form.data.timeEnded || ''}
                      onChange={value => form.setValue('timeEnded', value)}
                    />
                  </FormField>
                </div>
              </div>
            </CardContent>
          </Card>
        </TabsContent>

        {/* Advanced Tab */}
        <TabsContent
          value="advanced"
          className="space-y-6 animate-in slide-in-from-bottom-2 duration-300 ease-out"
        >
          <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Settings className="h-5 w-5" />
                Advanced Settings
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <FormField label="Category" fieldId="type">
                <Input
                  id="type"
                  value={form.data.type || ''}
                  onChange={handleInputChange('type')}
                  placeholder="Trial category or classification"
                />
              </FormField>

              <FormField
                label="Image URL"
                fieldId="image"
                hint="Optional image to display with this trial"
              >
                <Input
                  id="image"
                  value={form.data.image || ''}
                  onChange={handleInputChange('image')}
                  placeholder="https://example.com/trial-image.jpg"
                />
              </FormField>

              <div className="flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <label htmlFor="askAboutStaleClasses" className="text-sm font-medium">
                    Ask judges about unfinished classes
                  </label>
                  <p className="text-sm text-muted-foreground">
                    When a judge moves to a different level, ask whether to mark the unscored dogs
                    in the class they left absent and complete it.
                  </p>
                </div>
                <Switch
                  id="askAboutStaleClasses"
                  checked={form.data.askAboutStaleClasses}
                  onCheckedChange={checked => form.setValue('askAboutStaleClasses', checked)}
                />
              </div>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
};

// Field -> tab, for the shared failed-Save routing (MYK9-931, H4).
const locateTrialField = (field: string): FieldLocation<TabId> | undefined => {
  for (const tab of Object.keys(TAB_FIELDS) as TabId[]) {
    if ((TAB_FIELDS[tab] as string[]).includes(field)) {
      return { tab, elementId: field };
    }
  }
  return undefined;
};

// Main component
export const TrialEditPanel: React.FC<TrialEditPanelProps> = ({
  open,
  onClose,
  trialName,
  initialTrialData,
  onSave,
  enableAutoSave = false,
  onDelete,
  organization,
  initialTab = 'basic',
}) => {
  const eventNumberRules = useMemo(() => trialEventNumberRules(organization), [organization]);
  const { activeTab, setActiveTab, handleValidationFail } = usePanelValidationNavigation<TabId>(
    initialTab,
    locateTrialField,
    open
  );

  // Convert trial data to form data
  const initialFormData = useMemo(() => trialToFormData(initialTrialData), [initialTrialData]);
  const trialNumberRequired = initialFormData.trialNumber !== '';
  const schema = useMemo(() => buildTrialEditSchema(trialNumberRequired), [trialNumberRequired]);

  const getOpenBaseline = useTrialOpenBaseline(open, initialTrialData);

  // Handle save
  const handleSave = useCallback(
    async (formData: TrialEditFormData) => {
      // Untouched status, actual times and stale-class switch are not sent (MYK9-2450).
      const trialData = withoutUntouchedLiveFields(
        formDataToTrial(formData, getTrialTimezone(initialTrialData)),
        {
          timeStarted: formData.timeStarted,
          timeEnded: formData.timeEnded,
          askAboutStaleClasses: formData.askAboutStaleClasses,
        },
        getOpenBaseline()
      );
      if (onSave) {
        await onSave(trialData);
      }
    },
    [onSave, initialTrialData, getOpenBaseline]
  );

  return (
    <EditPanelWrapper<TrialEditFormData>
      open={open}
      onClose={onClose}
      title="Edit Trial"
      subtitle={`Editing details for ${trialName}`}
      size="xl"
      initialData={initialFormData}
      onSave={handleSave}
      schema={schema}
      enableAutoSave={enableAutoSave}
      saveLabel="Save Changes"
      cancelLabel="Cancel"
      onDelete={onDelete}
      successMessage={savedMessage(trialName, 'Trial')}
      onValidationFail={handleValidationFail}
    >
      <TrialEditForm
        activeTab={activeTab}
        onTabChange={setActiveTab}
        eventNumber={eventNumberRules}
        trialNumberRequired={trialNumberRequired}
        organization={organization}
        storedTrialType={initialFormData.trialType}
      />
    </EditPanelWrapper>
  );
};

export default TrialEditPanel;
