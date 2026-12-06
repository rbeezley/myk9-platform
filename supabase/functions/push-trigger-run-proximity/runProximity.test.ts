import { describe, expect, it } from 'vitest';
import {
  buildProximityPayload,
  parseEntryArmband,
  pendingFromPlaces,
  resolveRecipients,
  watcherDogIdsByAuthUser,
  type WatchableEntryRow,
  type ProximityEntryRow,
  type WatcherRow,
} from './runProximity';

function row(overrides: Partial<ProximityEntryRow> & { id: string }): ProximityEntryRow {
  return { dog_id: `dog-${overrides.id}`, armband: null, ...overrides };
}

function watcher(overrides: Partial<WatcherRow> & { authUserId: string }): WatcherRow {
  return {
    dogIds: new Set<string>(),
    favoriteArmbands: new Set<string>(),
    leadDogs: 3,
    ...overrides,
  };
}

describe('pendingFromPlaces', () => {
  it('reports dogsAhead as the server place minus one (MYK9-2519)', () => {
    const pending = pendingFromPlaces(
      [row({ id: 'a' }), row({ id: 'b' }), row({ id: 'c' })],
      [
        { entry_id: 'a', place: 1 },
        { entry_id: 'b', place: 2 },
        { entry_id: 'c', place: 5 },
      ]
    );

    expect(pending.map(p => [p.entryId, p.dogsAhead])).toEqual([
      ['a', 0],
      ['b', 1],
      ['c', 4],
    ]);
  });

  it('leaves out an entry the server returned no place for, such as a dog with no run order', () => {
    const entries = [row({ id: 'no-order' }), row({ id: 'second' }), row({ id: 'first' })];
    // The server counts the no-order dog in the numbers but returns no row for it.
    const pending = pendingFromPlaces(entries, [
      { entry_id: 'first', place: 1 },
      { entry_id: 'second', place: 3 },
    ]);

    expect(pending.map(p => [p.entryId, p.dogsAhead])).toEqual([
      ['second', 2],
      ['first', 0],
    ]);
  });

  it('returns nothing when the server returned no places', () => {
    expect(pendingFromPlaces([row({ id: 'a' })], [])).toEqual([]);
  });
});

describe('parseEntryArmband', () => {
  it('keeps the armband as issued, dropping only leading zeros', () => {
    expect(parseEntryArmband('12')).toBe('12');
    expect(parseEntryArmband(' 007 ')).toBe('7');
    expect(parseEntryArmband('12A')).toBe('12A');
    expect(parseEntryArmband(' 12a ')).toBe('12a');
    expect(parseEntryArmband(null)).toBeNull();
    expect(parseEntryArmband('')).toBeNull();
    expect(parseEntryArmband('A12')).toBe('A12');
    expect(parseEntryArmband('0')).toBeNull();
  });

  it('keeps the displayed armband text on the pending entry', () => {
    const pending = pendingFromPlaces(
      [row({ id: 'a', armband: 'A12' }), row({ id: 'b', armband: '007' })],
      [
        { entry_id: 'a', place: 1 },
        { entry_id: 'b', place: 2 },
      ]
    );

    expect(pending.map(p => [p.armband, p.favoriteArmband])).toEqual([
      ['A12', 'A12'],
      ['007', '7'],
    ]);
  });
});

