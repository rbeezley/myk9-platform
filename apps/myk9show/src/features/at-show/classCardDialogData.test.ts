import { describe, expect, it } from 'vitest';
import type { ClassEntry } from '@myk9/ringside';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { classDetailsData, classMaxTimeData } from './classCardDialogData';

const entry = {
  id: 'class-1',
  element: 'Interior',
  level: 'Excellent',
  section: '',
  class_name: 'Interior Excellent',
  class_order: 1,
  judge_name: 'Jane Judge',
  entry_count: 8,
  completed_count: 3,
  class_status: 'in_progress',
  is_favorite: false,
  dogs: [],
} as ClassEntry;

const live = {
  id: 'class-1',
  timeLimitSeconds: 180,
  timeLimitArea2Seconds: 240,
  timeLimitArea3Seconds: null,
  areaCount: 2,
} as unknown as ReplicatedClass;

describe('classMaxTimeData', () => {
  it('carries the paired section on a combined A/B card so a save writes both (MYK9-2859)', () => {
    const combined = { ...entry, section: 'A & B', pairedClassId: 'class-2' } as ClassEntry;
    expect(classMaxTimeData(combined, live)).toMatchObject({ pairedClassId: 'class-2' });
    expect(classMaxTimeData(entry, live)).not.toHaveProperty('pairedClassId');
  });

  it('takes the saved times and area count from the live class, which the card lacks', () => {
    expect(classMaxTimeData(entry, live)).toMatchObject({
      id: 'class-1',
      time_limit_seconds: 180,
      time_limit_area2_seconds: 240,
      area_count: 2,
    });
    expect(classMaxTimeData(entry, live)).not.toHaveProperty('time_limit_area3_seconds');
  });

  it('is blank, not invented, before the live class has loaded', () => {
    const data = classMaxTimeData(entry, null);
    expect(data).not.toHaveProperty('time_limit_seconds');
    expect(data).not.toHaveProperty('area_count');
  });
});

describe('classDetailsData', () => {
  // MYK9-3796: the card can read Completed ahead of the stored row.
  it('drops the stored phase label when the card reads Completed', () => {
    const inBreak = { ...live, classStatus: 'in_progress', ringPhase: 'break' } as ReplicatedClass;
    const done = { ...entry, class_status: 'completed' } as ClassEntry;
    expect(classDetailsData(done, inBreak, 'America/New_York', true)).not.toHaveProperty(
      'statusLabel'
    );
  });

  it('shows the entry counts when the card trusts them', () => {
    expect(classDetailsData(entry, live, 'America/New_York', true)).toMatchObject({
      totalEntries: 8,
      completedEntries: 3,
    });
  });

  it('leaves the aggregate out when the counts are unread or partial', () => {
    const data = classDetailsData(entry, live, 'America/New_York', false);
    expect(data).not.toHaveProperty('totalEntries');
    expect(data).not.toHaveProperty('completedEntries');
    expect(data.judgeName).toBe('Jane Judge');
  });

  it('labels a combined A/B card with the merged status, not section A alone', () => {
    const sectionA = {
      id: 'class-1',
      classStatus: 'in_progress',
      ringPhase: null,
    } as unknown as ReplicatedClass;
    const sectionB = {
      id: 'class-2',
      classStatus: 'in_progress',
      ringPhase: 'offline_scoring',
    } as unknown as ReplicatedClass;
    const combined = { ...entry, section: 'A & B', pairedClassId: 'class-2' } as ClassEntry;
    expect(classDetailsData(combined, sectionA, 'America/New_York', true, sectionB)).toMatchObject({
      statusLabel: 'Offline Scoring',
    });
  });
});

describe('classDetailsData rulebook-fixed time (MYK9-2864)', () => {
  const fixedLive = {
    ...live,
    element: 'Interior',
    level: 'Excellent',
    timeLimitRule: { fixed: 150, forElement: 'Interior', forLevel: 'Excellent' },
  } as unknown as ReplicatedClass;

  it('shows the rulebook time over older, longer saved times, on the card too', () => {
    const stale = {
      ...entry,
      time_limit_seconds: 400,
      time_limit_area2_seconds: 300,
    } as ClassEntry;
    expect(classDetailsData(stale, fixedLive, 'UTC', true)).toMatchObject({
      timeLimitSeconds: 150,
      timeLimitArea2Seconds: 150,
    });
  });

  it('shows only the real areas, and keeps a shorter saved time', () => {
    const shortened = { ...entry, time_limit_seconds: 90 } as ClassEntry;
    const data = classDetailsData(shortened, fixedLive, 'UTC', true);
    expect(data).toMatchObject({ timeLimitSeconds: 90, timeLimitArea2Seconds: 150 });
    expect(data).not.toHaveProperty('timeLimitArea3Seconds');
  });

  it('shows the same time on a combined A/B card', () => {
    const combined = { ...entry, section: 'A & B', pairedClassId: 'class-2' } as ClassEntry;
    expect(classDetailsData(combined, fixedLive, 'UTC', true, fixedLive)).toMatchObject({
      timeLimitSeconds: 150,
      timeLimitArea2Seconds: 150,
    });
  });

  it('keeps a judge-set class on its saved times', () => {
    const judgeSet = {
      ...live,
      element: 'Interior',
      level: 'Excellent',
      timeLimitRule: { min: 60, max: 300, forElement: 'Interior', forLevel: 'Excellent' },
    } as unknown as ReplicatedClass;
    expect(classDetailsData(entry, judgeSet, 'UTC', true)).toMatchObject({
      timeLimitSeconds: 180,
      timeLimitArea2Seconds: 240,
    });
  });
});
