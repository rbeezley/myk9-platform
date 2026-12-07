import { describe, expect, it } from 'vitest';
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { differingSectionTimes } from './pairedMaxTime';

const section = (id: string, seconds: number | null) =>
  ({ id, timeLimitSeconds: seconds }) as unknown as ReplicatedClass;

describe('differingSectionTimes (MYK9-2859)', () => {
  it('says nothing when both sections carry the same time', () => {
    expect(differingSectionTimes(section('a', 180), section('b', 180), false)).toBeNull();
  });

  it('names each section when the times differ', () => {
    expect(differingSectionTimes(section('a', 180), section('b', 240), false)).toBe(
      'A 3:00 · B 4:00'
    );
  });

  it('flags a section with no saved time instead of showing the other as both', () => {
    expect(differingSectionTimes(section('a', 180), section('b', null), false)).toBe(
      'A 3:00 · B Not set'
    );
  });

  it('says nothing for a single class', () => {
    expect(differingSectionTimes(section('a', 180), null, false)).toBeNull();
  });
});
