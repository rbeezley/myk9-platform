import { Input } from '@/components/ui/input';
import { FormField } from '@/components/common/FormField';
import { useEditPanel } from './useEditPanel';

/** The longest ring the database accepts (`classes_ring_short`). */
export const CLASS_RING_MAX_LENGTH = 40;

interface ClassRingFormData extends Record<string, unknown> {
  /** `classes.ring`; empty means not posted yet. */
  ring?: string;
  /** False when the class came from a source that did not carry its ring: no field is shown. */
  ringLoaded?: boolean;
  /** Set once the ring is changed in this session; only then is it saved. */
  ringEdited?: boolean;
}

/**
 * "Ring" inside Edit class (MYK9-3294). The secretary posts where the class runs as short text
 * ("Ring 2", "Gym"); exhibitors and judges see it once it is posted. Empty means not posted.
 * Shared by the full and the simple form, the same way the entry fee is.
 */
export function ClassRingField({ compact = false }: { compact?: boolean }) {
  const { data, form } = useEditPanel<ClassRingFormData>();
  if (!data.ringLoaded) return null;
  const error = form?.getError('ring');
  const input = (
    <Input
      id="classRing"
      value={data.ring ?? ''}
      maxLength={CLASS_RING_MAX_LENGTH}
      autoComplete="off"
      onChange={event => {
        form?.setValue('ring', event.target.value);
        form?.setValue('ringEdited', true);
      }}
      placeholder="Not posted yet"
      aria-invalid={!!error}
      aria-describedby={compact ? undefined : 'classRing-hint'}
      aria-label={compact ? 'Ring' : undefined}
    />
  );
  // The Show day card labels it like its neighbours (MYK9-2856).
  if (compact) {
    return (
      <>
        {input}
        {error && (
          <p className="text-sm text-destructive" role="alert">
            {error}
          </p>
        )}
      </>
    );
  }
  return (
    <FormField
      label="Ring"
      fieldId="classRing"
      optional
      error={error}
      hint="Where this class runs, for example Ring 2 or Gym. The judge sees it on their class list once you save."
    >
      {input}
    </FormField>
  );
}
