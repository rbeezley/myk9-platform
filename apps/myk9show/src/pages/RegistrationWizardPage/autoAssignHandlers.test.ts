import { describe, it, expect } from 'vitest';
import {
  autoAssignHandlers,
  handlersFromShowEntries,
  type HandlerCandidateDog,
} from './autoAssignHandlers';
import {
  makeHandlerKey,
  type ClassSelectionData,
  type HandlerInfo,
} from '@/types/show-registration-types';

const dogs: HandlerCandidateDog[] = [
  { id: 'dog-1', ownerId: 'owner-1', ownerName: 'Pat Owner' },
  { id: 'dog-2', ownerId: 'owner-2', ownerName: undefined },
  // Orphan dog: no owner on file.
  { id: 'dog-3', ownerId: '' as unknown as string, ownerName: 'No Owner' },
];

const selections: ClassSelectionData[] = [
  {
    dogId: 'dog-1',
    trialId: 't-1',
    selectedClasses: [{ classId: 'class-a' }, { classId: 'class-b' }],
  },
  { dogId: 'dog-2', trialId: 't-1', selectedClasses: [{ classId: 'class-a' }] },
];

describe('autoAssignHandlers', () => {
  it('assigns the dog owner as handler for every selected class', () => {
    const result = autoAssignHandlers({}, selections, dogs);
    expect(result[makeHandlerKey('dog-1', 'class-a')]).toEqual({
      handlerId: 'owner-1',
      handlerName: 'Pat Owner',
      isOwner: true,
    });
    expect(result[makeHandlerKey('dog-1', 'class-b')]).toEqual({
      handlerId: 'owner-1',
      handlerName: 'Pat Owner',
      isOwner: true,
    });
  });

  it('falls back to "Owner" when the dog has no owner name', () => {
    const result = autoAssignHandlers({}, selections, dogs);
    expect(result[makeHandlerKey('dog-2', 'class-a')]).toEqual({
      handlerId: 'owner-2',
      handlerName: 'Owner',
      isOwner: true,
    });
  });

  it('skips dogs that have no owner on file', () => {
    const orphanSelection: ClassSelectionData[] = [
      { dogId: 'dog-3', trialId: 't-1', selectedClasses: [{ classId: 'class-a' }] },
    ];
    const result = autoAssignHandlers({}, orphanSelection, dogs);
    expect(result[makeHandlerKey('dog-3', 'class-a')]).toBeUndefined();
  });

  it('never clobbers an existing (manual) handler assignment', () => {
    const manual: Record<string, HandlerInfo> = {
      [makeHandlerKey('dog-1', 'class-a')]: {
        handlerId: 'hired-gun',
        handlerName: 'Pro Handler',
        isOwner: false,
      },
    };
    const result = autoAssignHandlers(manual, selections, dogs);
    expect(result[makeHandlerKey('dog-1', 'class-a')]).toEqual({
      handlerId: 'hired-gun',
      handlerName: 'Pro Handler',
      isOwner: false,
    });
    // MYK9-3094: a handler entered once carries to the dog's other entries.
    expect(result[makeHandlerKey('dog-1', 'class-b')]?.handlerId).toBe('hired-gun');
    // Other dogs are still auto-filled with their owner.
    expect(result[makeHandlerKey('dog-2', 'class-a')]?.handlerId).toBe('owner-2');
  });

  it('returns the SAME reference when nothing new is assigned (render no-op)', () => {
    const already = autoAssignHandlers({}, selections, dogs);
    const second = autoAssignHandlers(already, selections, dogs);
    expect(second).toBe(already);
  });

  it('returns the same reference for an empty selection set', () => {
    const prev: Record<string, HandlerInfo> = {};
    expect(autoAssignHandlers(prev, [], dogs)).toBe(prev);
  });
});

