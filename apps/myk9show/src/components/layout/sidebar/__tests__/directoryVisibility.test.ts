/**
 * Who sees which directory in the sidebar, including the wizard surface's filtering. These are
 * access distinctions, so they are pinned on the built config (MYK9-3561).
 */

import { describe, expect, it, vi } from 'vitest';
import { UserRole } from '@/types/auth-types';
import { buildUnifiedSidebarConfig } from '../unifiedSidebarConfig';

const surface = vi.hoisted(() => ({ wizard: false }));

vi.mock('@/config/surface', () => ({
  get isWizardSurface() {
    return surface.wizard;
  },
  // The wizard surface's allowlist, as far as these four directories go: Shows only.
  isPathInWizardAllowlist: (path: string) => path === '/shows',
}));

const DIRECTORIES = ['/shows', '/dogs', '/people', '/clubs'];

const directoriesOf = (roles: readonly UserRole[]) =>
  buildUnifiedSidebarConfig(roles)
    .groups.flatMap(group => group.items.map(item => item.href))
    .filter(href => DIRECTORIES.includes(href));

describe('directory visibility', () => {
  it.each([
    ['secretary', [UserRole.SECRETARY], DIRECTORIES],
    ['site admin + club admin', [UserRole.SITE_ADMIN, UserRole.CLUB_ADMIN], DIRECTORIES],
    ['judge', [UserRole.JUDGE], ['/shows', '/dogs']],
    ['club admin + exhibitor', [UserRole.CLUB_ADMIN, UserRole.EXHIBITOR], ['/shows', '/dogs']],
    ['steward', [UserRole.STEWARD], ['/shows', '/dogs']],
    ['exhibitor only (My Shows and My Dogs instead)', [UserRole.EXHIBITOR], ['/dogs']],
    ['site admin only', [UserRole.SITE_ADMIN], []],
  ] as const)('%s sees %j', (_label, roles, expected) => {
    surface.wizard = false;
    expect(directoriesOf(roles)).toEqual(expected);
  });

  it('drops the directories a wizard deployment would 404', () => {
    surface.wizard = true;
    expect(directoriesOf([UserRole.SECRETARY])).toEqual(['/shows']);
  });

  it('never wizard-gates a site admin', () => {
    surface.wizard = true;
    expect(directoriesOf([UserRole.SITE_ADMIN, UserRole.SECRETARY])).toEqual(DIRECTORIES);
  });
});
