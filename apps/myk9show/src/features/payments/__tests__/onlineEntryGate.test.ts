import { describe, it, expect, afterEach } from 'vitest';
import {
  isPublishGateDbError,
  publishGateDbErrorMessage,
  PUBLISH_BLOCKED_MESSAGE,
  PUBLISH_GATE_ERRCODE,
  PUBLISH_GATE_ERRCODE_UNAUTHORIZED,
  CLUB_UNAUTHORIZED_MESSAGE,
  CLUB_REQUIRED_MESSAGE,
  PREMIUM_NOT_PUBLISHED_MESSAGE,
  PUBLISH_GATE_MESSAGES,
  entryWindowPublishError,
  ENTRY_WINDOW_REQUIRED_MESSAGE,
  ENTRY_WINDOW_ORDER_MESSAGE,
  PUBLISH_GATE_ERRCODE_ENTRY_WINDOW,
} from '../onlineEntryGate';
import { createDatabaseError } from '@/services/database/databaseError';

// MYK9-579: enforce_show_publish_gate() (supabase/migrations/20260916003500)
// is the DB-side backstop for this same gate. It raises SQLSTATE MK003 for
// BOTH of its refusals (missing club, and no payouts-enabled Stripe account),
// with its own RAISE EXCEPTION text already equal to this module's friendly
// copy — these two helpers are how a mutation catch block recognizes and
// surfaces that refusal.
describe('isPublishGateDbError', () => {
  it('recognizes the trigger SQLSTATE on a DatabaseError-shaped object', () => {
    expect(
      isPublishGateDbError({ code: PUBLISH_GATE_ERRCODE, message: PUBLISH_BLOCKED_MESSAGE })
    ).toBe(true);
  });

  it('does not match an unrelated error code', () => {
    expect(isPublishGateDbError({ code: '23503', message: 'foreign key violation' })).toBe(false);
    expect(isPublishGateDbError({ code: 'MK002', message: 'paid or scored entries' })).toBe(false);
  });

  it('does not match a plain Error with no code, a string, or nullish values', () => {
    expect(isPublishGateDbError(new Error('Network error'))).toBe(false);
    expect(isPublishGateDbError('some string')).toBe(false);
    expect(isPublishGateDbError(null)).toBe(false);
    expect(isPublishGateDbError(undefined)).toBe(false);
  });
});

// MYK9-572: enforce_show_publish_gate() also raises MK004 when the club
// exists but is not yet authorized by a site admin — a distinct SQLSTATE
// from the Stripe-readiness refusal (MK003) so the client can show distinct
// copy, recognized by the same two helpers.
describe('isPublishGateDbError / publishGateDbErrorMessage — club-authorization refusal (MK004)', () => {
  it('recognizes the club-authorization SQLSTATE', () => {
    expect(
      isPublishGateDbError({
        code: PUBLISH_GATE_ERRCODE_UNAUTHORIZED,
        message: CLUB_UNAUTHORIZED_MESSAGE,
      })
    ).toBe(true);
  });

  it('trusts the DB text verbatim for the club-authorization refusal', () => {
    const dbError = { code: PUBLISH_GATE_ERRCODE_UNAUTHORIZED, message: CLUB_UNAUTHORIZED_MESSAGE };
    expect(publishGateDbErrorMessage(dbError)).toBe(CLUB_UNAUTHORIZED_MESSAGE);
  });
});

describe('publishGateDbErrorMessage', () => {
  it('trusts the DB text verbatim for the no-Stripe-account refusal', () => {
    const dbError = { code: PUBLISH_GATE_ERRCODE, message: PUBLISH_BLOCKED_MESSAGE };
    expect(publishGateDbErrorMessage(dbError)).toBe(PUBLISH_BLOCKED_MESSAGE);
  });

  it('trusts the DB text verbatim for the missing-club refusal — a DIFFERENT message under the SAME code', () => {
    const dbError = { code: PUBLISH_GATE_ERRCODE, message: CLUB_REQUIRED_MESSAGE };
    expect(publishGateDbErrorMessage(dbError)).toBe(CLUB_REQUIRED_MESSAGE);
  });

  it('trusts the DB text verbatim for the unpublished-premium refusal (MYK9-2197)', () => {
    const dbError = { code: PUBLISH_GATE_ERRCODE, message: PREMIUM_NOT_PUBLISHED_MESSAGE };
    expect(publishGateDbErrorMessage(dbError)).toBe(PREMIUM_NOT_PUBLISHED_MESSAGE);
    expect(PUBLISH_GATE_MESSAGES).toContain(PREMIUM_NOT_PUBLISHED_MESSAGE);
    expect(PREMIUM_NOT_PUBLISHED_MESSAGE).not.toContain('\u2014');
  });

  it('returns null for any error that is not the publish-gate refusal', () => {
    expect(publishGateDbErrorMessage(new Error('Network error'))).toBeNull();
    expect(publishGateDbErrorMessage({ code: '23503', message: 'nope' })).toBeNull();
  });

  // Nothing pinned the plain-object shape createDatabaseError actually
  // produces -- the tests above hand-build { code, message } literals, but
  // the real pill catch block (ShowStatusPill.tsx) receives whatever
  // createDatabaseError() (services/database/databaseError.ts) returns for
  // the DB trigger's rejection. Prove the friendly copy survives that shape
  // too, not just the hand-built one.
  it('survives the real createDatabaseError() shape the pill actually catches', () => {
    const dbError = createDatabaseError({
      code: PUBLISH_GATE_ERRCODE,
      message: PUBLISH_BLOCKED_MESSAGE,
    });

    expect(isPublishGateDbError(dbError)).toBe(true);
    expect(publishGateDbErrorMessage(dbError)).toBe(PUBLISH_BLOCKED_MESSAGE);
  });
});

