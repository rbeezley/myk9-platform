import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isRibbonHeld, isTimedTrialType, rankClass, type PlacementInput } from './placementRule';

// MYK9-3130: the same cases run through the server's recalculate_class_placements in
// supabase/tests/myk9_3130_placement_rule_parity_test.sql, which embeds the fixture file verbatim.
interface FixtureEntry {
  key: string;
  status: string;
  faults: number;
  points?: number | null;
  time: number | null;
  tiebreak?: number;
  deleted?: boolean;
  checkIn?: string;
  entryStatus?: string;
}
interface FixtureCase {
  name: string;
  timed: boolean;
  nationals: boolean;
  entries: FixtureEntry[];
  expected: Record<string, [number | null, string | null]>;
}

const REPO = resolve(__dirname, '../../../../../');
const fixturePath = resolve(REPO, 'supabase/tests/fixtures/placement-rule/cases.json');
const fixtureText = readFileSync(fixturePath, 'utf8');
const fixture = JSON.parse(fixtureText) as { cases: FixtureCase[] };

function toInput(entry: FixtureEntry): PlacementInput {
  return {
    id: entry.key,
    status: entry.status,
    scored: true,
    deleted: entry.deleted === true,
    held: isRibbonHeld(entry.checkIn, entry.entryStatus),
    faults: entry.faults,
    points: entry.points ?? null,
    time: entry.time,
    tiebreak: entry.tiebreak ?? null,
  };
}

describe('placement rule shared with the server (MYK9-3130)', () => {
  it('reads cases whose keys are in ascending order', () => {
    expect(fixture.cases.length).toBeGreaterThan(0);
    for (const fixtureCase of fixture.cases) {
      const keys = fixtureCase.entries.map(entry => entry.key);
      expect(keys).toEqual([...keys].sort());
      expect(Object.keys(fixtureCase.expected).sort()).toEqual(keys);
    }
  });

  it.each(fixture.cases.map(c => [c.name, c] as const))('%s', (_name, fixtureCase) => {
    const placed = rankClass(fixtureCase.entries.map(toInput), {
      isNationals: fixtureCase.nationals,
      timed: fixtureCase.timed,
    });
    const actual = Object.fromEntries(
      [...placed].map(([id, value]) => [id, [value.placement, value.tie]])
    );
    expect(actual).toEqual(fixtureCase.expected);
  });

  it('is the same file the SQL test embeds', () => {
    const sql = readFileSync(
      resolve(REPO, 'supabase/tests/myk9_3130_placement_rule_parity_test.sql'),
      'utf8'
    );
    const canonical = JSON.stringify(JSON.parse(fixtureText));
    expect(sql).toContain(canonical);
  });

  it('does not rank an unscored dog', () => {
    const placed = rankClass(
      [{ ...toInput({ key: 'a', status: 'qualified', faults: 0, time: 10 }), scored: false }],
      { isNationals: false, timed: true }
    );
    expect(placed.get('a')).toEqual({ placement: null, tie: null });
  });
});

describe('isTimedTrialType', () => {
  it.each(['Scent Work', 'scent_work', 'Nosework', 'ASCA Scent Detection', 'AKC Scent Work'])(
    '%s is timed',
    trialType => expect(isTimedTrialType(trialType)).toBe(true)
  );
  it.each(['Obedience', 'Rally', 'Agility', null, undefined, ''])('%s is not', trialType =>
    expect(isTimedTrialType(trialType)).toBe(false)
  );
});
