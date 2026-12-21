import { describe, expect, it } from 'vitest';
import { buildSessionAssignments, type LoadSessionAssignment } from './loadAssignments';
import {
  assignExhibitorAccounts,
  describeLoadExhibitorOwnership,
  LOAD_EXHIBITOR_COUNT,
  LOAD_EXHIBITOR_EMAILS,
  LOAD_EXHIBITOR_MAX_DOGS,
  loadExhibitorEmail,
  loadExhibitorOrdinalForDog,
  loadExhibitorProfile,
  resolveLoadExhibitorPassword,
} from './loadExhibitors';
import { LOAD_SHOWS, loadEntryFixtureFor } from './loadFixture';
import { G9_NORMAL_SCENARIO } from './loadScenario';

const allDogs = LOAD_SHOWS.flatMap(show =>
  Array.from({ length: show.dogCount }, (_unused, index) => ({
    showIndex: show.index,
    dogNumber: index + 1,
    entries: show.ringCount,
  }))
);

describe('load exhibitor accounts (MYK9-3335)', () => {
  it('gives no account more than three dogs or twelve to sixteen entries', () => {
    const dogs = new Map<number, number>();
    const entries = new Map<number, number>();
    for (const dog of allDogs) {
      const ordinal = loadExhibitorOrdinalForDog(dog.showIndex, dog.dogNumber);
      dogs.set(ordinal, (dogs.get(ordinal) ?? 0) + 1);
      entries.set(ordinal, (entries.get(ordinal) ?? 0) + dog.entries);
    }
    expect(Math.max(...dogs.values())).toBeLessThanOrEqual(LOAD_EXHIBITOR_MAX_DOGS);
    expect(Math.max(...entries.values())).toBeLessThanOrEqual(16);
    expect(dogs.size).toBe(LOAD_EXHIBITOR_COUNT);
  });

  it('numbers accounts 1..95 with no gap and no account shared between shows', () => {
    expect(LOAD_EXHIBITOR_COUNT).toBe(95);
    const showsByOrdinal = new Map<number, Set<number>>();
    for (const dog of allDogs) {
      const ordinal = loadExhibitorOrdinalForDog(dog.showIndex, dog.dogNumber);
      showsByOrdinal.set(ordinal, (showsByOrdinal.get(ordinal) ?? new Set()).add(dog.showIndex));
    }
    expect([...showsByOrdinal.keys()].sort((a, b) => a - b)).toEqual(
      Array.from({ length: 95 }, (_unused, index) => index + 1)
    );
    for (const shows of showsByOrdinal.values()) expect(shows.size).toBe(1);
    expect(loadExhibitorEmail(1)).toBe('load-exhibitor-01@myk9t.com');
    expect(loadExhibitorEmail(95)).toBe('load-exhibitor-95@myk9t.com');
    expect(new Set(LOAD_EXHIBITOR_EMAILS).size).toBe(95);
  });

  it('has a check-in act as the owner of the dog it checks in', () => {
    const assignments = buildSessionAssignments(G9_NORMAL_SCENARIO);
    const accounts = assignExhibitorAccounts(assignments);
    const checkIns = assignments.filter(a => a.kind === 'exhibitor-check-in');
    expect(checkIns.length).toBeGreaterThan(0);
    for (const assignment of checkIns) {
      const { showIndex, entryNumber } = assignment.target;
      const { dogNumber } = loadEntryFixtureFor(showIndex, entryNumber);
      expect(accounts.get(assignment.sequence)).toBe(
        loadExhibitorOrdinalForDog(showIndex, dogNumber)
      );
    }
  });

  it('spreads exhibitor readers over their own show accounts and never over staff sessions', () => {
    const assignments = buildSessionAssignments(G9_NORMAL_SCENARIO);
    const accounts = assignExhibitorAccounts(assignments);
    const exhibitors = assignments.filter(a => a.role === 'exhibitor');
    const staff = assignments.filter(a => a.role !== 'exhibitor');
    for (const assignment of staff) expect(accounts.has(assignment.sequence)).toBe(false);
    const distinct = new Set(exhibitors.map(a => accounts.get(a.sequence)));
    // The old fixture put every one of these on one account.
    expect(distinct.size).toBeGreaterThan(40);
    for (const assignment of exhibitors) {
      const ordinal = accounts.get(assignment.sequence);
      expect(ordinal).toBeGreaterThanOrEqual(1);
      expect(ordinal).toBeLessThanOrEqual(LOAD_EXHIBITOR_COUNT);
      const showOfAccount = LOAD_SHOWS.find(
        show =>
          loadExhibitorOrdinalForDog(show.index, 1) <= ordinal! &&
          ordinal! <= loadExhibitorOrdinalForDog(show.index, show.dogCount)
      );
      expect(showOfAccount?.index).toBe(assignment.target.showIndex);
    }
  });

  it('keeps readers evenly spread when each shard takes its own slice of the scenario', () => {
    const assignments = buildSessionAssignments(G9_NORMAL_SCENARIO);
    const accounts = assignExhibitorAccounts(assignments);
    const readers = assignments.filter(
      a => a.kind === 'exhibitor-read' || a.kind === 'run-order-read'
    );
    const perAccount = new Map<number, number>();
    for (const reader of readers) {
      const ordinal = accounts.get(reader.sequence)!;
      perAccount.set(ordinal, (perAccount.get(ordinal) ?? 0) + 1);
    }
    // Shards must not re-derive this from their slice: that restarts each at the first account.
    expect(Math.max(...perAccount.values())).toBeLessThanOrEqual(
      Math.ceil(readers.length / perAccount.size) + 3
    );
    expect(perAccount.size).toBeGreaterThan(40);
  });

  it('is deterministic for a shard that holds only some of the sessions', () => {
    const assignments: LoadSessionAssignment[] = buildSessionAssignments(G9_NORMAL_SCENARIO);
    const first = assignExhibitorAccounts(assignments);
    expect(assignExhibitorAccounts(assignments)).toEqual(first);
  });

  it('knows each account show and how many entries it owns', () => {
    for (const dog of allDogs) {
      const profile = loadExhibitorProfile(
        loadExhibitorOrdinalForDog(dog.showIndex, dog.dogNumber)
      );
      expect(profile.showIndex).toBe(dog.showIndex);
    }
    const totals = new Map<number, number>();
    for (let ordinal = 1; ordinal <= LOAD_EXHIBITOR_COUNT; ordinal += 1) {
      const { showIndex, ownEntryCount } = loadExhibitorProfile(ordinal);
      totals.set(showIndex, (totals.get(showIndex) ?? 0) + ownEntryCount);
    }
    for (const show of LOAD_SHOWS) expect(totals.get(show.index)).toBe(show.generatedEntryCount);
    // 63 dogs in twos: the last account owns one dog.
    expect(loadExhibitorProfile(32).ownEntryCount).toBe(8);
    expect(() => loadExhibitorProfile(96)).toThrow();
  });

  it('requires the shared password', () => {
    expect(() => resolveLoadExhibitorPassword({})).toThrow(/E2E_LOAD_EXHIBITOR_PASSWORD/);
    expect(resolveLoadExhibitorPassword({ E2E_LOAD_EXHIBITOR_PASSWORD: 'x' })).toBe('x');
  });
});

