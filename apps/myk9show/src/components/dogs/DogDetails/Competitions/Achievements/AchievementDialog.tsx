import React, { useState } from 'react';
import { z } from 'zod';
import StandardDialog from '@/components/common/StandardDialog';
import { FormField } from '@/components/common/FormField';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import DatePickerField from '@/components/common/DatePickerField';
import { useFormValidation } from '@/hooks/useFormValidation';
import { getTodayLocal } from '@/utils/dateLocal';
import type { Achievement } from '@/types/achievement-types';

export type AchievementValues = Pick<Achievement, 'title' | 'date' | 'description'>;

const achievementSchema = z.object({
  title: z.string().trim().min(1, 'Please enter a title'),
  date: z
    .string()
    .min(1, 'Please select a date')
    // YYYY-MM-DD sorts as a calendar day, so this is the viewer's own today.
    .refine(value => value <= getTodayLocal(), 'The date cannot be in the future'),
  description: z.string().trim().min(1, 'Please enter a description'),
});

interface AchievementDialogProps {
  /** Absent when adding. */
  achievement?: Achievement | undefined;
  onClose: () => void;
  /** Rejects when nothing was saved, so the dialog keeps what was typed. */
  onSave: (values: AchievementValues) => Promise<unknown>;
}

/** Add or edit a hand-entered achievement. Mount it only while open. */
const AchievementDialog: React.FC<AchievementDialogProps> = ({ achievement, onClose, onSave }) => {
  const form = useFormValidation(achievementSchema, {
    title: achievement?.title ?? '',
    date: achievement?.date ?? '',
    description: achievement?.description ?? '',
  });
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);

  const save = form.handleSubmit(async values => {
    setSaving(true);
    setFailed(false);
    try {
      await onSave(values);
      onClose();
    } catch {
      setFailed(true);
      setSaving(false);
    }
  });

  return (
    <StandardDialog
      open
      // Closing mid-save would drop what was typed before we know it saved.
      onClose={() => {
        if (!saving) onClose();
      }}
      onSave={save}
      isSubmitting={saving}
      title={achievement ? 'Edit achievement' : 'Add achievement'}
      description={achievement ? 'Update the achievement details.' : 'Record an achievement.'}
    >
      <fieldset disabled={saving} className="space-y-4">
        {failed && (
          <p role="alert" className="text-sm text-destructive">
            The achievement could not be saved. Check your connection and try again.
          </p>
        )}
        <FormField label="Title" fieldId="title" required error={form.getError('title')}>
          <Input
            id="title"
            value={form.data.title}
            onChange={e => form.setValue('title', e.target.value)}
            onBlur={() => form.touchField('title')}
            {...form.getFieldProps('title')}
          />
        </FormField>
        <FormField label="Date" fieldId="date" required error={form.getError('date')}>
          <DatePickerField
            triggerId="date"
            name="date"
            value={form.data.date}
            onChange={value => form.setValue('date', value)}
            required
          />
        </FormField>
        <FormField
          label="Description"
          fieldId="description"
          required
          error={form.getError('description')}
        >
          <Textarea
            id="description"
            rows={3}
            value={form.data.description}
            onChange={e => form.setValue('description', e.target.value)}
            onBlur={() => form.touchField('description')}
            {...form.getFieldProps('description')}
          />
        </FormField>
      </fieldset>
    </StandardDialog>
  );
};

export default AchievementDialog;
