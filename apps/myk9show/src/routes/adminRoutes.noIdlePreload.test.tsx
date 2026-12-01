/** MYK9-2583: evaluating the admin route module must not download any admin page for a non-admin. */
import { afterEach, describe, it, expect, vi } from 'vitest';

const ADMIN_PAGES = [
  '@/pages/admin/AdminDashboard',
  '@/pages/admin/permissions/PermissionManagementPage',
  '@/pages/admin/UserManagementPage',
  '@/pages/admin/RoleRequestsPage',
];

describe('admin routes idle preload', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    for (const page of ADMIN_PAGES) vi.doUnmock(page);
  });

  it('requests no admin page chunk when the route module loads and the browser goes idle', async () => {
    vi.useFakeTimers();
    vi.resetModules();
    const requested: string[] = [];
    for (const page of ADMIN_PAGES) {
      vi.doMock(page, () => {
        requested.push(page);
        return { default: () => null };
      });
    }
    // Run idle callbacks right away, so a scheduled preload would show up.
    vi.stubGlobal('requestIdleCallback', (cb: () => void) => {
      cb();
      return 0;
    });
    await import('./adminRoutes');
    await vi.advanceTimersByTimeAsync(2100);
    expect(requested).toEqual([]);
  });
});
