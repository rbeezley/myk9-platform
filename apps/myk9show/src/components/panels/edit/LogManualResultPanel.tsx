import React, { useMemo } from 'react';
import { z } from 'zod';
import { EditPanelWrapper } from './EditPanelWrapper';
import { addedMessage } from './panelSaveErrors';
import { useEditPanel } from './useEditPanel';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { useSportTemplatesQuery } from '@/hooks/queries/useSportTemplates';
import { useCreateManualResultMutation } from '@/hooks/queries/useManualResultsDatabase';
import { hasSection, levelOptionsForTemplate } from './LogManualResultPanel.helpers';
import { toDateInputValue } from '@/components/list-toolkit/filterFieldState';
import type { ManualResultStatus } from '@/types/manual-result-types';

// ── Constants ────────────────────────────────────────────────────────────────

const SPORT_CODE_TO_ORG: Record<string, string> = {
  'akc-scent-work': 'AKC',
  'ukc-nosework': 'UKC',
  'asca-scent-detection': 'ASCA',
};

const SPORT_CODE_TO_DISPLAY: Record<string, string> = {
  'akc-scent-work': 'Scent Work',
  'ukc-nosework': 'Nosework',
  'asca-scent-detection': 'Scent Detection',
};

const RESULT_LABELS: Record<ManualResultStatus, string> = {
  qualified: 'Qualified (Q)',
  nq: 'Not Qualified (NQ)',
  absent: 'Absent',
  excused: 'Excused',
  withdrawn: 'Withdrawn',
};

// ── Schema ──────────────────────────────────────────────────────────────────

const logResultSchema = z.object({
  organization: z.string().min(1, 'Organization is required'),
  sportTemplateId: z.string().min(1, 'Sport is required'),
  showName: z.string().min(1, 'Show name is required'),
  trialDate: z.string().min(1, 'Trial date is required'),
  element: z.string().optional(),
  level: z.string().min(1, 'Level is required'),
  section: z.string().optional(),
  // MYK9-3390: nothing is preselected, so a result is only what the owner says happened.
  resultStatus: z.string().min(1, 'Choose what happened'),
  placement: z
    .string()
    .regex(/^([1-9]\d*)?$/, 'Placement is 1 or higher')
    .optional(),
  judge: z.string().optional(),
  location: z.string().optional(),
  searchMin: z.string().optional(),
  searchSec: z.string().optional(),
  searchHs: z.string().optional(),
  notes: z.string().optional(),
});

type LogResultFormData = z.infer<typeof logResultSchema>;

// ── Form fields ───────────────────────────────────────────────────────────────

