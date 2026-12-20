import { describe, it, expect } from 'vitest';
import {
  resolveShowTimePhase,
} from '../reportPhaseOrder';

const MARCH_22 = new Date(2026, 2, 22, 9, 0, 0);

describe('resolveShowTimePhase', () => {
  it('reads a show that has not started as before', () => {
    expect(resolveShowTimePhase({ startDate: '2026-03-25', endDate: '2026-03-26' }, MARCH_22)).toBe(
      'before'
    );
  });

  it('reads a running show as during, on the first day and the last', () => {
    // Both bounds inclusive: the first and last day of a show ARE show days.
    expect(resolveShowTimePhase({ startDate: '2026-03-22', endDate: '2026-03-24' }, MARCH_22)).toBe(
      'during'
    );
    expect(resolveShowTimePhase({ startDate: '2026-03-20', endDate: '2026-03-22' }, MARCH_22)).toBe(
      'during'
    );
  });

  it('reads a finished show as after', () => {
    expect(resolveShowTimePhase({ startDate: '2026-03-18', endDate: '2026-03-20' }, MARCH_22)).toBe(
      'after'
    );
  });

  it('treats a missing endDate as a one-day show', () => {
    expect(resolveShowTimePhase({ startDate: '2026-03-22' }, MARCH_22)).toBe('during');
    expect(resolveShowTimePhase({ startDate: '2026-03-21' }, MARCH_22)).toBe('after');
  });

  it('treats an invalid end-before-start range as unknown', () => {
    expect(resolveShowTimePhase({ startDate: '2026-03-25', endDate: '2026-03-20' }, MARCH_22)).toBe(
      'unknown'
    );
  });

  it('treats malformed date values as unknown', () => {
    expect(resolveShowTimePhase({ startDate: '2026-03-01', endDate: '2026-03-xx' }, MARCH_22)).toBe(
      'unknown'
    );
    expect(resolveShowTimePhase({ startDate: '2026-02-30', endDate: '2026-03-02' }, MARCH_22)).toBe(
      'unknown'
    );
    expect(resolveShowTimePhase({ startDate: '2026-03-22T99:99:99Z' }, MARCH_22)).toBe('unknown');
  });

  it('accepts timestamps with PostgreSQL fractional-second precision', () => {
    expect(
      resolveShowTimePhase(
        {
          startDate: '2026-03-22T00:00:00.123456Z',
          endDate: '2026-03-23T00:00:00.123456Z',
        },
        MARCH_22
      )
    ).toBe('during');
  });

  it('accepts the space-separated Postgres timestamp format', () => {
    expect(
      resolveShowTimePhase(
        {
          startDate: '2026-03-22 00:00:00+00',
          endDate: '2026-03-23 00:00:00+00',
        },
        MARCH_22
      )
    ).toBe('during');
  });

  it('treats an invalid today value as unknown', () => {
    expect(
      resolveShowTimePhase(
        { startDate: '2026-03-20', endDate: '2026-03-24' },
        new Date('not-a-date')
      )
    ).toBe('unknown');
  });

  it('reads a show with no dates, a null show, and an undefined show as unknown', () => {
    expect(resolveShowTimePhase({}, MARCH_22)).toBe('unknown');
    expect(resolveShowTimePhase({ startDate: null, endDate: null }, MARCH_22)).toBe('unknown');
    expect(resolveShowTimePhase(null, MARCH_22)).toBe('unknown');
    expect(resolveShowTimePhase(undefined, MARCH_22)).toBe('unknown');
  });

  it('compares calendar days in LOCAL time, not UTC', () => {
    // Force a venue timezone whose local date differs from UTC. `toISOString()`
    // would push this instant to the next day and demote the show to 'after'.
    const originalTimezone = process.env.TZ;
    process.env.TZ = 'America/Chicago';
    try {
      const eveningOfShowDay = new Date('2026-03-23T00:30:00.000Z');
      expect(resolveShowTimePhase({ startDate: '2026-03-22' }, eveningOfShowDay)).toBe('during');
    } finally {
      if (originalTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = originalTimezone;
    }
  });

  it('uses the configured show timezone when it differs from the browser timezone', () => {
    const originalTimezone = process.env.TZ;
    process.env.TZ = 'America/Chicago';
    try {
      const afterMidnightInNewYork = new Date('2026-03-23T04:30:00.000Z');
      expect(
        resolveShowTimePhase(
          { startDate: '2026-03-20', endDate: '2026-03-22' },
          afterMidnightInNewYork,
          'America/New_York'
        )
      ).toBe('after');
    } finally {
      if (originalTimezone === undefined) delete process.env.TZ;
      else process.env.TZ = originalTimezone;
    }
  });

  it('accepts a timestamptz as well as a date', () => {
    expect(
      resolveShowTimePhase(
        { startDate: '2026-03-22T00:00:00+00:00', endDate: '2026-03-24T00:00:00+00:00' },
        MARCH_22
      )
    ).toBe('during');
  });
});
