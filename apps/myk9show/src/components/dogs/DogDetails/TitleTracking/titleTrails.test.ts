import { describe, it, expect } from 'vitest';
import type { TitleProgressResult } from '@/services/titleEngine';
import type { SportTitleRow } from '@/types/sport-template-types';
import {
  buildSportTrails,
  currentStep,
  elementTitlesLine,
  otherTitleLine,
  remainingLine,
  stepState,
} from './titleTrails';

const title = (
  titleId: string,
  sortOrder: number,
  more: Partial<TitleProgressResult> = {}
): TitleProgressResult => ({
  titleId,
  abbreviation: titleId,
  fullName: titleId,
  titleType: 'element',
  sportTemplateId: 'sport-1',
  earnedLegs: 0,
  requiredLegs: 3,
  percentage: 0,
  isEarned: false,
  earnedDate: null,
  requiredElementTitles: [],
  earnedElementTitles: [],
  prerequisiteMet: false,
  isSuperseded: false,
  legs: [],
  sortOrder,
  ...more,
});
const definition = (id: string, title_type: string, ...required_elements: string[]) =>
  ({ id, title_type, required_elements }) as unknown as SportTitleRow;

const titles = [
  definition('SCN', 'element', 'Container'),
  definition('SCA', 'element', 'Container'),
  definition('SIN', 'element', 'Interior'),
  definition('SWN', 'level', 'Container', 'Interior'),
];

describe('buildSportTrails', () => {
  const progress = [
    title('SCA', 2, { earnedLegs: 2, prerequisiteMet: true }),
    title('SCN', 1, { isEarned: true, earnedLegs: 3, prerequisiteMet: true }),
    title('SIN', 3, { prerequisiteMet: true }),
    title('SWN', 4, {
      requiredElementTitles: ['SCN', 'SIN'],
      earnedElementTitles: ['SCN'],
      earnedLegs: 1,
      requiredLegs: 2,
    }),
  ];

  it('makes one trail per element with something recorded, lowest title first', () => {
    const { tracks, others } = buildSportTrails(progress, titles);

    expect(tracks.map(t => [t.element, t.steps.map(s => s.titleId)])).toEqual([
      ['Container', ['SCN', 'SCA']],
    ]);
    expect(others.map(t => t.titleId)).toEqual(['SWN']);
  });

  it('works toward the first unearned title whose prerequisite is met', () => {
    const [container] = buildSportTrails(progress, titles).tracks;

    expect(currentStep(container!.steps)?.titleId).toBe('SCA');
  });

  it('works toward a higher title with runs when an open one below has none', () => {
    const steps = [
      title('NC', 1, { prerequisiteMet: true }),
      title('AC', 2, { prerequisiteMet: true, earnedLegs: 1, requiredLegs: 2 }),
    ];

    expect(currentStep(steps)?.titleId).toBe('AC');
  });

  it('says what is left, for runs and for element titles', () => {
    expect(remainingLine(progress[0]!)).toBe('1 more qualifying run to earn SCA');
    expect(elementTitlesLine(progress[3]!)).toBe('1 of 2 element titles. Still needs SIN');
  });
});

describe('title wording', () => {
  it('names a step by where the dog is on the trail', () => {
    const counted = title('SCN', 1, { isEarned: true });
    const next = title('SCA', 2);
    const later = title('SCE', 3);

    expect(stepState(counted, next)).toBe('Counted');
    expect(stepState(next, next)).toBe('Next');
    expect(stepState({ ...next, earnedLegs: 1, prerequisiteMet: true }, later)).toBe('In progress');
    expect(stepState(later, next)).toBe('Later');
  });

  it('says a locked title still needs the one before it', () => {
    expect(otherTitleLine(title('SCNE', 1, { earnedLegs: 4, requiredLegs: 10 }))).toBe(
      '6 more qualifying runs to earn SCNE, after the title before it'
    );
    expect(otherTitleLine(title('SWN', 2, { isEarned: true, earnedDate: '2026-03-01' }))).toBe(
      'Counted 3/1/2026'
    );
  });
});

describe('champion titles', () => {
  it('say where each element stands', () => {
    const champion = title('NNCH', 1, {
      earnedLegs: 3,
      requiredLegs: 6,
      prerequisiteMet: true,
      elementProgress: [
        { element: 'Container', earned: 3, required: 3 },
        { element: 'Interior', earned: 0, required: 3 },
      ],
    });

    expect(otherTitleLine(champion)).toBe(
      '3 more qualifying runs to earn NNCH (Container 3/3, Interior 0/3)'
    );
  });
});
