import { describe, expect, it } from 'vitest';
import { classifyRawEntryAttention } from '@/features/entry-operations/attentionClassification';
import { buildClassEntryBreakdowns } from '@/features/entry-operations/classEntryBreakdown';
import { markSupersededOffers } from './supersededOffer';

const row = (id: string, entry_status: string, created_at: string, extra = {}) => ({
  id,
  dog_id: 'dog-1',
  class_id: 'class-1',
  entry_status,
  created_at,
  ...extra,
});

const EXPIRED = row('old', 'promotion-expired', '2026-03-01T10:00:00Z');
const supersededIds = (rows: ReturnType<typeof row>[]) =>
  markSupersededOffers(rows)
    .filter(r => r.superseded_offer)
    .map(r => r.id);

describe('markSupersededOffers', () => {
  it.each(['submitted', 'confirmed', 'waitlisted', 'moved'])(
    'marks an expired offer once the dog holds the class again (%s)',
    status => {
      expect(supersededIds([EXPIRED, row('new', status, '2026-03-02T10:00:00Z')])).toEqual(['old']);
    }
  );

  it('stays settled when the later entry has ended too', () => {
    expect(supersededIds([EXPIRED, row('new', 'withdrawn', '2026-03-02T10:00:00Z')])).toEqual([
      'old',
    ]);
  });

  it('keeps only the newest of two expired offers awaiting review', () => {
    expect(
      supersededIds([EXPIRED, row('new', 'promotion-expired', '2026-03-02T10:00:00Z')])
    ).toEqual(['old']);
  });

  it('leaves an offer nothing has replaced alone', () => {
    expect(
      supersededIds([
        row('earlier', 'withdrawn', '2026-02-01T10:00:00Z'),
        EXPIRED,
        row('other-class', 'confirmed', '2026-03-02T10:00:00Z', { class_id: 'class-2' }),
        row('other-dog', 'confirmed', '2026-03-02T10:00:00Z', { dog_id: 'dog-2' }),
        row('removed', 'confirmed', '2026-03-02T10:00:00Z', { deleted_at: '2026-03-03' }),
      ])
    ).toEqual([]);
  });

  it('takes a superseded offer out of the review and class counts', () => {
    const marked = markSupersededOffers([EXPIRED, row('new', 'confirmed', '2026-03-02T10:00:00Z')]);

    expect(classifyRawEntryAttention(marked[0]!)).toEqual([]);
    expect(buildClassEntryBreakdowns(marked).get('class-1')).toEqual({ entered: 1, pending: 0 });
  });
});