describe('resolveRecipients', () => {
  const pending = pendingFromPlaces(
    [
      row({ id: 'e1', dog_id: 'dog-1', armband: '11' }),
      row({ id: 'e2', dog_id: 'dog-2', armband: '22' }),
      row({ id: 'e3', dog_id: 'dog-3', armband: '33' }),
      row({ id: 'e4', dog_id: 'dog-4', armband: '44' }),
    ],
    [
      { entry_id: 'e1', place: 1 },
      { entry_id: 'e2', place: 2 },
      { entry_id: 'e3', place: 3 },
      { entry_id: 'e4', place: 4 },
    ]
  );

  it('notifies an owner within their own lead-dogs threshold', () => {
    const result = resolveRecipients(pending, [
      watcher({ authUserId: 'u1', dogIds: new Set(['dog-2']), leadDogs: 3 }),
    ]);

    expect(result).toEqual([{ authUserId: 'u1', entryId: 'e2', dogsAhead: 1 }]);
  });

  it("respects each watcher's OWN threshold", () => {
    const near = watcher({ authUserId: 'near', dogIds: new Set(['dog-3']), leadDogs: 1 });
    const far = watcher({ authUserId: 'far', dogIds: new Set(['dog-3']), leadDogs: 5 });

    expect(resolveRecipients(pending, [near])).toEqual([]);
    expect(resolveRecipients(pending, [far])).toEqual([
      { authUserId: 'far', entryId: 'e3', dogsAhead: 2 },
    ]);
  });

  it('notifies a favoriter by armband even without ownership', () => {
    const result = resolveRecipients(pending, [
      watcher({ authUserId: 'fan', favoriteArmbands: new Set(['11']) }),
    ]);

    expect(result).toEqual([{ authUserId: 'fan', entryId: 'e1', dogsAhead: 0 }]);
  });

  it('notifies a favoriter when the entry armband is text (MYK9-2671)', () => {
    const entries = [row({ id: 'e1', dog_id: 'dog-1', armband: '12' })];
    const textPending = pendingFromPlaces(entries, [{ entry_id: 'e1', place: 1 }]);

    expect(textPending[0].favoriteArmband).toBe('12');
    expect(
      resolveRecipients(textPending, [
        watcher({ authUserId: 'fan', favoriteArmbands: new Set(['12']) }),
      ])
    ).toEqual([{ authUserId: 'fan', entryId: 'e1', dogsAhead: 0 }]);
  });

  it('notifies a favoriter of a suffixed armband such as 12A (MYK9-2820)', () => {
    const suffixed = pendingFromPlaces(
      [row({ id: 'e1', dog_id: 'dog-1', armband: '12A' })],
      [{ entry_id: 'e1', place: 1 }]
    );

    expect(suffixed[0].favoriteArmband).toBe('12A');
    expect(
      resolveRecipients(suffixed, [
        watcher({ authUserId: 'fan', favoriteArmbands: new Set(['12A']) }),
      ])
    ).toEqual([{ authUserId: 'fan', entryId: 'e1', dogsAhead: 0 }]);
  });

  it('does not double-notify when a dog is both owned and favorited', () => {
    const result = resolveRecipients(pending, [
      watcher({
        authUserId: 'both',
        dogIds: new Set(['dog-1']),
        favoriteArmbands: new Set(['11']),
      }),
    ]);

    expect(result).toEqual([{ authUserId: 'both', entryId: 'e1', dogsAhead: 0 }]);
  });

  it('sends no place-based alert to a watched dog with no run order among ordered dogs', () => {
    const withUnplaced = pendingFromPlaces(
      [
        row({ id: 'e1', dog_id: 'dog-1' }),
        row({ id: 'e2', dog_id: 'dog-2' }),
        row({ id: 'no-order', dog_id: 'dog-x' }),
      ],
      [
        { entry_id: 'e1', place: 1 },
        { entry_id: 'e2', place: 3 },
      ]
    );

    expect(
      resolveRecipients(withUnplaced, [
        watcher({ authUserId: 'u1', dogIds: new Set(['dog-x']), leadDogs: 5 }),
      ])
    ).toEqual([]);
    expect(
      resolveRecipients(withUnplaced, [
        watcher({ authUserId: 'u2', dogIds: new Set(['dog-2']), leadDogs: 5 }),
      ])
    ).toEqual([{ authUserId: 'u2', entryId: 'e2', dogsAhead: 2 }]);
  });

  it('returns nothing for an unwatched queue', () => {
    expect(resolveRecipients(pending, [watcher({ authUserId: 'nobody' })])).toEqual([]);
  });
});

describe('buildProximityPayload', () => {
  it('says "You\'re up!" at zero dogs ahead', () => {
    const payload = buildProximityPayload({
      dogName: 'Cooper',
      className: 'Excellent Interiors',
      dogsAhead: 0,
      armband: 314,
    });

    expect(payload.title).toBe("Cooper — You're up!");
    expect(payload.body).toBe('Your turn in Excellent Interiors');
    expect(payload.priority).toBe('urgent');
  });

  it('counts dogs away and appends the ring when known', () => {
    const payload = buildProximityPayload({
      dogName: 'Cooper',
      className: 'Excellent Interiors',
      dogsAhead: 3,
      armband: 314,
      ringNumber: 2,
    });

    expect(payload.title).toBe('Cooper — 3 dogs away');
    expect(payload.body).toBe('3 dogs ahead in Excellent Interiors (Ring 2)');
  });

  it('carries the queue data through for the client handler', () => {
    const payload = buildProximityPayload({
      dogName: 'Cooper',
      className: 'Novice',
      dogsAhead: 2,
      armband: null,
    });

    expect(payload.data).toEqual({
      dogName: 'Cooper',
      className: 'Novice',
      dogsAhead: 2,
      armband: null,
      ringNumber: null,
    });
  });
});

describe('watcherDogIdsByAuthUser (MYK9-2519 review)', () => {
  it('maps only the handler of the entry that holds a place, not the handler of a withdrawn entry for the same dog', () => {
    const rows: WatchableEntryRow[] = [
      { id: 'old', dog_id: 'dog-1', armband: '5', handler: { auth_user_id: 'former-handler' } },
      { id: 'new', dog_id: 'dog-1', armband: '6', handler: { auth_user_id: 'current-handler' } },
    ];
    const pending = pendingFromPlaces(rows, [{ entry_id: 'new', place: 1 }]);

    const map = watcherDogIdsByAuthUser(rows, pending);

    expect([...map.keys()]).toEqual(['current-handler']);
    expect(
      resolveRecipients(
        pending,
        [...map].map(([authUserId, dogIds]) => watcher({ authUserId, dogIds }))
      ).map(r => r.authUserId)
    ).toEqual(['current-handler']);
  });

  it('collects owner, co-owner and handler of a placed entry', () => {
    const rows: WatchableEntryRow[] = [
      {
        id: 'e1',
        dog_id: 'dog-1',
        armband: '1',
        dog: { owner: { auth_user_id: 'o' }, co_owner: { auth_user_id: 'c' } },
        handler: { auth_user_id: 'h' },
      },
    ];
    const pending = pendingFromPlaces(rows, [{ entry_id: 'e1', place: 1 }]);
    expect([...watcherDogIdsByAuthUser(rows, pending).keys()].sort()).toEqual(['c', 'h', 'o']);
  });
});
