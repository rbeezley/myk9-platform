import { describe, expect, it } from 'vitest';

import { newestSubmissionAt, oldestNewestSentAt, trialResultsInAt } from '../submissionTimes';

const UNDONE = '2026-11-14T21:30:00Z';

describe('an undone record is not "results are in" (MYK9-2432)', () => {
  it('the Show Desk stamp skips an undone record and falls back to one still standing', () => {
    const rows = [
      {
        status: 'submitted',
        trial_id: 't1',
        submitted_at: '2026-11-14T21:00:00Z',
        withdrawn_at: UNDONE,
      },
      { status: 'sent', trial_id: null, submitted_at: '2026-11-14T19:00:00Z', withdrawn_at: null },
    ];
    expect(trialResultsInAt(rows, 't1')).toBe('2026-11-14T19:00:00Z');
    expect(trialResultsInAt([rows[0]!], 't1')).toBeUndefined();
  });

  it('the Show Desk stamp still reads a sent or marked record for its trial', () => {
    const rows = [
      { status: 'submitted', trial_id: 't1', submitted_at: '2026-11-14T21:00:00Z' },
      { status: 'failed', trial_id: 't2', submitted_at: '2026-11-14T21:00:00Z' },
    ];
    expect(trialResultsInAt(rows, 't1')).toBe('2026-11-14T21:00:00Z');
    expect(trialResultsInAt(rows, 't2')).toBeUndefined();
  });

  it('the newest filing time ignores an undone record', () => {
    const rows = [
      { status: 'submitted', organization: 'AKC', submitted_at: '2026-11-14T19:00:00Z' },
      {
        status: 'submitted',
        organization: 'AKC',
        submitted_at: '2026-11-14T21:00:00Z',
        withdrawn_at: UNDONE,
      },
    ];
    expect(newestSubmissionAt(rows, 'AKC', 'submitted')).toBe(Date.parse('2026-11-14T19:00:00Z'));
  });

  it('the score-history bound ignores an undone send', () => {
    expect(
      oldestNewestSentAt([
        {
          status: 'sent',
          organization: 'AKC',
          submitted_at: '2026-11-14T19:00:00Z',
          withdrawn_at: UNDONE,
        },
      ])
    ).toBeNull();
  });
});
