import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { notifications } from '@/lib/notifications';
import { supabase } from '@/lib/supabase';
import { SignInPauseNotice } from './SignInPauseNotice';

vi.mock('@/lib/supabase', () => ({
  supabase: {
    functions: { invoke: vi.fn() },
    auth: {
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
    },
  },
}));

const invoke = vi.mocked(supabase.functions.invoke);
const reply = (body: Record<string, unknown>) => ({ data: body, error: null });

describe('SignInPauseNotice', () => {
  beforeEach(() => {
    invoke.mockReset();
  });

  it('shows nothing while sign-in is open', async () => {
    invoke.mockResolvedValue(reply({ paused: false, retryAfterSeconds: 0, liftsLeft: 3 }));

    render(<SignInPauseNotice showId="show-1" />);

    await waitFor(() => expect(invoke).toHaveBeenCalled());
    expect(screen.queryByText('Access code sign-in is paused')).not.toBeInTheDocument();
  });

  it('lifts the pause for this show', async () => {
    invoke.mockResolvedValueOnce(
      reply({ paused: true, scope: 'network', retryAfterSeconds: 600, liftsLeft: 3 })
    );
    invoke.mockResolvedValueOnce(
      reply({ paused: false, retryAfterSeconds: 0, liftsLeft: 2, result: 'lifted' })
    );

    render(<SignInPauseNotice showId="show-1" />);
    expect(await screen.findByText(/opens again in about 10 minutes/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Allow sign-ins again' }));

    expect(invoke).toHaveBeenLastCalledWith('validate-passcode', {
      body: { action: 'lift-pause', showId: 'show-1' },
    });
    await waitFor(() =>
      expect(screen.queryByText('Access code sign-in is paused')).not.toBeInTheDocument()
    );
  });

  it('does not report full success while something stays paused', async () => {
    const success = vi.spyOn(notifications, 'success');
    const info = vi.spyOn(notifications, 'info');
    invoke.mockResolvedValueOnce(
      reply({ paused: true, scope: 'network', retryAfterSeconds: 600, liftsLeft: 2 })
    );
    invoke.mockResolvedValueOnce(
      reply({
        paused: true,
        scope: 'network',
        retryAfterSeconds: 600,
        liftsLeft: 0,
        result: 'lifted',
      })
    );

    render(<SignInPauseNotice showId="show-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Allow sign-ins again' }));

    await waitFor(() => expect(info).toHaveBeenCalled());
    expect(success).not.toHaveBeenCalled();
  });

  it('says when only one device is paused', async () => {
    invoke.mockResolvedValue(
      reply({ paused: true, scope: 'device', retryAfterSeconds: 600, liftsLeft: 3 })
    );

    render(<SignInPauseNotice showId="show-1" />);

    expect(await screen.findByText(/Others can still sign in/)).toBeInTheDocument();
    expect(screen.queryByText('Access code sign-in is paused')).not.toBeInTheDocument();
  });

  it('offers no button once the daily lifts are used', async () => {
    invoke.mockResolvedValue(
      reply({ paused: true, scope: 'network', retryAfterSeconds: 600, liftsLeft: 0 })
    );

    render(<SignInPauseNotice showId="show-1" />);

    expect(await screen.findByText(/can't be lifted again today/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
