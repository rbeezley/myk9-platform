import { describe, expect, it } from 'vitest';
import {
  clashQuestion,
  findHandlerClashes,
  isClashAnswered,
  type ClashClassInfo,
  type ClashExistingEntry,
  type ClashDog,
} from './handlerClashes';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';

const dogs: ClashDog[] = [
  { id: 'willow', ownerId: 'o1', ownerName: 'Pat Lee', name: 'Willow' },
  { id: 'scout', ownerId: 'o1', ownerName: 'Pat Lee', name: 'Scout' },
  { id: 'rex', ownerId: 'o2', name: 'Rex' },
];

const classes: Record<string, ClashClassInfo> = {
  cNovA: { trialId: 't1', element: 'Container', level: 'Novice', section: 'A' },
  cNovB: { trialId: 't1', element: 'Container', level: 'Novice', section: 'B' },
  iNovA: { trialId: 't1', element: 'Interior', level: 'Novice', section: 'A' },
  cNovAt2: { trialId: 't2', element: 'Container', level: 'Novice', section: 'A' },
  cNovA2: { trialId: 't1', element: 'Container', level: 'Novice', section: 'A' },
  iNovB: { trialId: 't1', element: 'Interior', level: 'Novice', section: 'B' },
};
const getClass = (id: string) => classes[id];

const pick = (dogId: string, ...classIds: string[]): ClassSelectionData => ({
  dogId,
  trialId: 't1',
  selectedClasses: classIds.map(classId => ({ classId })),
});

const find = (
  selectedDogIds: string[],
  classSelections: ClassSelectionData[],
  existingEntries: ClashExistingEntry[] = []
) => findHandlerClashes({ selectedDogIds, classSelections, dogs, existingEntries, getClass });

describe('findHandlerClashes (MYK9-2021)', () => {
  it('asks about the second dog when two dogs of one owner share a class', () => {
    const clashes = find(['willow', 'scout'], [pick('willow', 'cNovA'), pick('scout', 'cNovA')]);
    expect(clashes).toHaveLength(1);
    expect(clashQuestion(clashes[0]!)).toBe(
      'Willow and Scout are both in Container Novice A. Who handles Scout?'
    );
    expect(clashes[0]!.subjectClassIds).toEqual(['cNovA']);
  });

  it('treats Novice A and Novice B of one element as one class', () => {
    const clashes = find(['willow', 'scout'], [pick('willow', 'cNovA'), pick('scout', 'cNovB')]);
    expect(clashes).toHaveLength(1);
    expect(clashes[0]!.classLabels).toEqual(['Container Novice']);
    expect(clashes[0]!.subjectClassIds).toEqual(['cNovB']);
  });

  it('asks nothing for different elements or different trials', () => {
    expect(find(['willow', 'scout'], [pick('willow', 'cNovA'), pick('scout', 'iNovA')])).toEqual(
      []
    );
    expect(find(['willow', 'scout'], [pick('willow', 'cNovA'), pick('scout', 'cNovAt2')])).toEqual(
      []
    );
  });

  it('asks nothing for dogs of different owners', () => {
    expect(find(['willow', 'rex'], [pick('willow', 'cNovA'), pick('rex', 'cNovA')])).toEqual([]);
  });

  it('catches a dog entered now when her other dog is already entered in that class', () => {
    const clashes = find(
      ['scout'],
      [pick('scout', 'cNovB')],
      [{ dogId: 'willow', classId: 'cNovA' }]
    );
    expect(clashes).toHaveLength(1);
    expect(clashes[0]!.subjectDogId).toBe('scout');
    expect(clashes[0]!.otherDogId).toBe('willow');
  });

  it('ignores earlier entries of another owner', () => {
    expect(find(['scout'], [pick('scout', 'cNovA')], [{ dogId: 'rex', classId: 'cNovA' }])).toEqual(
      []
    );
  });

  it('gives one block for a pair that clashes in several classes', () => {
    const clashes = find(
      ['willow', 'scout'],
      [pick('willow', 'cNovA', 'iNovA'), pick('scout', 'cNovA', 'iNovA')]
    );
    expect(clashes).toHaveLength(1);
    expect(clashes[0]!.subjectClassIds).toEqual(['cNovA', 'iNovA']);
    expect(clashQuestion(clashes[0]!)).toContain('in Container Novice A and Interior Novice A.');
  });

  it('does not repeat a class already counted for the same dog and class', () => {
    expect(
      find(['willow'], [pick('willow', 'cNovA')], [{ dogId: 'willow', classId: 'cNovA' }])
    ).toEqual([]);
  });

  it('asks about each dog when each is the newly entered one in a different class', () => {
    // Willow already has Container, Scout already has Interior; this entry adds the
    // opposite classes, so Scout needs a handler in Container and Willow in Interior.
    const clashes = find(
      ['willow', 'scout'],
      [pick('scout', 'cNovA2'), pick('willow', 'iNovB')],
      [
        { dogId: 'willow', classId: 'cNovA' },
        { dogId: 'scout', classId: 'iNovA' },
      ]
    );
    expect(clashes).toHaveLength(2);
    const bySubject = Object.fromEntries(clashes.map(c => [c.subjectDogId, c.subjectClassIds]));
    expect(bySubject).toEqual({ scout: ['cNovA2'], willow: ['iNovB'] });
    expect(new Set(clashes.map(c => c.pairKey)).size).toBe(2);
  });
});

