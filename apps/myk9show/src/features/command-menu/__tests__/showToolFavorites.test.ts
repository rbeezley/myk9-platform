import { describe, expect, it } from 'vitest';
import {
  cleanIds,
  favoriteButtonLabel,
  favoriteChangeMessage,
  isFavoriteEligible,
  parseRecord,
  reconcileFavorites,
  resolveMyTools,
  toggleId,
  type DeviceFavorites,
} from '../showToolFavorites';
import { launcherArrowTarget, launcherLayout, MY_TOOLS_GROUP_ID } from '../launcherModel';

const device = (over: Partial<DeviceFavorites> = {}): DeviceFavorites => ({
  ids: ['a'],
  changedAt: 100,
  pending: false,
  starredOnce: true,
  ...over,
});

describe('My Tools eligibility (MYK9-3255)', () => {
  it('lets routine show tools be starred, never Close the show or a destructive tool', () => {
    expect(isFavoriteEligible({ group: 'tools-show-day' })).toBe(true);
    expect(isFavoriteEligible({ group: 'tools-logistics' })).toBe(true);
    expect(isFavoriteEligible({ group: 'tools-close' })).toBe(false);
    expect(isFavoriteEligible({ group: 'tools-setup', destructive: true })).toBe(false);
    expect(isFavoriteEligible({ group: 'page' })).toBe(false);
    expect(isFavoriteEligible({ group: 'create' })).toBe(false);
    // A tool her role locks on this show never shows in My Tools, so it gets no star.
    expect(isFavoriteEligible({ group: 'tools-show-day', roleLocked: true })).toBe(false);
  });
});

describe('the saved list', () => {
  it('keeps only tool ids, once each, in order', () => {
    expect(
      cleanIds(['show-tool-a', 'show-tool-a', 'https://x.test/?code=1', 42, 'show-tool-b'])
    ).toEqual(['show-tool-a', 'show-tool-b']);
    expect(cleanIds('not a list')).toEqual([]);
  });

  it('reads a record back only when it has ids and a change time', () => {
    expect(parseRecord({ ids: ['a'], changedAt: 5 })).toEqual({ ids: ['a'], changedAt: 5 });
    expect(parseRecord({ ids: ['a'] })).toBeNull();
    expect(parseRecord(null)).toBeNull();
  });

  it('adds at the end and removes in place, keeping the order she starred in', () => {
    expect(toggleId(['a', 'b'], 'c')).toEqual(['a', 'b', 'c']);
    expect(toggleId(['a', 'b', 'c'], 'b')).toEqual(['a', 'c']);
  });
});

describe('reconcileFavorites: the newer list wins as a whole', () => {
  it('pushes an unsent device change when the server has nothing newer', () => {
    const local = device({ pending: true, changedAt: 200, ids: ['a', 'b'] });
    expect(reconcileFavorites(local, { ids: ['a'], changedAt: 100 }).push).toEqual({
      ids: ['a', 'b'],
      changedAt: 200,
    });
    expect(reconcileFavorites(local, null).push).toEqual({ ids: ['a', 'b'], changedAt: 200 });
  });

  it("adopts another device's newer list, even over an unsent older change", () => {
    const result = reconcileFavorites(device({ pending: true, changedAt: 100 }), {
      ids: ['z'],
      changedAt: 300,
    });
    expect(result.push).toBeNull();
    expect(result.device).toEqual({
      ids: ['z'],
      changedAt: 300,
      pending: false,
      starredOnce: true,
    });
  });

  it('keeps the device list when the server has none or an older one', () => {
    expect(reconcileFavorites(device(), null)).toEqual({ device: device(), push: null });
    expect(reconcileFavorites(device(), { ids: [], changedAt: 50 }).device.ids).toEqual(['a']);
  });
});

describe('resolveMyTools', () => {
  const actions = [
    { id: 'desk' },
    { id: 'codes' },
    { id: 'volunteers', roleLocked: true as const },
    { id: 'late', disabledReason: 'No open class' },
  ];

  it('lists the tools as they stood at opening, in starred order, minus removals', () => {
    expect(
      resolveMyTools(['codes', 'desk'], ['codes', 'desk', 'late'], actions).map(a => a.id)
    ).toEqual(['codes', 'desk']);
    expect(resolveMyTools(['codes', 'desk'], ['desk'], actions).map(a => a.id)).toEqual(['desk']);
  });

  it('leaves out tools this show does not offer and tools her role cannot use, keeps blocked ones', () => {
    expect(
      resolveMyTools(['gone', 'volunteers', 'late'], ['gone', 'volunteers', 'late'], actions).map(
        a => a.id
      )
    ).toEqual(['late']);
  });
});

describe('wording', () => {
  it('says the same thing on screen and to the screen reader', () => {
    expect(favoriteChangeMessage('Check-in desk', true)).toBe('Check-in desk added to My Tools');
    expect(favoriteChangeMessage('Check-in desk', false)).toBe(
      'Check-in desk removed from My Tools'
    );
    expect(favoriteButtonLabel('Check-in desk', false)).toBe('Add “Check-in desk” to My Tools');
    expect(favoriteButtonLabel('Check-in desk', true)).toBe('Remove “Check-in desk” from My Tools');
  });
});

describe('launcher layout with My Tools', () => {
  it('draws My Tools apart, above the columns, never inside one', () => {
    const groups = [
      { id: MY_TOOLS_GROUP_ID, size: 2 },
      { id: 'a', size: 2 },
      { id: 'b', size: 2 },
    ];
    const layout = launcherLayout(groups, g => g.size);
    expect(layout.pinned?.id).toBe(MY_TOOLS_GROUP_ID);
    expect(layout.columns.flat().map(g => g.id)).toEqual(['a', 'b']);
  });

  it('steps Left and Right along the strip', () => {
    expect(launcherArrowTarget([['x']], [], 'm2', 1, ['m1', 'm2', 'm3'])).toBe('m3');
    expect(launcherArrowTarget([['x']], [], 'm1', -1, ['m1', 'm2'])).toBeUndefined();
  });
});
