/** MYK9-3447: switching to passcode access is a sign-out, so it releases push too. */
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';

const order = vi.hoisted(() => [] as string[]);

vi.mock('@/services/notifications/releaseDevicePush', () => ({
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

import { AtShowScoresheetUnassigned } from './AtShowScoresheetUnassigned';

describe('AtShowScoresheetUnassigned sign-out', () => {
  it('releases the device push subscription before ending the session', async () => {
    render(<AtShowScoresheetUnassigned onBack={() => undefined} />);

    fireEvent.click(screen.getByRole('button', { name: 'Sign out to use a passcode' }));
    await waitFor(() => expect(order).toEqual(['delete', 'signOut', 'unsubscribe']));
  });
});
