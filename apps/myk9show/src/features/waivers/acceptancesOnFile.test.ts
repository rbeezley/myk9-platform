import { describe, it, expect } from 'vitest';
import {
  acceptanceLine,
  acceptedByLine,
  laterVersionLine,
  waiversOnFile,
  type AcceptanceRow,
} from './acceptancesOnFile';

function row(overrides: Partial<AcceptanceRow> = {}): AcceptanceRow {
  return {
    acceptanceId: 'a1',
    dogId: 'd1',
    waiverId: 'w1',
    waiverVersionId: 'v3',
    title: 'Release of liability',
    version: 3,
    currentVersion: 3,
    method: 'online',
    signerPersonId: 'p1',
    signerName: 'Jane Smith',
    signedName: 'Jane Smith',
    recordedByName: 'Jane Smith',
    acceptedAt: '2026-12-13T01:41:00Z',
    ...overrides,
  };
}

const dogs = [
  { dogId: 'd1', dogName: 'Biscuit' },
  { dogId: 'd2', dogName: 'Juniper' },
  { dogId: 'd3', dogName: 'Rex' },
];
const required = [
  { waiverId: 'w1', versionId: 'v4', version: 4, title: 'Release of liability', body: '' },
  { waiverId: 'w2', versionId: 'g1', version: 1, title: 'Grounds rules', body: '' },
];

describe('waiversOnFile', () => {
  it('groups one checkout over several dogs, and names the dogs with nothing on file', () => {
    const waivers = waiversOnFile(dogs, required, [
      row(),
      row({ acceptanceId: 'a2', dogId: 'd2' }),
      // Another show's dog is not this entry's.
      row({ acceptanceId: 'a9', dogId: 'other' }),
    ]);
    expect(waivers.map(waiver => waiver.title)).toEqual(['Grounds rules', 'Release of liability']);
    const release = waivers[1]!;
    expect(release.groups).toHaveLength(1);
    expect(release.groups[0]!.dogNames).toEqual(['Biscuit', 'Juniper']);
    expect(release.missingDogNames).toEqual(['Rex']);
    expect(waivers[0]!.missingDogNames).toEqual(['Biscuit', 'Juniper', 'Rex']);
  });

  it('keeps a paper copy and an online acceptance apart, and lists a waiver no longer required', () => {
    const waivers = waiversOnFile(
      dogs.slice(0, 1),
      [],
      [row(), row({ acceptanceId: 'a2', method: 'paper', recordedByName: 'Laura M' })]
    );
    expect(waivers).toHaveLength(1);
    expect(waivers[0]!.required).toBe(false);
    expect(waivers[0]!.groups).toHaveLength(2);
    expect(waivers[0]!.missingDogNames).toEqual([]);
  });

  it('keeps two checkouts with the same typed name as two acceptances, each with its own time', () => {
    const waivers = waiversOnFile(
      dogs.slice(0, 2),
      [],
      [row(), row({ acceptanceId: 'a2', dogId: 'd2', acceptedAt: '2026-12-14T16:05:00Z' })]
    );
    const groups = waivers[0]!.groups;
    expect(groups.map(group => [group.first.acceptedAt, group.dogNames])).toEqual([
      ['2026-12-13T01:41:00Z', ['Biscuit']],
      ['2026-12-14T16:05:00Z', ['Juniper']],
    ]);
  });
});

describe('lines', () => {
  const group = { first: row(), dogNames: ['Biscuit', 'Juniper'] };

  it('says the version, method, typed name and dogs', () => {
    expect(acceptanceLine(group)).toMatch(
      /^Version 3, online, signed "Jane Smith", Dec 1[23], 2026, \d+:41 [AP]M\. Covers Biscuit and Juniper\.$/
    );
    expect(
      acceptanceLine({
        first: row({ method: 'paper', recordedByName: 'Laura M', signedName: null }),
        dogNames: ['Biscuit'],
      })
    ).toMatch(
      /^Version 3, paper copy recorded by Laura M, .*\. Signer: Jane Smith\. Covers Biscuit\.$/
    );
    expect(acceptedByLine(group)).toMatch(
      /^Accepted by Jane Smith online, .*, for Biscuit and Juniper\.$/
    );
  });

  it('says when the club has moved on since', () => {
    expect(laterVersionLine(group)).toBeNull();
    expect(laterVersionLine({ ...group, first: row({ currentVersion: 4 }) })).toBe(
      'The club has changed this waiver since. The current text is version 4. This is the text that was accepted.'
    );
  });
});
