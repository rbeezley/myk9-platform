/** MYK9-3447: switching to passcode access is a sign-out, so it releases push too. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';

const order = vi.hoisted(() => [] as string[]);
const info = vi.hoisted(() => vi.fn());

vi.mock('@/lib/notifications', () => ({ notifications: { info } }));

vi.mock('@/services/notifications/releaseDevicePush', () => ({
  hasStoredAccount: () => false,
  deleteDevicePushRow: vi.fn(async () => {
    order.push('delete');
  }),
  dropSignedOutDevicePush: vi.fn(async () => {
    order.push('unsubscribe');
  }),
}));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    auth: {
      signOut: vi.fn(async () => {
        order.push('signOut');
        return { error: null };
      }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
    },
  },
}));
vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { clearCachedHideCounts: vi.fn().mockResolvedValue(undefined) },
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ getUserRoles: () => ['judge'] }),
}));
vi.mock('@/components/layout/signOutWarning', () => ({
  resolveSignOutWarning: vi.fn().mockResolvedValue(null),
}));

import { noteRingAlertsSignOut } from '@/services/notifications/ringAlertsOffNotice';
import { AtShowScoresheetUnassigned } from './AtShowScoresheetUnassigned';

describe('AtShowScoresheetUnassigned sign-out', () => {
  beforeEach(() => {
    order.length = 0;
    info.mockClear();
    localStorage.clear();
  });

  it('releases the device push subscription before ending the session', async () => {
    render(<AtShowScoresheetUnassigned onBack={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign out to use a passcode' }));
    await waitFor(() => expect(order).toEqual(['delete', 'signOut', 'unsubscribe']));
  });

  it('says ring alerts stop, since no page load follows (MYK9-3817)', async () => {
    noteRingAlertsSignOut();
    render(<AtShowScoresheetUnassigned onBack={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign out to use a passcode' }));

    await waitFor(() =>
      expect(info).toHaveBeenCalledWith(
        'Ring alerts will stop on this device until you sign in again.',
        expect.objectContaining({ id: 'ring-alerts-stopped' })
      )
    );
  });
});
