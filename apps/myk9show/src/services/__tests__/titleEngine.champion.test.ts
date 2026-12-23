/**
 * MYK9-3388: UKC champion and grand champion titles need their legs in each element
 * (Nosework rulebook Ch. 5 §5 and §6), not a total across elements.
 */
import { countLegsByElement, isLaterTrial } from '../titleLegRules';
import { describe, it, expect } from 'vitest';
import { computeTitleProgress, type QualifyingLeg } from '../titleEngine';
import type { SportTitleRow } from '@/types/sport-template-types';

const ELEMENTS = ['Container', 'Interior', 'Exterior', 'Vehicle'];

const champion = (
  abbreviation: string,
  full_name: string,
  title_type: SportTitleRow['title_type'],
  required_legs: number
): SportTitleRow => ({
  id: abbreviation,
  sport_template_id: 'ukc',
  abbreviation,
  full_name,
  title_type,
  required_legs,
  required_elements: ELEMENTS,
  prerequisite_title_id: null,
  supersedes_title_ids: [],
  sort_order: 300,
  created_at: '2025-01-01',
  updated_at: '2025-01-01',
});

const NNCH = champion('NNCH', 'Novice Champion', 'champion', 12);
const NGC = champion('NGC', 'Novice Grand Champion', 'grand_champion', 20);

function legs(element: string, count: number, month = 1): QualifyingLeg[] {
  return Array.from({ length: count }, (_, i) => {
    const day = `2026-${String(month).padStart(2, '0')}-${String(i + 1).padStart(2, '0')}`;
    return {
      id: `${element}-${day}`,
      source: 'platform' as const,
      element,
      level: 'Novice',
      trial_date: day,
      show_name: 'Show',
      section: 'B',
      trial_id: `${element}-${day}`,
    };
  });
}

const progressFor = (title: SportTitleRow, all: QualifyingLeg[]) =>
  computeTitleProgress(all, [title], ['Novice'], { distinctTrials: true })[0]!;

describe('UKC champion titles count each element separately', () => {
  it('does not earn a champion title from one element alone', () => {
    const progress = progressFor(NNCH, legs('Container', 12));
    expect(progress).toMatchObject({ isEarned: false, earnedLegs: 3, percentage: 25 });
    expect(progress.elementProgress).toEqual(
      ELEMENTS.map(element => ({ element, earned: element === 'Container' ? 3 : 0, required: 3 }))
    );
  });

  it.each([
    [NNCH, 3],
    [NGC, 5],
  ])('earns $abbreviation with its share in every element', (title, perElement) => {
    const all = ELEMENTS.flatMap((element, i) => legs(element, perElement, i + 1));
    expect(progressFor(title, all)).toMatchObject({
      isEarned: true,
      earnedLegs: perElement * 4,
      earnedDate: `2026-04-0${perElement}`,
    });
  });

  it('is one short when a single element is one short', () => {
    const all = ELEMENTS.flatMap((element, i) => legs(element, i === 3 ? 2 : 4, i + 1));
    expect(progressFor(NNCH, all)).toMatchObject({ isEarned: false, earnedLegs: 11 });
  });

  it('does not count a hand entry that repeats a run scored in myK9', () => {
    const [scored] = legs('Container', 1);
    const repeat: QualifyingLeg = { ...scored!, id: 'hand', source: 'manual' };
    expect(progressFor(NNCH, [scored!, repeat]).earnedLegs).toBe(1);
  });
});

describe('UKC champion legs are B section passes after the earlier title (MYK9-3391)', () => {
  const element = (name: string): SportTitleRow => ({
    ...NNCH,
    id: name,
    abbreviation: name,
    full_name: `Novice ${name}`,
    title_type: 'element',
    required_legs: 2,
    required_elements: [name],
  });
  const titles: SportTitleRow[] = [
    ...ELEMENTS.map(element),
    { ...NNCH, id: 'NN', abbreviation: 'NN', title_type: 'level', required_legs: 0 },
    { ...NNCH, prerequisite_title_id: 'NN' },
  ];
  // Two Saturdays' worth of passes in every element complete NN on 2026-01-02.
  const toNovice = ELEMENTS.flatMap(name => legs(name, 2));
  const champion = (all: QualifyingLeg[]) =>
    computeTitleProgress(all, titles, ['Novice'], { distinctTrials: true }).find(
      t => t.abbreviation === 'NNCH'
    )!;
  const extra = (over: Partial<QualifyingLeg>): QualifyingLeg => ({
    ...legs('Container', 1, 2)[0]!,
    id: 'extra',
    trial_id: 'extra',
    ...over,
  });

  it('does not count the passes that earned the earlier title', () => {
    expect(champion(toNovice).earnedLegs).toBe(0);
  });

  it.each([
    ['B', 1],
    ['A', 0],
    [null, 0],
  ])('a later pass in section %s adds %i', (section, added) => {
    expect(champion([...toNovice, extra({ section })]).earnedLegs).toBe(added);
  });

  it('counts nothing while the earlier title is unearned', () => {
    expect(champion([extra({})]).earnedLegs).toBe(0);
  });

  it('counts a later trial on the completing day, and not the same or an earlier one', () => {
    const numbered = toNovice.map(leg => ({ ...leg, trial_number: '1' }));
    const sameDay = (trial_number: string) =>
      champion([...numbered, extra({ trial_date: '2026-01-02', trial_number })]).earnedLegs;
    expect(sameDay('2')).toBe(1);
    expect(sameDay('1')).toBe(0);
  });
});

describe('same-day trial order, however the legs arrive (MYK9-3391)', () => {
  const leg = (id: string, element: string, trial_number: string): QualifyingLeg => ({
    ...legs(element, 1)[0]!,
    id,
    trial_id: id,
    trial_number,
  });

  // myK9 results are read newest first, so Trial 2 arrives before Trial 1.
  it('orders two trials of one day by their labelled number', () => {
    expect(isLaterTrial(leg('b', 'Container', 'Trial 2'), leg('a', 'Container', 'Trial 1'))).toBe(
      true
    );
    const titles: SportTitleRow[] = [
      {
        ...NNCH,
        id: 'NC',
        abbreviation: 'NC',
        title_type: 'element',
        required_legs: 1,
        required_elements: ['Container'],
      },
      {
        ...NNCH,
        prerequisite_title_id: 'NC',
        required_legs: 1,
        required_elements: ['Container', 'Interior'],
      },
    ];
    const champion = computeTitleProgress(
      [leg('b', 'Container', 'Trial 2'), leg('a', 'Container', 'Trial 1')],
      titles,
      ['Novice'],
      { distinctTrials: true }
    ).find(t => t.abbreviation === 'NNCH')!;
    expect(champion.earnedLegs).toBe(1);
  });

  it('completes a multi-element title on its latest trial, not its last element', () => {
    const { matchingLegs } = countLegsByElement(
      { required_legs: 2, required_elements: ['Container', 'Interior'] },
      element => [leg(element, element, element === 'Container' ? 'Trial 2' : 'Trial 1')]
    );
    expect(matchingLegs.map(l => l.element)).toEqual(['Interior', 'Container']);
  });
});