describe('isClashAnswered', () => {
  const clash = find(['willow', 'scout'], [pick('willow', 'cNovA'), pick('scout', 'cNovA')])[0]!;
  const owner: HandlerInfo = { handlerId: 'o1', handlerName: 'Pat', isOwner: true };
  const friend: HandlerInfo = { handlerId: '', handlerName: 'Sam', isOwner: false };

  it('is unanswered while the owner is the handler and nothing was chosen', () => {
    expect(isClashAnswered(clash, { 'scout|cNovA': owner }, [])).toBe(false);
  });

  it('is answered by a typed name or by deciding at the show', () => {
    expect(isClashAnswered(clash, { 'scout|cNovA': friend }, [])).toBe(true);
    expect(isClashAnswered(clash, { 'scout|cNovA': owner }, [clash.pairKey])).toBe(true);
  });
});

describe('isClashAnswered compares both dogs final handlers (MYK9-3100)', () => {
  const both = find(['willow', 'scout'], [pick('willow', 'cNovA'), pick('scout', 'cNovA')])[0]!;
  const owner: HandlerInfo = { handlerId: 'o1', handlerName: 'Pat Lee', isOwner: true };
  const sam: HandlerInfo = { handlerId: '', handlerName: 'Sam', isOwner: false };
  const kim: HandlerInfo = { handlerId: '', handlerName: 'Kim', isOwner: false };

  it('is answered when only the first dog has an alternate handler', () => {
    expect(isClashAnswered(both, { 'willow|cNovA': sam, 'scout|cNovA': owner }, [])).toBe(true);
  });

  it('is unanswered when both dogs have the same alternate handler', () => {
    expect(isClashAnswered(both, { 'willow|cNovA': sam, 'scout|cNovA': sam }, [])).toBe(false);
    expect(
      isClashAnswered(
        both,
        { 'willow|cNovA': sam, 'scout|cNovA': { ...sam, handlerName: ' sam ' } },
        []
      )
    ).toBe(false);
  });

  it('is answered when the two dogs have different alternates', () => {
    expect(isClashAnswered(both, { 'willow|cNovA': sam, 'scout|cNovA': kim }, [])).toBe(true);
  });

  it('is unanswered when both dogs have the owner, however it is recorded', () => {
    expect(isClashAnswered(both, {}, [])).toBe(false);
    expect(isClashAnswered(both, { 'willow|cNovA': owner, 'scout|cNovA': owner }, [])).toBe(false);
  });

  it('counts the owner typing their own name as the owner', () => {
    const typed: HandlerInfo = { handlerId: '', handlerName: ' pat lee ', isOwner: false };
    expect(isClashAnswered(both, { 'willow|cNovA': owner, 'scout|cNovA': typed }, [])).toBe(false);
    expect(isClashAnswered(both, { 'willow|cNovA': sam, 'scout|cNovA': typed }, [])).toBe(true);
  });

  describe('against an entry already filed', () => {
    const filed = (handler: string | null) =>
      find(
        ['scout'],
        [pick('scout', 'cNovA')],
        [{ dogId: 'willow', classId: 'cNovA', handler, handlerId: null }]
      )[0]!;

    it('is unanswered when the filed entry has the owner and the new one does too', () => {
      expect(isClashAnswered(filed(null), { 'scout|cNovA': owner }, [])).toBe(false);
      expect(isClashAnswered(filed('Pat Lee'), { 'scout|cNovA': owner }, [])).toBe(false);
    });

    it('is answered when the filed entry has an alternate and the new one is the owner', () => {
      expect(isClashAnswered(filed('Sam'), { 'scout|cNovA': owner }, [])).toBe(true);
    });

    it('is unanswered when the new dog has the same alternate as the filed entry', () => {
      expect(isClashAnswered(filed('Sam'), { 'scout|cNovA': sam }, [])).toBe(false);
    });

    it('is answered when the new dog has a different alternate', () => {
      expect(isClashAnswered(filed('Sam'), { 'scout|cNovA': kim }, [])).toBe(true);
    });
  });

  it('checks every shared class: one class still on the owner leaves it unanswered', () => {
    const two = find(
      ['willow', 'scout'],
      [pick('willow', 'cNovA', 'iNovA'), pick('scout', 'cNovA', 'iNovA')]
    )[0]!;
    expect(
      isClashAnswered(
        two,
        {
          'willow|cNovA': sam,
          'scout|cNovA': owner,
          'willow|iNovA': owner,
          'scout|iNovA': owner,
        },
        []
      )
    ).toBe(false);
    expect(
      isClashAnswered(
        two,
        {
          'willow|cNovA': sam,
          'scout|cNovA': owner,
          'willow|iNovA': sam,
          'scout|iNovA': owner,
        },
        []
      )
    ).toBe(true);
  });
});