// MYK9-2695 (owner, 2026-12-02): Add entry defaults the handler from the dog's other entries on
// this show. Fixture from the mock-show walk: Cara Evans owns Mabel (103); Mabel's other entry
// is handled by Dan Fox.
describe("handler from the dog's other entries on this show (MYK9-2695)", () => {
  const mabel: HandlerCandidateDog = { id: 'mabel', ownerId: 'cara', ownerName: 'Cara Evans' };
  const sundayNoviceA: ClassSelectionData[] = [
    { dogId: 'mabel', trialId: 'sunday', selectedClasses: [{ classId: 'container-novice-a' }] },
  ];
  const key = makeHandlerKey('mabel', 'container-novice-a');

  it("defaults to Dan Fox, not the owner, when Mabel's other entry names him", () => {
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);

    const result = autoAssignHandlers({}, sundayNoviceA, [mabel], showHandlers);

    expect(result[key]).toEqual({ handlerId: 'dan', handlerName: 'Dan Fox', isOwner: false });
  });

  it('marks the default as the owner when her other entries are handled by the owner', () => {
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'cara', handler: 'Cara Evans', entryStatus: 'confirmed' },
    ]);

    const result = autoAssignHandlers({}, sundayNoviceA, [mabel], showHandlers);

    expect(result[key]).toEqual({ handlerId: 'cara', handlerName: 'Cara Evans', isOwner: true });
  });

  it('falls back to the owner when the dog has no other entry on this show', () => {
    const showHandlers = handlersFromShowEntries([
      { dogId: 'someone-else', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);

    const result = autoAssignHandlers({}, sundayNoviceA, [mabel], showHandlers);

    expect(result[key]?.handlerId).toBe('cara');
  });

  it('never replaces a handler already chosen for the entry', () => {
    const chosen: Record<string, HandlerInfo> = {
      [key]: { handlerId: 'cara', handlerName: 'Cara Evans', isOwner: true },
    };
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);

    expect(autoAssignHandlers(chosen, sundayNoviceA, [mabel], showHandlers)).toBe(chosen);
  });

  it('copies the newest live entry handler, name and link together, when entries differ', () => {
    const showHandlers = handlersFromShowEntries([
      {
        id: 'a',
        dogId: 'mabel',
        handlerId: 'dan',
        handler: 'Dan Fox',
        entryStatus: 'confirmed',
        submittedAt: '2026-12-01T09:00:00Z',
      },
      {
        id: 'b',
        dogId: 'mabel',
        handlerId: 'eve',
        handler: 'Eve Green',
        entryStatus: 'confirmed',
        submittedAt: '2026-12-01T11:00:00Z',
      },
      {
        id: 'c',
        dogId: 'mabel',
        handlerId: 'cara',
        handler: 'Cara Evans',
        entryStatus: 'confirmed',
        submittedAt: '2026-12-01T10:00:00Z',
      },
    ]);

    expect(showHandlers.get('mabel')).toEqual({ handlerId: 'eve', handlerName: 'Eve Green' });
    const result = autoAssignHandlers({}, sundayNoviceA, [mabel], showHandlers);
    expect(result[key]).toEqual({ handlerId: 'eve', handlerName: 'Eve Green', isOwner: false });
  });

  it('skips a newest entry that is withdrawn, scratched, pulled or deleted', () => {
    const showHandlers = handlersFromShowEntries([
      {
        id: 'a',
        dogId: 'mabel',
        handlerId: 'dan',
        handler: 'Dan Fox',
        entryStatus: 'confirmed',
        submittedAt: '2026-12-01T08:00:00Z',
      },
      {
        id: 'b',
        dogId: 'mabel',
        handlerId: 'e1',
        handler: 'E One',
        entryStatus: 'withdrawn',
        submittedAt: '2026-12-01T12:00:00Z',
      },
      {
        id: 'c',
        dogId: 'mabel',
        handlerId: 'e2',
        handler: 'E Two',
        entryStatus: 'scratched',
        submittedAt: '2026-12-01T11:00:00Z',
      },
      {
        id: 'd',
        dogId: 'mabel',
        handlerId: 'e3',
        handler: 'E Three',
        entryStatus: 'confirmed',
        checkInStatus: 'pulled',
        submittedAt: '2026-12-01T10:30:00Z',
      },
      {
        id: 'e',
        dogId: 'mabel',
        handlerId: 'e4',
        handler: 'E Four',
        entryStatus: 'confirmed',
        deletedAt: '2026-12-01T10:00:00Z',
        submittedAt: '2026-12-01T10:00:00Z',
      },
    ]);

    expect(showHandlers.get('mabel')).toEqual({ handlerId: 'dan', handlerName: 'Dan Fox' });
  });

  it('lists no handler (owner default) when no live entry exists', () => {
    const showHandlers = handlersFromShowEntries([
      { id: 'a', dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'withdrawn' },
    ]);

    expect(showHandlers.has('mabel')).toBe(false);
  });

  it('breaks a timestamp tie by entry id, deterministically', () => {
    const rows = [
      {
        id: 'a',
        dogId: 'mabel',
        handlerId: 'dan',
        handler: 'Dan Fox',
        entryStatus: 'confirmed',
        submittedAt: '2026-12-01T09:00:00Z',
      },
      {
        id: 'b',
        dogId: 'mabel',
        handlerId: 'eve',
        handler: 'Eve Green',
        entryStatus: 'confirmed',
        submittedAt: '2026-12-01T09:00:00Z',
      },
    ];

    expect(handlersFromShowEntries(rows).get('mabel')?.handlerId).toBe('eve');
    expect(handlersFromShowEntries([...rows].reverse()).get('mabel')?.handlerId).toBe('eve');
  });

  it('never mixes the name of one entry with the link of another', () => {
    const showHandlers = handlersFromShowEntries([
      {
        id: 'a',
        dogId: 'mabel',
        handlerId: 'dan',
        handler: 'Dan Fox',
        entryStatus: 'confirmed',
        submittedAt: '2026-12-01T09:00:00Z',
      },
      {
        id: 'b',
        dogId: 'mabel',
        handlerId: null,
        handler: 'Eve Green',
        entryStatus: 'confirmed',
        submittedAt: '2026-12-01T10:00:00Z',
      },
    ]);

    expect(showHandlers.get('mabel')).toEqual({ handlerId: '', handlerName: 'Eve Green' });
  });

  it('leaves the owner default when the newest live entry names no handler', () => {
    const older = {
      id: 'a',
      dogId: 'mabel',
      handlerId: 'dan',
      handler: 'Dan Fox',
      entryStatus: 'confirmed',
      submittedAt: '2026-12-01T09:00:00Z',
    };
    const newestBlank = { ...older, id: 'b', handler: '  ', submittedAt: '2026-12-02T09:00:00Z' };

    expect(handlersFromShowEntries([older, newestBlank]).has('mabel')).toBe(false);
    expect(
      handlersFromShowEntries([
        { ...older, handler: null },
        { ...newestBlank, handler: 'Dan Fox' },
      ]).get('mabel')
    ).toEqual({ handlerId: 'dan', handlerName: 'Dan Fox' });
  });

  // Claude self-review on b4a0701e04: the mode is 'exhibitor' while RBAC loads, so the wizard
  // writes the owner default with no show handlers, then reads them once the secretary mode lands.
  it('upgrades its own owner default to Dan Fox when the show handlers arrive after RBAC', () => {
    const autoDefaults = new WeakSet<HandlerInfo>();
    const whileResolving = autoAssignHandlers({}, sundayNoviceA, [mabel], new Map(), autoDefaults);
    expect(whileResolving[key]?.handlerId).toBe('cara');

    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);
    const asSecretary = autoAssignHandlers(
      whileResolving,
      sundayNoviceA,
      [mabel],
      showHandlers,
      autoDefaults
    );

    expect(asSecretary[key]).toEqual({ handlerId: 'dan', handlerName: 'Dan Fox', isOwner: false });
  });

  it('never upgrades a handler someone chose, even the owner, after the show handlers arrive', () => {
    const autoDefaults = new WeakSet<HandlerInfo>();
    const whileResolving = autoAssignHandlers({}, sundayNoviceA, [mabel], new Map(), autoDefaults);
    // A choice in the handler field writes a new object, though the values are the owner's.
    const chosen = { ...whileResolving, [key]: { ...whileResolving[key]! } };
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);

    expect(autoAssignHandlers(chosen, sundayNoviceA, [mabel], showHandlers, autoDefaults)).toBe(
      chosen
    );
  });

  it('returns the same reference when its own default already matches the show handler', () => {
    const autoDefaults = new WeakSet<HandlerInfo>();
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);
    const first = autoAssignHandlers({}, sundayNoviceA, [mabel], showHandlers, autoDefaults);

    expect(autoAssignHandlers(first, sundayNoviceA, [mabel], showHandlers, autoDefaults)).toBe(
      first
    );
  });

  it('ignores a soft-deleted entry (a reversed move-up keeps its entry status)', () => {
    const showHandlers = handlersFromShowEntries([
      {
        dogId: 'mabel',
        handlerId: 'eve',
        handler: 'Eve Green',
        entryStatus: 'confirmed',
        deletedAt: '2026-12-01T10:00:00Z',
      },
      { dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);

    expect(showHandlers.get('mabel')).toEqual({ handlerId: 'dan', handlerName: 'Dan Fox' });
  });

  it('keeps a typed handler with no person link, without inferring a person', () => {
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: null, handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);

    const result = autoAssignHandlers({}, sundayNoviceA, [mabel], showHandlers);

    expect(result[key]).toEqual({ handlerId: '', handlerName: 'Dan Fox', isOwner: false });
  });

  it('never marks a typed alternate stored beside the owner link as the owner', () => {
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'cara', handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);

    const result = autoAssignHandlers({}, sundayNoviceA, [mabel], showHandlers);

    expect(result[key]).toEqual({ handlerId: 'cara', handlerName: 'Dan Fox', isOwner: false });
  });
});