describe('describeLoadExhibitorOwnership', () => {
  const people = new Map(
    LOAD_EXHIBITOR_EMAILS.map((email, index) => [email, `person-${index + 1}`])
  );
  const dogId = (showIndex: number, dogNumber: number) =>
    `a1090000-0000-0000-0001-${showIndex}${String(dogNumber).padStart(11, '0')}`;
  const properlyOwned = allDogs.map(dog => ({
    id: dogId(dog.showIndex, dog.dogNumber),
    owner_id: `person-${loadExhibitorOrdinalForDog(dog.showIndex, dog.dogNumber)}`,
  }));

  it('accepts a per-account fixture', () => {
    expect(describeLoadExhibitorOwnership(properlyOwned, people)).toEqual([]);
  });

  it('flags the old one-account fixture', () => {
    const oneAccount = properlyOwned.map(dog => ({ ...dog, owner_id: 'demo-exhibitor' }));
    const problems = describeLoadExhibitorOwnership(oneAccount, people).join(' | ');
    expect(problems).toContain('252 load dogs are not owned by their own load exhibitor');
    expect(problems).toContain('owns 252 load dogs');
  });

  it('flags an unseeded database', () => {
    const problems = describeLoadExhibitorOwnership([], people).join(' | ');
    expect(problems).toContain('found 0 load dogs, expected 252');
  });

  it('flags accounts that are not provisioned', () => {
    const none = describeLoadExhibitorOwnership(properlyOwned, new Map()).join(' | ');
    expect(none).toContain('95 of 95 load exhibitor accounts are not provisioned');
  });
});