const LogResultForm: React.FC = () => {
  const { form } = useEditPanel<LogResultFormData>();
  const { data: templates = [] } = useSportTemplatesQuery();

  const selectedOrg = form?.data.organization ?? '';
  const selectedTemplateId = form?.data.sportTemplateId ?? '';

  // Unique orgs derived from available templates
  const availableOrgs = useMemo(() => {
    const orgs = new Set<string>();
    templates.forEach(t => {
      const org = SPORT_CODE_TO_ORG[t.sport_code];
      if (org) orgs.add(org);
    });
    return [...orgs].sort();
  }, [templates]);

  // Templates for the selected org
  const orgTemplates = useMemo(
    () => templates.filter(t => SPORT_CODE_TO_ORG[t.sport_code] === selectedOrg),
    [templates, selectedOrg]
  );

  const selectedTemplate = useMemo(
    () => orgTemplates.find(t => t.id === selectedTemplateId) ?? null,
    [orgTemplates, selectedTemplateId]
  );

  const selectedElement = form?.data.element ?? '';
  const levelOptions = useMemo(
    () => levelOptionsForTemplate(selectedTemplate, selectedElement),
    [selectedTemplate, selectedElement]
  );

  // Compute sport display label from current template ID (avoids UUID-in-trigger bug)
  const selectedSportLabel = useMemo(() => {
    if (!selectedTemplateId) return '';
    const t = templates.find(tmpl => tmpl.id === selectedTemplateId);
    return t ? (SPORT_CODE_TO_DISPLAY[t.sport_code] ?? t.sport_code) : '';
  }, [templates, selectedTemplateId]);

  if (!form) return null;

  return (
    <div className="px-6 py-4 space-y-5">
      {/* Organization */}
      <FormField
        label="Organization"
        fieldId="organization"
        required
        error={form.getError('organization')}
      >
        <Select
          value={form.data.organization}
          onValueChange={val => {
            form.setValue('organization', val);
            form.setValue('sportTemplateId', '');
            form.setValue('element', '');
            form.setValue('level', '');
          }}
        >
          <SelectTrigger id="organization">
            <SelectValue placeholder="Select organization" />
          </SelectTrigger>
          <SelectContent>
            {availableOrgs.map(org => (
              <SelectItem key={org} value={org}>
                {org}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>

      {/* Sport — appears once org is selected */}
      {selectedOrg && (
        <FormField
          label="Sport"
          fieldId="sportTemplateId"
          required
          error={form.getError('sportTemplateId')}
        >
          <Select
            key={selectedOrg}
            value={form.data.sportTemplateId}
            onValueChange={val => {
              form.setValue('sportTemplateId', val);
              form.setValue('element', '');
              form.setValue('level', '');
            }}
          >
            <SelectTrigger id="sportTemplateId">
              {selectedSportLabel ? (
                <span className="text-sm">{selectedSportLabel}</span>
              ) : (
                <SelectValue placeholder="Select sport" />
              )}
            </SelectTrigger>
            <SelectContent>
              {orgTemplates.map(t => (
                <SelectItem key={t.id} value={t.id}>
                  {SPORT_CODE_TO_DISPLAY[t.sport_code] ?? t.sport_code}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </FormField>
      )}

      {/* Element + Level — appears once a sport template is selected.
          Element is only shown for scent-work-style sports (templates with elements). */}
      {selectedTemplate && (
        <div className={selectedTemplate.elements.length > 0 ? 'grid grid-cols-2 gap-4' : ''}>
          {selectedTemplate.elements.length > 0 && (
            <FormField label="Element" fieldId="element" required error={form.getError('element')}>
              <Select
                value={form.data.element ?? ''}
                onValueChange={val => {
                  form.setValue('element', val);
                  // Elements do not share a level set. Drop a level the new element can't run
                  // rather than submitting an element/level pair that has no class.
                  if (
                    form.data.level &&
                    !levelOptionsForTemplate(selectedTemplate, val).includes(form.data.level)
                  ) {
                    form.setValue('level', '');
                  }
                }}
              >
                <SelectTrigger id="element">
                  <SelectValue placeholder="Select element" />
                </SelectTrigger>
                <SelectContent>
                  {selectedTemplate.elements.map(el => (
                    <SelectItem key={el} value={el}>
                      {el}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FormField>
          )}

          <FormField label="Level" fieldId="level" required error={form.getError('level')}>
            <Select value={form.data.level} onValueChange={val => form.setValue('level', val)}>
              <SelectTrigger id="level">
                <SelectValue placeholder="Select level" />
              </SelectTrigger>
              <SelectContent>
                {levelOptions.map(lv => (
                  <SelectItem key={lv} value={lv}>
                    {lv}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
        </div>
      )}

      {/* Section: UKC champion titles count B section passes only (MYK9-3391). */}
      {hasSection(selectedTemplate, selectedElement) && (
        <FormField
          label="Section"
          fieldId="section"
          hint="Only B section passes count toward champion titles"
        >
          <Select
            value={form.data.section ?? ''}
            onValueChange={val => form.setValue('section', val)}
          >
            <SelectTrigger id="section">
              <SelectValue placeholder="Select A or B" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="A">A</SelectItem>
              <SelectItem value="B">B</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
      )}

      {/* Result */}
      <FormField
        label="Result"
        fieldId="resultStatus"
        required
        error={form.getError('resultStatus')}
      >
        <Select
          value={form.data.resultStatus}
          onValueChange={val => form.setValue('resultStatus', val as ManualResultStatus)}
        >
          <SelectTrigger id="resultStatus">
            <SelectValue placeholder="Select result" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(RESULT_LABELS).map(([val, label]) => (
              <SelectItem key={val} value={val}>
                {label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </FormField>

      {/* Show name + Date */}
      <div className="grid grid-cols-2 gap-4">
        <FormField label="Show name" fieldId="showName" required error={form.getError('showName')}>
          <Input
            id="showName"
            value={form.data.showName}
            onChange={e => form.setValue('showName', e.target.value)}
            placeholder="e.g. AKC Scent Work Trial"
          />
        </FormField>

        <FormField
          label="Trial date"
          fieldId="trialDate"
          required
          error={form.getError('trialDate')}
        >
          <Input
            id="trialDate"
            type="date"
            value={form.data.trialDate}
            onChange={e => form.setValue('trialDate', e.target.value)}
          />
        </FormField>
      </div>

      {/* Judge + Location */}
      <div className="grid grid-cols-2 gap-4">
        <FormField label="Judge" fieldId="judge" error={form.getError('judge')}>
          <Input
            id="judge"
            value={form.data.judge ?? ''}
            onChange={e => form.setValue('judge', e.target.value)}
            placeholder="Judge name"
          />
        </FormField>

        <FormField label="Location" fieldId="location" error={form.getError('location')}>
          <Input
            id="location"
            value={form.data.location ?? ''}
            onChange={e => form.setValue('location', e.target.value)}
            placeholder="City, State"
          />
        </FormField>
      </div>

      {/* Search time — M : SS . hs */}
      <FormField label="Search time" fieldId="searchMin" hint="Optional">
        <div className="flex items-center gap-1">
          <Input
            id="searchMin"
            type="number"
            min={0}
            max={99}
            value={form.data.searchMin ?? ''}
            onChange={e => form.setValue('searchMin', e.target.value)}
            placeholder="0"
            className="w-16 text-center"
          />
          <span className="text-muted-foreground font-mono">:</span>
          <Input
            type="number"
            min={0}
            max={59}
            value={form.data.searchSec ?? ''}
            onChange={e => form.setValue('searchSec', e.target.value)}
            placeholder="00"
            className="w-16 text-center"
          />
          <span className="text-muted-foreground font-mono">.</span>
          <Input
            type="number"
            min={0}
            max={99}
            value={form.data.searchHs ?? ''}
            onChange={e => form.setValue('searchHs', e.target.value)}
            placeholder="00"
            className="w-16 text-center"
          />
          <span className="text-sm text-muted-foreground ml-1">min : sec . hs</span>
        </div>
      </FormField>

      <FormField label="Placement" fieldId="placement" error={form.getError('placement')}>
        <Input
          id="placement"
          type="number"
          min={1}
          value={form.data.placement ?? ''}
          onChange={e => form.setValue('placement', e.target.value)}
          placeholder="Optional"
        />
      </FormField>

      {/* Notes */}
      <FormField label="Notes" fieldId="notes" error={form.getError('notes')}>
        <Textarea
          id="notes"
          value={form.data.notes ?? ''}
          onChange={e => form.setValue('notes', e.target.value)}
          placeholder="Optional notes about this run"
          rows={2}
        />
      </FormField>
    </div>
  );
};

// ── Panel ────────────────────────────────────────────────────────────────────

export interface LogManualResultPanelProps {
  open: boolean;
  onClose: () => void;
  dogId: string;
  ownerId: string;
}

const INITIAL_DATA: Omit<LogResultFormData, 'trialDate'> = {
  organization: '',
  sportTemplateId: '',
  showName: '',
  element: '',
  level: '',
  section: '',
  resultStatus: '',
  placement: '',
  judge: '',
  location: '',
  searchMin: '',
  searchSec: '',
  searchHs: '',
  notes: '',
};

const LogManualResultPanel: React.FC<LogManualResultPanelProps> = ({
  open,
  onClose,
  dogId,
  ownerId,
}) => {
  const createMutation = useCreateManualResultMutation();
  const { data: templates = [] } = useSportTemplatesQuery();

  // MYK9-3528: today on this device, read again each time the panel opens or closes, so a
  // closing panel keeps its fields and the next open never shows an old day.
  const initialData = useMemo<LogResultFormData>(
    () => ({ ...INITIAL_DATA, trialDate: toDateInputValue(new Date()) }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `open` is when to read the clock
    [open]
  );

  // A result with no element counts toward no title, so sports with elements need one.
  const schema = useMemo(
    () =>
      logResultSchema.superRefine((data, ctx) => {
        const template = templates.find(t => t.id === data.sportTemplateId);
        if (template && template.elements.length > 0 && !data.element) {
          ctx.addIssue({ code: 'custom', path: ['element'], message: 'Choose an element' });
        }
      }),
    [templates]
  );

  const handleSave = async (data: LogResultFormData) => {
    const min = parseInt(data.searchMin || '0') || 0;
    const sec = parseInt(data.searchSec || '0') || 0;
    const hs = parseInt(data.searchHs || '0') || 0;
    const hasTime = data.searchMin || data.searchSec || data.searchHs;
    const searchTimeSec = hasTime ? min * 60 + sec + hs / 100 : null;
    const template = templates.find(t => t.id === data.sportTemplateId) ?? null;
    await createMutation.mutateAsync({
      dog_id: dogId,
      owner_id: ownerId,
      organization: data.organization,
      sport_template_id: data.sportTemplateId,
      show_name: data.showName,
      trial_date: data.trialDate,
      element: data.element ?? '',
      level: data.level,
      section: hasSection(template, data.element ?? '') ? data.section || null : null,
      result_status: data.resultStatus as ManualResultStatus,
      search_time_seconds: Number.isFinite(searchTimeSec) ? searchTimeSec : null,
      placement: parseInt(data.placement || '', 10) || null,
      points_earned: 0,
      judge: data.judge || null,
      location: data.location || null,
      notes: data.notes || null,
      source: 'manual',
    });
  };

  return (
    <EditPanelWrapper
      open={open}
      onClose={onClose}
      title="Log Result"
      subtitle="Record a result from a previous trial"
      schema={schema}
      initialData={initialData}
      onSave={handleSave}
      forceHasChanges
      saveLabel="Log Result"
      successMessage={addedMessage(undefined, 'Result')}
      size="md"
    >
      <LogResultForm />
    </EditPanelWrapper>
  );
};

export default LogManualResultPanel;