describe('autoAssignHandlers carries a handler entered once (MYK9-3094)', () => {
  const linked: HandlerInfo = { handlerId: 'person-1', handlerName: 'Sam Lee', isOwner: false };
  const owner: HandlerInfo = { handlerId: 'owner-1', handlerName: 'Pat Owner', isOwner: true };
  const two = (ids: string[]): ClassSelectionData[] => [
    { dogId: 'dog-1', trialId: 't-1', selectedClasses: ids.map(classId => ({ classId })) },
  ];

  it('gives a newly added class the shared handler of the dog, person link intact', () => {
    const prev = { [makeHandlerKey('dog-1', 'class-a')]: linked };
    const result = autoAssignHandlers(prev, two(['class-a', 'class-b']), dogs);
    expect(result[makeHandlerKey('dog-1', 'class-b')]).toEqual(linked);
  });

  it('falls back to the owner when the existing entries are the owner or differ', () => {
    const ownerPrev = { [makeHandlerKey('dog-1', 'class-a')]: owner };
    expect(
      autoAssignHandlers(ownerPrev, two(['class-a', 'class-b']), dogs)[
        makeHandlerKey('dog-1', 'class-b')
      ]?.isOwner
    ).toBe(true);
    const mixed = {
      [makeHandlerKey('dog-1', 'class-a')]: linked,
      [makeHandlerKey('dog-1', 'class-b')]: { handlerId: '', handlerName: 'Kim', isOwner: false },
    };
    const result = autoAssignHandlers(mixed, two(['class-a', 'class-b', 'class-c']), dogs);
    expect(result[makeHandlerKey('dog-1', 'class-c')]?.isOwner).toBe(true);
  });
});
