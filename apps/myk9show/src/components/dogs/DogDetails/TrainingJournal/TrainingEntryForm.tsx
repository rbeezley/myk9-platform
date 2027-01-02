import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { RichTextEditor } from './RichTextEditor';
import type { TrainingEntry } from './EnhancedTrainingJournal';
import { progressLabels } from './TrainingJournal.constants';
import { TRAINING_ELEMENTS } from './trainingElements';
import { formatDateLocal, getTodayLocal, parseLocalDateString } from '@/utils/dateLocal';

interface TrainingEntryFormProps {
  entry?: TrainingEntry;
  /** Element already picked for a new entry. */
  initialElement?: string | null;
  onSubmit: (data: Omit<TrainingEntry, 'id'>) => void;
  onCancel: () => void;
}

export function TrainingEntryForm({
  entry,
  initialElement,
  onSubmit,
  onCancel,
}: TrainingEntryFormProps) {
  const [formData, setFormData] = useState({
    title: entry?.title || '',
    content: entry?.content || '',
    date: entry?.date || new Date(),
    duration: entry?.duration || 30,
    skills: entry?.skills || (initialElement ? [initialElement] : []),
    progress: entry?.progress || 'good',
    photos: entry?.photos || [],
    notes: entry?.notes || '',
  });

  // Keep any element an older entry carries that is not in the list, so editing never drops it.
  const elementChoices = [...new Set([...TRAINING_ELEMENTS, ...(entry?.skills ?? []), 'Other'])];

  const toggleElement = (element: string) =>
    setFormData(prev => ({
      ...prev,
      skills: prev.skills.includes(element)
        ? prev.skills.filter(skill => skill !== element)
        : [...prev.skills, element],
    }));

  // The button submits outside a <form>, so the date input's `max` is not enforced for typed dates.
  const isFutureDate = formatDateLocal(formData.date) > getTodayLocal();

  const handleSubmit = () => {
    if (isFutureDate) return;
    onSubmit(formData as Omit<TrainingEntry, 'id'>);
    onCancel();
  };

  return (
    <div className="space-y-6">
      <fieldset>
        <legend className="block text-sm font-medium mb-2">What did you work on?</legend>
        <div className="flex flex-wrap gap-2">
          {elementChoices.map(element => (
            <Button
              key={element}
              type="button"
              variant={formData.skills.includes(element) ? 'default' : 'outline'}
              aria-pressed={formData.skills.includes(element)}
              onClick={() => toggleElement(element)}
              className="min-h-11 rounded-full"
            >
              {element}
            </Button>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div>
          <label htmlFor="training-entry-title" className="block text-sm font-medium mb-2">
            Session Title <span aria-hidden="true">*</span>
          </label>
          <Input
            id="training-entry-title"
            required
            value={formData.title}
            onChange={e => setFormData(prev => ({ ...prev, title: e.target.value }))}
            placeholder="e.g., Basic obedience training"
            className="min-h-11"
          />
        </div>

        <div>
          <label htmlFor="training-entry-date" className="block text-sm font-medium mb-2">
            Date
          </label>
          <Input
            id="training-entry-date"
            type="date"
            max={getTodayLocal()}
            value={formatDateLocal(formData.date)}
            onChange={e => {
              const date = parseLocalDateString(e.target.value);
              if (date) setFormData(prev => ({ ...prev, date }));
            }}
            aria-invalid={isFutureDate}
            aria-describedby={isFutureDate ? 'training-entry-date-error' : undefined}
            className="min-h-11"
          />
          {isFutureDate && (
            <p
              id="training-entry-date-error"
              role="alert"
              className="mt-1 text-sm text-destructive"
            >
              The date can't be in the future.
            </p>
          )}
        </div>

        <div>
          <label htmlFor="training-entry-duration" className="block text-sm font-medium mb-2">
            Duration (minutes)
          </label>
          <Input
            id="training-entry-duration"
            type="number"
            value={formData.duration}
            onChange={e =>
              setFormData(prev => ({ ...prev, duration: parseInt(e.target.value) || 0 }))
            }
            className="min-h-11"
          />
        </div>

        <div>
          <label htmlFor="training-entry-progress" className="block text-sm font-medium mb-2">
            Progress
          </label>
          <select
            id="training-entry-progress"
            value={formData.progress}
            onChange={e =>
              setFormData(prev => ({
                ...prev,
                progress: e.target.value as TrainingEntry['progress'],
              }))
            }
            className="w-full px-3 py-2 border rounded-md min-h-11"
          >
            {Object.entries(progressLabels).map(([key, label]) => (
              <option key={key} value={key}>
                {label}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium mb-2">Training Notes</label>
        <RichTextEditor
          content={formData.content}
          onChange={content => setFormData(prev => ({ ...prev, content }))}
          placeholder="Describe what you worked on, how your dog performed, and any observations..."
        />
      </div>

      <div className="flex justify-end gap-2">
        <Button variant="outline" onClick={onCancel} className="min-h-11">
          Cancel
        </Button>
        <Button
          onClick={handleSubmit}
          disabled={!formData.title.trim() || isFutureDate}
          className="min-h-11"
        >
          {entry ? 'Update' : 'Add'} Entry
        </Button>
      </div>
    </div>
  );
}
