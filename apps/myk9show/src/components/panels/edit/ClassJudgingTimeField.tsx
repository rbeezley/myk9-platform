import { DurationInput } from '@myk9/scoring-ui';
import { FormField } from '@/components/common/FormField';
import { classDurationMaxSeconds } from '@/lib/validation';
import { useEditPanel } from './useEditPanel';

interface ClassJudgingTimeFormData extends Record<string, unknown> {
  element: string;
  /** m:ss a dog; blank means no time of its own. */
  estimatedJudgingTime?: string;
  /** False when the class came from a source that did not carry its time: no field is shown. */
  judgingTimeLoaded?: boolean;
  /** Set once the time is changed in this session; only then is it saved. */
  judgingTimeEdited?: boolean;
}

const NOTE_ID = 'estimatedJudgingTime-note';

/**
 * "Judging time per dog" inside Edit class (MYK9-3769), saved to
 * `classes.judging_seconds_per_dog`. The Judge's Schedule and Judge Entry Counts add up their estimates from it.
 */
export function ClassJudgingTimeField({ compact = false }: { compact?: boolean }) {
  const { data, form } = useEditPanel<ClassJudgingTimeFormData>();
  if (!data.judgingTimeLoaded) return null;
  const error = form?.getError('estimatedJudgingTime');
  const input = (
    <DurationInput
      kind="max"
      id="estimatedJudgingTime"
      value={data.estimatedJudgingTime ?? ''}
      onChange={value => {
        form?.setValue('estimatedJudgingTime', value);
        form?.setValue('judgingTimeEdited', true);
      }}
      range={{ low: 1, high: classDurationMaxSeconds(data.element) }}
      {...(compact && { ariaLabel: 'Judging time per dog' })}
      // Not FormField's `hint`: its id is the one DurationInput gives its own preview line.
      describedBy={NOTE_ID}
      className="h-11 max-w-32 rounded-md border border-input bg-background px-3 text-center font-mono text-base"
    />
  );
  const hint =
    'Used for the estimated time on the judge reports. Left blank, AKC classes use AKC’s time for the level; UKC and ASCA print none.';
  // The Show day card labels it like its neighbours (MYK9-2856).
  if (compact) {
    return (
      <>
        {input}
        <p id={NOTE_ID} className="text-xs text-muted-foreground">
          {hint}
        </p>
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </>
    );
  }
  return (
    <FormField label="Judging time per dog" fieldId="estimatedJudgingTime" error={error}>
      {input}
      <p id={NOTE_ID} className="text-xs text-muted-foreground">
        {hint}
      </p>
    </FormField>
  );
}
