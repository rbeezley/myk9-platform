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
    // Other entries still get auto-filled.
    expect(result[makeHandlerKey('dog-1', 'class-b')]?.handlerId).toBe('owner-1');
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

  it('ignores withdrawn, scratched and pulled entries', () => {
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'withdrawn' },
      { dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'scratched' },
      {
        dogId: 'mabel',
        handlerId: 'dan',
        handler: 'Dan Fox',
        entryStatus: 'confirmed',
        checkInStatus: 'pulled',
      },
    ]);

    expect(showHandlers.has('mabel')).toBe(false);
  });

  it('lists no handler when her live entries name different people (owner default stays)', () => {
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' },
      { dogId: 'mabel', handlerId: 'eve', handler: 'Eve Green', entryStatus: 'confirmed' },
    ]);

    expect(showHandlers.has('mabel')).toBe(false);
    const result = autoAssignHandlers({}, sundayNoviceA, [mabel], showHandlers);
    expect(result[key]?.handlerId).toBe('cara');
  });

  it('skips entries that name no handler', () => {
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'dan', handler: '  ', entryStatus: 'confirmed' },
      { dogId: 'mabel', handlerId: 'dan', handler: null, entryStatus: 'confirmed' },
      { dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);

    expect(showHandlers.get('mabel')).toEqual({ handlerId: 'dan', handlerName: 'Dan Fox' });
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

  it('treats two names on one retained person link as disagreement (owner default stays)', () => {
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'cara', handler: 'Cara Evans', entryStatus: 'confirmed' },
      { dogId: 'mabel', handlerId: 'cara', handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);

    expect(showHandlers.has('mabel')).toBe(false);
  });

  it('treats a linked and an unlinked handler as different handlers', () => {
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'dan', handler: 'Dan Fox', entryStatus: 'confirmed' },
      { dogId: 'mabel', handlerId: null, handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);

    expect(showHandlers.has('mabel')).toBe(false);
  });

  it('never marks a typed alternate stored beside the owner link as the owner', () => {
    const showHandlers = handlersFromShowEntries([
      { dogId: 'mabel', handlerId: 'cara', handler: 'Dan Fox', entryStatus: 'confirmed' },
    ]);

    const result = autoAssignHandlers({}, sundayNoviceA, [mabel], showHandlers);

    expect(result[key]).toEqual({ handlerId: 'cara', handlerName: 'Dan Fox', isOwner: false });
  });
});
