import { describe, it, expect } from 'vitest';
import { BarChart3 } from 'lucide-react';
import {
  buildRingsideMenuItems,
  itemNeedsConnection,
  type RingsideMenuContext,
  type RingsideMenuExtension,
} from './ringsideMenuItems';

const base: RingsideMenuContext = {
  showId: 'show-1',
  canManageShow: false,
  isOnline: true,
  hasAccount: true,
};

const ids = (context: RingsideMenuContext, extensions?: readonly RingsideMenuExtension[]) =>
  buildRingsideMenuItems(context, extensions).map(item => item.id);
const find = (context: RingsideMenuContext, id: string) =>
  buildRingsideMenuItems(context).find(item => item.id === id);

describe('buildRingsideMenuItems', () => {
  it('lists the core show-day set in order, ending with Sign out', () => {
    expect(ids(base)).toEqual([
      'announcements',
      'settings',
      'results',
      'stats',
      'show-info',
      'askq',
      'enter-code',
      'sign-out',
    ]);
  });

  it('offers code entry only to an account that is not working the show (MYK9-3704)', () => {
    expect(find(base, 'enter-code')?.label).toBe('Helping today? Enter a code');
    expect(ids({ ...base, hasAccount: false })).not.toContain('enter-code');
    expect(ids({ ...base, isStaff: true })).not.toContain('enter-code');
    expect(ids({ ...base, canManageShow: true })).not.toContain('enter-code');
  });

  it('sends an exhibitor or judge to the show page tabs, never a management page', () => {
    expect(find(base, 'results')?.href).toBe('/shows/show-1?tab=results');
  });

  it('sends a show manager to the results page they already use', () => {
    const manager = { ...base, canManageShow: true };
    expect(find(manager, 'results')?.href).toBe('/shows/show-1/results');
  });

  it('deep-links Stats to the Show Stats view of the same Results tab', () => {
    expect(find(base, 'stats')?.href).toBe('/shows/show-1?tab=results&resultsView=show-stats');
    expect(find({ ...base, canManageShow: true }, 'stats')?.href).toBe(
      '/shows/show-1/results?resultsView=show-stats'
    );
    expect(find(base, 'stats')?.label).toBe('Stats');
  });

  it('labels the Message Center item Messages & announcements', () => {
    expect(find(base, 'announcements')?.label).toBe('Messages & announcements');
  });

  it('gates Stats online-only like Results, and drops it when the show is unknown', () => {
    expect(find(base, 'stats')?.requiresConnection).toBe(true);
    expect(ids({ ...base, showId: undefined })).not.toContain('stats');
  });

  it('gives Results to every viewer who has a show, manager or not', () => {
    expect(ids(base)).toContain('results');
    expect(ids({ ...base, canManageShow: true })).toContain('results');
  });

  it('opens Settings on Appearance, where theme, voice and haptics live', () => {
    expect(find(base, 'settings')?.href).toBe('/account?section=appearance');
  });

  it('withholds Settings from a passcode session, which has no account to open', () => {
    expect(ids({ ...base, hasAccount: false })).not.toContain('settings');
  });

  it('drops Results when the show is unknown rather than linking nowhere', () => {
    const unknown = ids({ ...base, showId: undefined });
    expect(unknown).not.toContain('results');
  });

  it('marks Results, Stats and AskQ online-only, and Settings, Announcements and Sign out usable offline', () => {
    const online = (id: string) => find(base, id)?.requiresConnection;
    expect([online('results'), online('stats'), online('askq')]).toEqual([true, true, true]);
    expect([online('settings'), online('announcements'), online('sign-out')]).toEqual([
      false,
      false,
      false,
    ]);
  });

  it('puts extension items after the core set and before Sign out', () => {
    const extension: RingsideMenuExtension = {
      id: 'leaderboard',
      build: () => ({
        id: 'leaderboard',
        label: 'Leaderboard',
        icon: BarChart3,
        href: '/x',
        requiresConnection: true,
      }),
    };
    const withExtension = ids(base, [extension]);
    expect(withExtension.slice(-2)).toEqual(['leaderboard', 'sign-out']);
  });

  it('lets an extension hide itself for a viewer', () => {
    const staffOnly: RingsideMenuExtension = {
      id: 'staff',
      build: context =>
        context.canManageShow
          ? { id: 'staff', label: 'Staff', icon: BarChart3, href: '/x', requiresConnection: false }
          : null,
    };
    expect(ids(base, [staffOnly])).not.toContain('staff');
    expect(ids({ ...base, canManageShow: true }, [staffOnly])).toContain('staff');
  });
});

describe('Nationals Leaderboard item (MYK9-1540)', () => {
  const staffNationals = { ...base, isNationals: true, isStaff: true };

  it('shows for ringside staff on a nationals show, returning via its own route', () => {
    const item = find(staffNationals, 'nationals-leaderboard');
    expect(item?.label).toBe('Nationals Leaderboard');
    expect(item?.href).toBe('/at-show/show-1/leaderboard');
    expect(item?.returnScope).toBe('/at-show/show-1/leaderboard');
    expect(item?.requiresConnection).toBe(true);
  });

  it('is absent on a non-nationals show', () => {
    expect(ids({ ...staffNationals, isNationals: false })).not.toContain('nationals-leaderboard');
  });

  it('is absent while the nationals flag is unread', () => {
    expect(ids({ ...staffNationals, isNationals: null })).not.toContain('nationals-leaderboard');
  });

  it('is absent for a viewer who is not ringside staff', () => {
    expect(ids({ ...staffNationals, isStaff: false })).not.toContain('nationals-leaderboard');
    expect(ids({ ...base, isNationals: true })).not.toContain('nationals-leaderboard');
  });

  it('sits before Sign out', () => {
    expect(ids(staffNationals).slice(-2)).toEqual(['nationals-leaderboard', 'sign-out']);
  });
});

describe('itemNeedsConnection', () => {
  it('is true only for an online-only item while offline', () => {
    const results = find(base, 'results')!;
    const settings = find(base, 'settings')!;
    expect(itemNeedsConnection(results, false)).toBe(true);
    expect(itemNeedsConnection(results, true)).toBe(false);
    expect(itemNeedsConnection(settings, false)).toBe(false);
    expect(itemNeedsConnection(find(base, 'announcements')!, false)).toBe(false);
  });
});
