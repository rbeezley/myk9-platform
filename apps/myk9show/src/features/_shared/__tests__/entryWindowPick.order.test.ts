/**
 * MYK9-2679: the client's entry-window order check agrees with the server's
 * (private.show_entry_window): with the show's zone, both ends resolve to instants, so a
 * spring-forward pick that reads earlier as clock text is still refused.
 */
import { showSchemas } from '@/lib/validation';
import { showToFormData } from '@/components/panels/edit/ShowEditPanel.helpers';
import { isValidEntryDates } from '@/components/shows/wizard/steps/ShowDetailsStep.helpers';
import {
  entryWindowPublishError,
  ENTRY_WINDOW_ORDER_MESSAGE,
} from '@/features/payments/onlineEntryGate';
import { describe, expect, it } from 'vitest';
import {
  entryOrderZone,
  entryPicksOutOfOrder,
  entryTimeOrderError,
  ENTRY_TIME_ORDER_MESSAGE,
} from '../entryWindowPick';

const CHICAGO = 'America/Chicago';
// 2:30 AM does not exist in Chicago on 2027-03-14; Postgres reads it as 2:30 CST (08:30 UTC),
// after the 3:00 AM CDT close (08:00 UTC, refused from 08:01).
const OPEN = { day: '2027-03-14', time: '02:30' };
const CLOSE = { day: '2027-03-14', time: '03:00' };

describe('entryPicksOutOfOrder', () => {
  it('refuses the Chicago spring-forward window the server refuses', () => {
    expect(entryPicksOutOfOrder(OPEN, CLOSE, CHICAGO)).toBe(true);
  });

  it('keeps an ordinary same-day window, and the same minute, in the zone', () => {
    expect(
      entryPicksOutOfOrder(
        { day: '2027-03-14', time: '08:00' },
        { day: '2027-03-14', time: '17:00' },
        CHICAGO
      )
    ).toBe(false);
    expect(
      entryPicksOutOfOrder(
        { day: '2027-03-14', time: '17:00' },
        { day: '2027-03-14', time: '17:00' },
        CHICAGO
      )
    ).toBe(false);
    expect(
      entryPicksOutOfOrder(
        { day: '2027-03-14', time: '17:01' },
        { day: '2027-03-14', time: '17:00' },
        CHICAGO
      )
    ).toBe(true);
  });

  it('without a zone compares the clock text', () => {
    expect(entryPicksOutOfOrder(OPEN, CLOSE)).toBe(false);
  });
});

describe('entryTimeOrderError', () => {
  it("names the order problem for the Chicago window in the show's zone", () => {
    const window = {
      entryOpenDate: '2027-03-14T00:00:00+00:00',
      entryOpenTime: '02:30:00',
      entryCloseDate: '2027-03-14',
      entryCloseTime: '03:00',
    };
    expect(entryTimeOrderError(window, CHICAGO)).toBe(ENTRY_TIME_ORDER_MESSAGE);
    expect(entryTimeOrderError(window)).toBeNull();
  });
});

describe("the call sites resolve the window in the show's zone", () => {
  it('the wizard step refuses the Chicago window with the draft zone', () => {
    expect(isValidEntryDates(OPEN.day, CLOSE.day, OPEN.time, CLOSE.time, CHICAGO)).toBe(false);
    expect(isValidEntryDates(OPEN.day, CLOSE.day, OPEN.time, CLOSE.time)).toBe(true);
  });

  it('the publish list names the order problem with the zone', () => {
    expect(entryWindowPublishError(OPEN.day, CLOSE.day, OPEN.time, CLOSE.time, CHICAGO)).toBe(
      ENTRY_WINDOW_ORDER_MESSAGE
    );
  });

  it("Edit Show's schema refuses it in the first trial's zone", () => {
    const result = showSchemas.edit.safeParse(
      showToFormData({
        id: 'show-1',
        name: 'Spring Trial',
        status: 'draft',
        organization: 'AKC',
        clubId: 'club-1',
        startDate: '2027-04-10',
        endDate: '2027-04-10',
        location: 'Expo Hall',
        entryOpenDate: OPEN.day,
        entryOpenTime: OPEN.time,
        entryCloseDate: CLOSE.day,
        entryCloseTime: CLOSE.time,
        preEntryFee: '30',
        dayOfShowFee: '35',
        trials: [{ id: 't-1', date: '2027-04-10', timezone: CHICAGO }] as never,
      })
    );
    if (result.success) throw new Error('expected a refusal');
    expect(result.error.issues.map(issue => issue.message)).toContain(ENTRY_TIME_ORDER_MESSAGE);
  });

  it('entryOrderZone reads the zone through the registry helper, or none', () => {
    expect(entryOrderZone(CHICAGO)).toBe(CHICAGO);
    expect(entryOrderZone([{ id: 't-1', date: '2027-04-10', timezone: CHICAGO }])).toBe(CHICAGO);
    expect(entryOrderZone(undefined)).toBeUndefined();
    expect(entryOrderZone([])).toBeUndefined();
  });
});
