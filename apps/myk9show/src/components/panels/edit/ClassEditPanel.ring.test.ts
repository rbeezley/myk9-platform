import { describe, expect, it } from 'vitest';

import {
  classToFormData,
  formDataToClass,
  formDataToTrialClass,
  ringPatch,
  trialClassToFormData,
} from './ClassEditPanel.helpers';
import { mapClassInputToUpdate } from '@/services/mappers/classMappers';

describe('Edit class ring (MYK9-3294)', () => {
  it('shows the field only when the class came with its ring', () => {
    expect(classToFormData({ ring: null }).ringLoaded).toBe(true);
    expect(classToFormData({ ring: 'Gym' }).ring).toBe('Gym');
    expect(classToFormData({}).ringLoaded).toBe(false);
  });

  it('saves the ring only after it was changed in this session', () => {
    const untouched = classToFormData({ ring: 'Ring 1' });
    expect(formDataToClass(untouched)).not.toHaveProperty('ring');
    expect(formDataToClass({ ...untouched, ring: ' Ring 2 ', ringEdited: true }).ring).toBe(
      'Ring 2'
    );
  });

  it('works the same in the simple editor Show Desk opens', () => {
    expect(trialClassToFormData({}).ringLoaded).toBe(false);
    const untouched = trialClassToFormData({ ring: 'Ring 1' });
    expect(untouched).toMatchObject({ ringLoaded: true, ring: 'Ring 1' });
    expect(formDataToTrialClass(untouched)).not.toHaveProperty('ring');
    expect(formDataToTrialClass({ ...untouched, ring: '', ringEdited: true }).ring).toBeNull();
  });

  it('clears a posted ring when the field is emptied', () => {
    expect(ringPatch({ ring: '   ', ringEdited: true })).toEqual({ ring: null });
    expect(mapClassInputToUpdate({ ring: null })).toEqual({ ring: null });
    expect(mapClassInputToUpdate({ ring: ' Gym ' })).toEqual({ ring: 'Gym' });
    expect(mapClassInputToUpdate({})).not.toHaveProperty('ring');
  });
});