// MYK9-716: a draft may have no entry window, but publishing requires one.
// Mirrors enforce_show_publish_gate()'s MK005 refusal
// (supabase/migrations/20260925023700).
describe('entryWindowPublishError', () => {
  const OPEN = '2026-10-01T12:00:00.000Z';
  const CLOSE = '2026-10-20T04:59:00.000Z';

  it('passes a window that opens before it closes', () => {
    expect(entryWindowPublishError(OPEN, CLOSE)).toBeNull();
  });

  it('requires both dates', () => {
    expect(entryWindowPublishError(null, null)).toBe(ENTRY_WINDOW_REQUIRED_MESSAGE);
    expect(entryWindowPublishError(undefined, CLOSE)).toBe(ENTRY_WINDOW_REQUIRED_MESSAGE);
    expect(entryWindowPublishError(OPEN, '')).toBe(ENTRY_WINDOW_REQUIRED_MESSAGE);
    expect(entryWindowPublishError('  ', CLOSE)).toBe(ENTRY_WINDOW_REQUIRED_MESSAGE);
  });

  it('treats an unparseable date as missing, not as set', () => {
    expect(entryWindowPublishError('not a date', CLOSE)).toBe(ENTRY_WINDOW_REQUIRED_MESSAGE);
  });

  // MYK9-2679: the times as picked, compared as the server's entry_dates_out_of_order does.
  it('passes a same-day window that opens before it closes and refuses the reverse', () => {
    expect(entryWindowPublishError('2026-10-01', '2026-10-01', '08:00', '17:00')).toBeNull();
    expect(entryWindowPublishError('2026-10-01', '2026-10-01', '17:00', '17:00')).toBeNull();
    expect(entryWindowPublishError('2026-10-01', '2026-10-01', '17:00', '08:00')).toBe(
      ENTRY_WINDOW_ORDER_MESSAGE
    );
    // A missing time is the column default, so a same-day window with none still passes.
    expect(entryWindowPublishError('2026-10-01', '2026-10-01')).toBeNull();
  });

  it('refuses a window that closes before it opens', () => {
    expect(entryWindowPublishError(CLOSE, OPEN)).toBe(ENTRY_WINDOW_ORDER_MESSAGE);
  });

  // Entry dates are persisted as calendar days (the online create path stores
  // toLocalDateOnly, i.e. midnight UTC) and the close day is inclusive, so a
  // same-day window is a one-day window. The wizard's picker stores 8:00 AM
  // and 11:59 PM; once persisted both read as the same midnight. Neither
  // shape may be refused, or Review would pass what the trigger rejects.
  it('accepts a same-day window, both as the wizard holds it and as it is stored', () => {
    expect(
      entryWindowPublishError('2026-10-01T13:00:00.000Z', '2026-10-02T04:59:00.000Z')
    ).toBeNull();
    expect(
      entryWindowPublishError('2026-10-01T00:00:00+00:00', '2026-10-01T00:00:00+00:00')
    ).toBeNull();
  });

  // Codex round 3: the rule compares the calendar dates exactly as the save
  // stores them (toLocalDateOnly), never raw times. Picking one day with the
  // close time earlier than the open time stores the same date twice, which
  // the trigger accepts, so the client must not warn.
  it('accepts a same-day window whose close time is earlier than its open time', () => {
    const open = new Date(2026, 9, 1, 20, 0).toISOString();
    const close = new Date(2026, 9, 1, 8, 0).toISOString();
    expect(entryWindowPublishError(open, close)).toBeNull();
  });

  // Every show write now stores the calendar day (ReplicatedShowsTable runs
  // toLocalDateOnly like the online create), so the pill sees either the
  // written date-only value or the server's midnight-UTC read-back. Both must
  // decide the same way in every timezone, exactly as the trigger does.
  describe.each(['America/Los_Angeles', 'Pacific/Auckland'])('with normalized values in %s', tz => {
    const originalTimezone = process.env.TZ;
    afterEach(() => {
      if (originalTimezone) process.env.TZ = originalTimezone;
      else delete process.env.TZ;
    });

    it('treats the written day and its midnight-UTC read-back as the same day', () => {
      process.env.TZ = tz;
      expect(entryWindowPublishError('2026-10-01', '2026-10-01T00:00:00+00:00')).toBeNull();
      expect(entryWindowPublishError('2026-10-01T00:00:00+00:00', '2026-10-01')).toBeNull();
      expect(entryWindowPublishError('2026-10-02', '2026-10-01T00:00:00+00:00')).toBe(
        ENTRY_WINDOW_ORDER_MESSAGE
      );
      expect(entryWindowPublishError('2026-10-02T00:00:00+00:00', '2026-10-01')).toBe(
        ENTRY_WINDOW_ORDER_MESSAGE
      );
    });
  });

  it('recognises the trigger refusal (MK005) as a publish-gate error with its own copy', () => {
    const dbError = createDatabaseError({
      code: PUBLISH_GATE_ERRCODE_ENTRY_WINDOW,
      message: ENTRY_WINDOW_REQUIRED_MESSAGE,
    });
    expect(PUBLISH_GATE_ERRCODE_ENTRY_WINDOW).toBe('MK005');
    expect(isPublishGateDbError(dbError)).toBe(true);
    expect(publishGateDbErrorMessage(dbError)).toBe(ENTRY_WINDOW_REQUIRED_MESSAGE);
  });
});
