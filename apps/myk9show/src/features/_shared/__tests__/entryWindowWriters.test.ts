/**
 * MYK9-2679 (plan docs/plan-entry-window-times.md section 8, writers): every form-side order check
 * compares the opening and closing moments as `show_publish_blockers_for` does, so a same-day
 * window opening before it closes passes and the reverse is refused; and every write path
 * carries both times.
 */
import { describe, expect, it } from 'vitest';
import {
  ENTRY_WINDOW_CLOSES_BEFORE_OPEN,
  entryMomentsOutOfOrder,
} from '@/features/_shared/entryWindowMoment';
import {
  ENTRY_WINDOW_ORDER_MESSAGE,
  entryWindowPublishError,
} from '@/features/payments/onlineEntryGate';
import { computeWizardPublishBlockers } from '@/features/publishing/publishBlockers';
import { getShowDetailsValidationMessages } from '@/pages/secretary/ShowCreationWizard/showCreationWizardValidation';
import { isValidEntryDates } from '@/components/shows/wizard/steps/ShowDetailsStep.helpers';
import { showSchemas } from '@/lib/validation';
import { SHOW_UPDATE_FIELDS, toReplicatedUpdates } from '@/store/showUpdateFields';
import {
  changedShowSaveData,
  showToFormData,
} from '@/components/panels/edit/ShowEditPanel.helpers';
import { mapShowInputToUpdate } from '@/services/mappers/showMappers';
import type { Show } from '@/types/show-types';

const SAME_DAY = '2026-12-05';

describe('entryMomentsOutOfOrder', () => {
  it('passes a same-day window opening before it closes, and an equal minute', () => {
    const fields = { entryOpenDate: SAME_DAY, entryCloseDate: SAME_DAY };
    expect(
      entryMomentsOutOfOrder({ ...fields, entryOpenTime: '08:00', entryCloseTime: '17:00' })
    ).toBe(false);
    // The server's closes_at is the close minute + 1, so open == close is still in order.
    expect(
      entryMomentsOutOfOrder({ ...fields, entryOpenTime: '17:00', entryCloseTime: '17:00' })
    ).toBe(false);
  });

  it('refuses a same-day window closing before it opens', () => {
    expect(
      entryMomentsOutOfOrder({
        entryOpenDate: SAME_DAY,
        entryOpenTime: '17:00',
        entryCloseDate: SAME_DAY,
        entryCloseTime: '08:00:00',
      })
    ).toBe(true);
  });

  it('keeps the whole-day rule when no time is stored', () => {
    expect(entryMomentsOutOfOrder({ entryOpenDate: SAME_DAY, entryCloseDate: SAME_DAY })).toBe(
      false
    );
    expect(entryMomentsOutOfOrder({ entryOpenDate: '2026-12-06', entryCloseDate: SAME_DAY })).toBe(
      true
    );
  });
});

describe('form-side order checks compare the moments', () => {
  it('entryWindowPublishError: accepts open-before-close on one day, refuses the reverse', () => {
    expect(
      entryWindowPublishError(SAME_DAY, SAME_DAY, { openTime: '08:00', closeTime: '17:00' })
    ).toBeNull();
    expect(
      entryWindowPublishError(SAME_DAY, SAME_DAY, { openTime: '17:00', closeTime: '08:00' })
    ).toBe(ENTRY_WINDOW_ORDER_MESSAGE);
  });

  it("the wizard's Review list names the same blocker the server would", () => {
    const keys = (openTime: string, closeTime: string) =>
      computeWizardPublishBlockers({
        clubBlockers: [],
        entryOpenDate: SAME_DAY,
        entryCloseDate: SAME_DAY,
        entryOpenTime: openTime,
        entryCloseTime: closeTime,
      }).map(line => line.key);
    expect(keys('08:00', '17:00')).not.toContain('entry_dates_out_of_order');
    expect(keys('17:00', '08:00')).toContain('entry_dates_out_of_order');
  });

  it("the wizard's Show Details step and inline check", () => {
    const show = {
      name: 'Audit Show',
      organization: 'AKC',
      location: 'Somewhere',
      clubId: 'club-1',
      officials: { chairman: ['p1'], secretary: ['p2'], steward: [] },
      startDate: '2026-12-12',
      endDate: '2026-12-13',
      entryOpenDate: SAME_DAY,
      entryCloseDate: SAME_DAY,
    };
    expect(
      getShowDetailsValidationMessages({ ...show, entryOpenTime: '08:00', entryCloseTime: '17:00' })
    ).not.toContain(ENTRY_WINDOW_CLOSES_BEFORE_OPEN);
    expect(
      getShowDetailsValidationMessages({ ...show, entryOpenTime: '17:00', entryCloseTime: '08:00' })
    ).toContain(ENTRY_WINDOW_CLOSES_BEFORE_OPEN);
    expect(isValidEntryDates(SAME_DAY, SAME_DAY, '08:00', '17:00')).toBe(true);
    expect(isValidEntryDates(SAME_DAY, SAME_DAY, '17:00', '08:00')).toBe(false);
  });

  it('Edit Show refuses a same-day window closing before it opens', () => {
    const form = showToFormData({
      id: 'show-1',
      name: 'Fall Trial',
      clubId: 'club-1',
      entryOpenDate: SAME_DAY,
      entryCloseDate: SAME_DAY,
      entryOpenTime: '08:00:00',
      entryCloseTime: '17:00:00',
    });
    expect(showSchemas.edit.safeParse(form).success).toBe(true);
    const reversed = showSchemas.edit.safeParse({ ...form, entryCloseTime: '07:00' });
    expect(reversed.success).toBe(false);
    expect(reversed.error?.issues[0]?.message).toBe(ENTRY_WINDOW_CLOSES_BEFORE_OPEN);
  });
});

describe('write paths carry both times', () => {
  it('showUpdateFields maps both times onto the replicated row', () => {
    expect(SHOW_UPDATE_FIELDS.entryOpenTime).toEqual({ when: 'defined' });
    expect(SHOW_UPDATE_FIELDS.entryCloseTime).toEqual({ when: 'defined' });
    expect(toReplicatedUpdates({ entryOpenTime: '09:15', entryCloseTime: '17:00' })).toEqual({
      entryOpenTime: '09:15',
      entryCloseTime: '17:00',
    });
    expect(toReplicatedUpdates({ entryOpenTime: undefined })).toEqual({});
  });

  it('the PostgREST show mappers name a time only when there is one', () => {
    expect(mapShowInputToUpdate({ entryCloseTime: '17:00' })).toEqual({
      entry_close_time: '17:00',
    });
    expect(mapShowInputToUpdate({ entryOpenTime: undefined })).toEqual({});
  });

  it('Edit Show reads both times back and a close-only edit sends only the close', () => {
    const show: Partial<Show> = {
      id: 'show-1',
      name: 'Fall Trial',
      entryOpenDate: '2026-10-01T00:00:00+00:00',
      entryCloseDate: '2026-10-24T00:00:00+00:00',
      entryOpenTime: '08:00:00',
      entryCloseTime: '23:59:00',
    };
    const opened = showToFormData(show);
    expect(opened).toMatchObject({ entryOpenTime: '08:00', entryCloseTime: '23:59' });

    const saved = changedShowSaveData(opened, { ...opened, entryCloseTime: '17:00' });
    // The judge list always rides along (the caller diffs it); no other field does.
    expect(saved).toEqual({ assignedJudges: [], entryCloseTime: '17:00' });
    expect(saved).not.toHaveProperty('entryOpenTime');
  });
});
