import { describe, expect, it } from 'vitest';
import {
  buildJudgesFromClasses,
  getDisplayableJudges,
  resolveOverviewJudges,
  resolveOverviewJudgesWithRoster,
} from '@/components/shows/overview/overviewJudges';
import type { ShowJudgeAssignment } from '@/types/judge-types';

const assignedJudge = (judgeName: string): ShowJudgeAssignment => ({
  judgeId: judgeName || 'judge-1',
  judgeName,
  assignedDate: '2026-05-10',
});

describe('overview judge resolution', () => {
  it('filters blank and placeholder judge names from the overview card input', () => {
    expect(
      getDisplayableJudges([
        assignedJudge(''),
        assignedJudge('?'),
        assignedJudge('TBD'),
        assignedJudge('Unknown Judge'),
        assignedJudge('Cynthia Beagles'),
      ]).map(judge => judge.judgeName)
    ).toEqual(['Cynthia Beagles']);
  });

  it('falls back to class-level judge names when show assignments are unresolved', () => {
    const result = resolveOverviewJudges(
      [assignedJudge('')],
      [
        { id: 'class-1', judgeName: 'Cynthia Beagles' },
        { id: 'class-2', judgeName: 'Cynthia Beagles' },
      ]
    );

    expect(result).toEqual([
      {
        judgeId: 'Cynthia Beagles',
        judgeName: 'Cynthia Beagles',
        assignedDate: '',
        assignedClasses: ['class-1', 'class-2'],
      },
    ]);
  });

  it('returns an empty list when neither assignments nor classes have displayable names', () => {
    expect(
      resolveOverviewJudges(
        [assignedJudge('?')],
        [
          { id: 'class-1', judgeName: '' },
          { id: 'class-2', judgeName: 'TBD' },
        ]
      )
    ).toEqual([]);
  });

  it('uses roster names when show-level assignments only have judge IDs', () => {
    const result = resolveOverviewJudgesWithRoster(
      [{ judgeId: 'person-1', judgeName: '', assignedDate: '2026-05-13' }],
      [{ id: 'person-1', name: 'Liz Beezley' }],
      []
    );

    expect(result).toEqual([
      {
        judgeId: 'person-1',
        judgeName: 'Liz Beezley',
        assignedDate: '2026-05-13',
      },
    ]);
  });

  it('uses roster-only show judges when cached assignments are stale or empty', () => {
    const result = resolveOverviewJudgesWithRoster(
      [],
      [
        { id: 'person-1', name: 'Liz Beezley' },
        { id: 'person-2', name: 'Test Judge' },
      ],
      []
    );

    expect(result.map(judge => judge.judgeName)).toEqual(['Liz Beezley', 'Test Judge']);
  });

  it('deduplicates class-derived judges and skips unresolved class values', () => {
    expect(
      buildJudgesFromClasses([
        { id: 'class-1', judgeName: 'Cynthia Beagles' },
        { id: 'class-2', judgeName: '?' },
        { id: 'class-3', judgeName: 'Marcus Whitfield' },
      ]).map(judge => judge.judgeName)
    ).toEqual(['Cynthia Beagles', 'Marcus Whitfield']);
  });

  it('carries class assignments onto a roster-only judge (MYK9-2825)', () => {
    const result = resolveOverviewJudgesWithRoster(
      [],
      [{ id: 'person-1', name: 'Richard Beezley' }],
      [
        { id: 'class-1', judgeName: 'Richard Beezley' },
        { id: 'class-2', judgeName: 'Richard Beezley' },
        { id: 'class-3', judgeName: null },
      ]
    );

    expect(result).toEqual([
      {
        judgeId: 'person-1',
        judgeName: 'Richard Beezley',
        assignedDate: '',
        assignedClasses: ['class-1', 'class-2'],
      },
    ]);
  });

  it('keeps two same-named judges apart by judge id (MYK9-2825)', () => {
    const result = resolveOverviewJudgesWithRoster(
      [],
      [
        { id: 'person-1', name: 'Pat Lee' },
        { id: 'person-2', name: 'Pat Lee' },
      ],
      [
        { id: 'class-1', judgeName: 'Pat Lee', judgeId: 'person-1' },
        { id: 'class-2', judgeName: 'Pat Lee', judgeId: 'person-2' },
      ]
    );

    expect(result.map(j => [j.judgeId, j.assignedClasses])).toEqual([
      ['person-1', ['class-1']],
      ['person-2', ['class-2']],
    ]);
  });
});
