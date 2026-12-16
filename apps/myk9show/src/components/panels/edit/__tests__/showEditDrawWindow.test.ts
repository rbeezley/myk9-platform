import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { showToFormData } from '../ShowEditPanel.helpers';
import type { ShowEditFormData } from '../ShowEditPanel.types';
import { withDrawWindowMinimum } from '../showEditDrawWindow';

const base = z.object({
  entryOpenDate: z.string(),
  entryOpenTime: z.string().optional(),
  entryCloseDate: z.string(),
  entryCloseTime: z.string().optional(),
}) as unknown as z.ZodSchema<ShowEditFormData>;

const form = (over: Partial<ShowEditFormData>): ShowEditFormData => ({
  ...showToFormData({}),
  entryOpenDate: '2027-03-01',
  entryOpenTime: '09:00',
  entryCloseDate: '2027-03-20',
  entryCloseTime: '17:00',
  ...over,
});
const opened = form({});
const draw = {
  entryMethod: 'random_draw' as const,
  drawPeriod: { closeDate: null, closeTime: null },
};

describe('withDrawWindowMinimum (MYK9-3070)', () => {
  it('passes everything for a first-received show or before the settings are read', () => {
    expect(withDrawWindowMinimum(base, undefined, opened)).toBe(base);
    expect(withDrawWindowMinimum(base, { ...draw, entryMethod: 'first_received' }, opened)).toBe(
      base
    );
  });

  it('accepts a window of 7 days or more', () => {
    const schema = withDrawWindowMinimum(base, draw, opened);
    expect(
      schema.safeParse(form({ entryCloseDate: '2027-03-08', entryCloseTime: '09:00' })).success
    ).toBe(true);
  });

  it('refuses a shortened close, on the closing day field, with the earliest allowed end', () => {
    const schema = withDrawWindowMinimum(base, draw, opened);
    const result = schema.safeParse(form({ entryCloseDate: '2027-03-05' }));
    expect(result.success).toBe(false);
    expect(!result.success && result.error.issues[0]?.path).toEqual(['entryCloseDate']);
    expect(!result.success && result.error.issues[0]?.message).toContain(
      'March 8, 2027 at 9:00 AM'
    );
  });

  it('puts the refusal on the opening day when that is what moved', () => {
    const schema = withDrawWindowMinimum(base, draw, opened);
    const result = schema.safeParse(form({ entryOpenDate: '2027-03-18' }));
    expect(result.success).toBe(false);
    expect(!result.success && result.error.issues[0]?.path).toEqual(['entryOpenDate']);
  });

  it('stops checking once the draw has run', () => {
    expect(withDrawWindowMinimum(base, { ...draw, drawRan: true }, opened)).toBe(base);
  });

  it('counts a separate draw period end', () => {
    const schema = withDrawWindowMinimum(
      base,
      { ...draw, drawPeriod: { closeDate: '2027-03-04', closeTime: '17:00' } },
      opened
    );
    expect(schema.safeParse(form({ entryCloseDate: '2027-03-25' })).success).toBe(false);
  });

  it('does not block a save that leaves an already short window as it was', () => {
    const shortOpened = form({ entryCloseDate: '2027-03-03' });
    const schema = withDrawWindowMinimum(base, draw, shortOpened);
    expect(schema.safeParse(shortOpened).success).toBe(true);
  });
});