describe('person links beside handler names (MYK9-3100 review)', () => {
  const both = find(['willow', 'scout'], [pick('willow', 'cNovA'), pick('scout', 'cNovA')])[0]!;
  const linked = (handlerName: string, handlerId = 'o1'): HandlerInfo => ({
    handlerId,
    handlerName,
    isOwner: false,
  });

  it('keeps two differently named alternates apart when both retain the owner link', () => {
    expect(
      isClashAnswered(both, { 'willow|cNovA': linked('Sam'), 'scout|cNovA': linked('Kim') }, [])
    ).toBe(true);
    expect(
      isClashAnswered(both, { 'willow|cNovA': linked('Sam'), 'scout|cNovA': linked('Sam') }, [])
    ).toBe(false);
  });

  it('compares by person link when neither dog has a name', () => {
    const noName = (handlerId: string): HandlerInfo => ({
      handlerId,
      handlerName: '',
      isOwner: false,
    });
    expect(
      isClashAnswered(both, { 'willow|cNovA': noName('p2'), 'scout|cNovA': noName('p2') }, [])
    ).toBe(false);
    expect(
      isClashAnswered(both, { 'willow|cNovA': noName('p2'), 'scout|cNovA': noName('p3') }, [])
    ).toBe(true);
  });

  describe('a filed entry with a person link and no handler text', () => {
    const filed = (handlerId: string | null, handler: string | null = null) =>
      find(
        ['scout'],
        [pick('scout', 'cNovA')],
        [{ dogId: 'willow', classId: 'cNovA', handlerId, handler }]
      )[0]!;
    const owner: HandlerInfo = { handlerId: 'o1', handlerName: 'Pat Lee', isOwner: true };

    it('is the owner when the link is the owner', () => {
      expect(isClashAnswered(filed('o1'), { 'scout|cNovA': owner }, [])).toBe(false);
    });

    it('is that person when the link is someone else, so the owner on the new dog answers it', () => {
      expect(isClashAnswered(filed('p2'), { 'scout|cNovA': owner }, [])).toBe(true);
    });

    it('is unanswered when the new dog has the same linked person', () => {
      const same: HandlerInfo = { handlerId: 'p2', handlerName: 'Co Owner', isOwner: false };
      expect(isClashAnswered(filed('p2'), { 'scout|cNovA': same }, [])).toBe(false);
      const other: HandlerInfo = { handlerId: 'p3', handlerName: 'Someone', isOwner: false };
      expect(isClashAnswered(filed('p2'), { 'scout|cNovA': other }, [])).toBe(true);
    });
  });
});
