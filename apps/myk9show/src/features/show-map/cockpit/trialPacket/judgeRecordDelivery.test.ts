import { describe, expect, it } from 'vitest';

import { normalizeEmailDeliveryRow } from '@/features/email-delivery-history/readModel';

import { didNotArrive, judgeRecordRelatedId, newestJudgeRecordRow } from './judgeRecordDelivery';

function row(overrides: Record<string, unknown> = {}) {
  return normalizeEmailDeliveryRow({
    id: 'log-1',
    show_id: 'show-1',
    source_kind: 'judge_record',
    lifecycle_step_type: null,
    related_id: 'rel-1',
    recipient_name: null,
    recipient_email: 'pat@example.com',
    attempted_at: '2026-12-07T19:05:00.000Z',
    status_updated_at: null,
    delivery_status: 'failed',
    failure_summary: 'The provider suppressed this email.',
    ...overrides,
  });
}

describe('judgeRecordDelivery', () => {
  it('derives the same related id as send-judge-record (uuidFromKey of the idempotency key)', async () => {
    expect(await judgeRecordRelatedId('show-1', 'judge-1', '2026-12-07')).toBe(
      '89d4094a-02e7-4ab7-8fce-0cd740b41651'
    );
  });

  it('picks the newest judge_record row for the related id', () => {
    const older = row({ id: 'a', delivery_status: 'delivered' });
    const newer = row({ id: 'b', attempted_at: '2026-12-07T20:00:00.000Z' });
    const other = row({ id: 'c', related_id: 'rel-2', attempted_at: '2026-12-08T00:00:00.000Z' });
    const receipt = row({ id: 'd', source_kind: 'entry_decision' });
    expect(newestJudgeRecordRow([older, other, receipt, newer], 'rel-1')?.id).toBe('b');
    expect(newestJudgeRecordRow([other], 'rel-1')).toBeNull();
  });

  it('counts failed, bounced and complained (suppressed arrives as failed) as not arrived', () => {
    for (const status of ['failed', 'bounced', 'complained']) {
      expect(didNotArrive(row({ delivery_status: status }), null)).toBe(true);
    }
    for (const status of ['sent', 'delivered']) {
      expect(didNotArrive(row({ delivery_status: status }), null)).toBe(false);
    }
    expect(didNotArrive(null, null)).toBe(false);
  });

  it('ignores a failure older than a send that arrived', () => {
    expect(didNotArrive(row(), '2026-12-07T21:00:00.000Z')).toBe(false);
    expect(didNotArrive(row(), '2026-12-07T19:00:00.000Z')).toBe(true);
  });
});
