import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { useFormValidation } from './useFormValidation';

const schema = z.object({ name: z.string(), judges: z.array(z.string()) });
const add = (id: string) => (current: string[]) =>
  current.includes(id) ? current : [...current, id];

describe('useFormValidation markSaved (MYK9-3698)', () => {
  it('shows a change saved elsewhere without counting it as an unsaved edit', () => {
    const { result } = renderHook(() => useFormValidation(schema, { name: 'A', judges: ['pat'] }));

    act(() => result.current.markSaved('judges', add('robin')));

    expect(result.current.data.judges).toEqual(['pat', 'robin']);
    expect(result.current.hasChanges).toBe(false);
  });

  it('keeps the edits that are still unsaved', () => {
    const { result } = renderHook(() => useFormValidation(schema, { name: 'A', judges: ['pat'] }));

    act(() => result.current.setValue('name', 'B'));
    act(() => result.current.markSaved('judges', add('robin')));

    expect(result.current.data).toEqual({ name: 'B', judges: ['pat', 'robin'] });
    expect(result.current.hasChanges).toBe(true);
  });
});
