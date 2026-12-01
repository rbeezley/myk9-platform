import { describe, expect, it } from 'vitest';
import type { Show } from '@/types/show-types';
import { showSchemas } from '@/lib/validation';
import { changedShowSaveData, formDataToShow, showToFormData } from '../ShowEditPanel.helpers';

// MYK9-2644: the "We take day-of-show entries" switch loads into the form, reads as on when the
// show has no value (the column default), and saves only when the user changes it.
const baseShow = {
  id: 'show-1',
  name: 'Spring Trial',
  organization: 'AKC',
  clubId: 'club-1',
  preEntryFee: '30',
  dayOfShowFee: '35',
} as unknown as Show;

describe('ShowEditPanel acceptsDayOfEntries', () => {
  it('loads a saved off switch into the form', () => {
    expect(showToFormData({ ...baseShow, acceptsDayOfEntries: false }).acceptsDayOfEntries).toBe(
      false
    );
  });

  it('reads an absent value as on', () => {
    expect(showToFormData(baseShow).acceptsDayOfEntries).toBe(true);
  });

  it('sends the switch when it is turned off, and only then', () => {
    const initial = showToFormData(baseShow);
    const off = changedShowSaveData(initial, { ...initial, acceptsDayOfEntries: false });
    expect(off).toMatchObject({ acceptsDayOfEntries: false });
    expect(changedShowSaveData(initial, { ...initial })).not.toHaveProperty('acceptsDayOfEntries');
  });
});

describe('a show that takes no day-of entries has no day-of fee', () => {
  it('saves the day-of fee as blank, which the store writes as null', () => {
    const form = { ...showToFormData(baseShow), acceptsDayOfEntries: false };
    expect(form.dayOfShowFee).toBe('35');
    expect(formDataToShow(form).dayOfShowFee).toBe('');
  });

  it('keeps the fee when day-of entries are taken', () => {
    expect(formDataToShow(showToFormData(baseShow)).dayOfShowFee).toBe('35');
  });

  it('refuses the Edit show form when entries close on show day', () => {
    const form = {
      ...showToFormData(baseShow),
      startDate: '2026-09-17',
      entryCloseDate: '2026-09-17',
      acceptsDayOfEntries: false,
    };
    const result = showSchemas.edit.safeParse(form);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map(issue => issue.path.join('.'))).toContain(
      'acceptsDayOfEntries'
    );
    const dayBefore = showSchemas.edit.safeParse({ ...form, entryCloseDate: '2026-09-16' });
    expect(dayBefore.error?.issues.map(issue => issue.path.join('.')) ?? []).not.toContain(
      'acceptsDayOfEntries'
    );
  });
});
