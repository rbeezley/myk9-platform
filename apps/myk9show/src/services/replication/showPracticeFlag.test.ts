import { describe, expect, it } from 'vitest';
import { mapDatabaseToShow, mapReplicatedShowToDbRow } from '@/services/mappers/showMappers';
import { mergeShowData } from '@/store/showStore';
import type { ReplicatedShow } from './replicatedShowTypes';
import { needsPracticeFlag, rowToShow } from './showRowMapping';

type Row = Parameters<typeof rowToShow>[0];

const row = (club?: { is_demo: boolean } | null) =>
  ({ id: 's1', name: 'Show', club_id: 'c1', club }) as unknown as Row;

describe('the practice flag travels with the show (MYK9-3675)', () => {
  it('is read from the club the show downloads with', () => {
    expect(rowToShow(row({ is_demo: true })).isPractice).toBe(true);
    expect(rowToShow(row({ is_demo: false })).isPractice).toBe(false);
    expect(rowToShow(row(null)).isPractice).toBe(false);
    expect(rowToShow(row()).isPractice).toBeUndefined();
  });

  it('labels the store show and the detail row without the club replica', () => {
    const saved = rowToShow(row({ is_demo: true }));
    expect(mergeShowData(saved, undefined).isPractice).toBe(true);
    const detail = mapReplicatedShowToDbRow(saved, { club: null });
    expect(mapDatabaseToShow(detail as never).isPractice).toBe(true);
  });

  it('asks for a full download for rows saved before the flag, not for an unsent edit', () => {
    const show = (over: Partial<ReplicatedShow>) => ({ id: 's1', ...over }) as ReplicatedShow;
    expect(needsPracticeFlag({ ok: true, rows: [show({ _syncStatus: 'synced' })] })).toBe(true);
    expect(needsPracticeFlag({ ok: true, rows: [show({ isPractice: false })] })).toBe(false);
    expect(needsPracticeFlag({ ok: true, rows: [show({ _syncStatus: 'pending' })] })).toBe(false);
    expect(needsPracticeFlag({ ok: false, rows: [] })).toBe(false);
  });
});
