import { describe, expect, it } from 'vitest';
import { sortClassesForCatalog } from '../catalogClassOrder';

function cls(
  id: string,
  element: string,
  level: string,
  section: string | null = null,
  trialId = 't1'
) {
  return { id, trialId, element, level, section };
}

const trials = [
  { id: 't1', date: '2026-11-07', trialNumber: '1' },
  { id: 't2', date: '2026-11-08', trialNumber: '2' },
];

describe('sortClassesForCatalog (AKC Ch.3 §37)', () => {
  it('lists every Container class, then Interior, Exterior, Buried, Handler Discrimination, then Detective', () => {
    // Given in run order, which interleaves elements.
    const runOrder = [
      cls('det', 'Detective', 'Detective'),
      cls('buried-n', 'Buried', 'Novice', 'A'),
      cls('cont-m', 'Container', 'Master'),
      cls('hd-adv', 'Handler Discrimination', 'Advanced'),
      cls('ext-n', 'Exterior', 'Novice', 'A'),
      cls('int-n', 'Interior', 'Novice', 'A'),
      cls('cont-n', 'Container', 'Novice', 'A'),
    ];
    expect(sortClassesForCatalog(runOrder, trials, 'AKC').map(c => c.id)).toEqual([
      'cont-n',
      'cont-m',
      'int-n',
      'ext-n',
      'buried-n',
      'hd-adv',
      'det',
    ]);
  });

  it('orders levels Novice A, Novice B, Advanced, Excellent, Master within an element', () => {
    const shuffled = [
      cls('master', 'Container', 'Master'),
      cls('exc', 'Container', 'Excellent'),
      cls('novb', 'Container', 'Novice', 'B'),
      cls('adv', 'Container', 'Advanced'),
      cls('nova', 'Container', 'Novice', 'A'),
    ];
    expect(sortClassesForCatalog(shuffled, trials, 'AKC').map(c => c.id)).toEqual([
      'nova',
      'novb',
      'adv',
      'exc',
      'master',
    ]);
  });

  it('keeps trials in date then trial-number order, each in §37 order', () => {
    const classes = [
      cls('t2-cont', 'Container', 'Novice', 'A', 't2'),
      cls('t1-buried', 'Buried', 'Novice', 'A', 't1'),
      cls('t1-cont', 'Container', 'Novice', 'A', 't1'),
    ];
    expect(sortClassesForCatalog(classes, trials, 'AKC').map(c => c.id)).toEqual([
      't1-cont',
      't1-buried',
      't2-cont',
    ]);
  });

  it('sorts unknown elements last and keeps ties in their input order', () => {
    const classes = [
      cls('weird-b', 'Mystery', 'Novice'),
      cls('weird-a', 'Mystery', 'Novice'),
      cls('cont', 'Container', 'Novice', 'A'),
    ];
    expect(sortClassesForCatalog(classes, trials, 'AKC').map(c => c.id)).toEqual([
      'cont',
      'weird-b',
      'weird-a',
    ]);
  });
});

describe('sortClassesForCatalog outside AKC (MYK9-3515)', () => {
  it('uses the UKC element and level lists', () => {
    const classes = [
      cls('hd', 'Handler Discrimination', 'Novice'),
      cls('veh', 'Vehicle', 'Novice'),
      cls('cont-master', 'Container', 'Master'),
      cls('cont-elite', 'Container', 'Elite'),
      cls('cont-superior', 'Container', 'Superior'),
    ];
    expect(sortClassesForCatalog(classes, trials, 'UKC').map(c => c.id)).toEqual([
      'cont-superior',
      'cont-master',
      'cont-elite',
      'veh',
      'hd',
    ]);
  });

  it('uses the ASCA lists, its plural element names and Level C', () => {
    const classes = [
      cls('veh', 'Vehicle', 'Novice'),
      cls('cont-adv', 'Containers', 'Advanced'),
      cls('cont-open', 'Container', 'Open'),
      cls('cont-nov-c', 'Container', 'Novice', 'C'),
      cls('cont-nov', 'Container', 'Novice'),
    ];
    expect(sortClassesForCatalog(classes, trials, 'ASCA').map(c => c.id)).toEqual([
      'cont-nov',
      'cont-nov-c',
      'cont-open',
      'cont-adv',
      'veh',
    ]);
  });

  it('keeps same-day trials in the order given when their numbers are names', () => {
    const named = [
      { id: 'am', date: '2026-11-07', trialNumber: 'Saturday Morning' },
      { id: 'pm', date: '2026-11-07', trialNumber: 'Saturday Afternoon' },
    ];
    const classes = [
      cls('pm-cont', 'Container', 'Novice', null, 'pm'),
      cls('am-cont', 'Container', 'Novice', null, 'am'),
    ];
    expect(sortClassesForCatalog(classes, named, 'UKC').map(c => c.id)).toEqual([
      'am-cont',
      'pm-cont',
    ]);
  });
});
