import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { showToFormData } from '../ShowEditPanel.helpers';
import type { ShowEditFormData } from '../ShowEditPanel.types';
import { withDayOfEntryClose } from '../showEditDayOfEntryClose';

const base = z.object({
  entryCloseDate: z.string(),
  entryCloseTime: z.string().optional(),
}) as unknown as z.ZodSchema<ShowEditFormData>;

const formWith = (entryCloseDate: string, entryCloseTime: string): ShowEditFormData => ({
  ...showToFormData({}),
  entryCloseDate,
  entryCloseTime,
});
// Opened with a close that was already off the event day, so every case below changes it.
const opened = formWith('2027-02-01', '08:00');
const trials = [{ date: '2027-03-06', plannedStartTime: '9:00 AM' }];
const parse = (
  schema: z.ZodSchema<ShowEditFormData>,
  entryCloseDate: string,
  entryCloseTime: string
) => schema.safeParse(formWith(entryCloseDate, entryCloseTime));

describe('withDayOfEntryClose (MYK9-3065)', () => {
  it('passes everything when day-of entries are off or not read yet', () => {
    expect(withDayOfEntryClose(base, undefined, opened)).toBe(base);
    expect(withDayOfEntryClose(base, { accepts: false, trials }, opened)).toBe(base);
  });

  it('accepts a close on the first trial day at least an hour before the start', () => {
    const schema = withDayOfEntryClose(base, { accepts: true, trials }, opened);
    expect(parse(schema, '2027-03-06', '08:00').success).toBe(true);
  });

  it('refuses a close on another day, on the date field', () => {
    const schema = withDayOfEntryClose(base, { accepts: true, trials }, opened);
    const result = parse(schema, '2027-03-01', '08:00');
    expect(result.success).toBe(false);
    expect(!result.success && result.error.issues[0]?.path).toEqual(['entryCloseDate']);
    expect(!result.success && result.error.issues[0]?.message).toMatch(/first trial day/);
  });

  it('refuses a close under an hour before the start, on the time field', () => {
    const schema = withDayOfEntryClose(base, { accepts: true, trials }, opened);
    const result = parse(schema, '2027-03-06', '07:59');
    expect(result.success).toBe(false);
    // Reported on the day field: the Basic Info tab only shows and focuses that one.
    expect(!result.success && result.error.issues[0]?.path).toEqual(['entryCloseDate']);
  });

  it('lets an untouched close pass even when the trial has moved, whatever its notation', () => {
    const schema = withDayOfEntryClose(
      base,
      { accepts: true, trials },
      formWith('2027-03-01T00:00:00+00:00', '08:00')
    );
    expect(parse(schema, '2027-03-01', '08:00').success).toBe(true);
  });
});
