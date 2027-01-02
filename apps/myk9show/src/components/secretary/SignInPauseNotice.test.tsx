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
    expect(
      screen.queryByText('Access code sign-in is paused for some connections')
    ).not.toBeInTheDocument();
  });

  it('lifts the pause for this show', async () => {
    invoke.mockResolvedValueOnce(reply({ paused: true, retryAfterSeconds: 600, liftsLeft: 3 }));
    invoke.mockResolvedValueOnce(
      reply({ paused: false, retryAfterSeconds: 0, liftsLeft: 2, result: 'lifted' })
    );

    render(<SignInPauseNotice showId="show-1" />);
    expect(await screen.findByText(/sign in again within about 10 minutes/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Allow sign-ins again' }));

    expect(invoke).toHaveBeenLastCalledWith('validate-passcode', {
      body: { action: 'lift-pause', showId: 'show-1' },
    });
    await waitFor(() =>
      expect(
        screen.queryByText('Access code sign-in is paused for some connections')
      ).not.toBeInTheDocument()
    );
  });

  it('does not report full success while something stays paused', async () => {
    const success = vi.spyOn(notifications, 'success');
    const info = vi.spyOn(notifications, 'info');
    invoke.mockResolvedValueOnce(reply({ paused: true, retryAfterSeconds: 600, liftsLeft: 2 }));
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

  it('states a long pause to the minute', async () => {
    invoke.mockResolvedValue(reply({ paused: true, retryAfterSeconds: 121 * 60, liftsLeft: 3 }));
    render(<SignInPauseNotice showId="show-1" />);

    expect(await screen.findByText(/about 2 hours 1 minute\b/)).toBeInTheDocument();
  });

  it('offers to open this connection while the site-wide brake is on', async () => {
    const success = vi.spyOn(notifications, 'success');
    invoke.mockResolvedValueOnce(
      reply({ paused: true, retryAfterSeconds: 7200, liftsLeft: 3, brakeOn: true })
    );
    invoke.mockResolvedValueOnce(
      reply({ paused: false, retryAfterSeconds: 0, liftsLeft: 2, brakeOn: false, result: 'lifted' })
    );

    render(<SignInPauseNotice showId="show-1" />);
    expect(
      await screen.findByText('Some access codes are paused on new connections')
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Allow sign-ins on this connection' })
    );

    expect(invoke).toHaveBeenLastCalledWith('validate-passcode', {
      body: { action: 'lift-pause', showId: 'show-1' },
    });
    await waitFor(() =>
      expect(success).toHaveBeenCalledWith(
        'Sign-ins are allowed on this connection. Have people join the same Wi-Fi.'
      )
    );
  });

  it('does not announce an opened connection that is still paused for its own wrong codes', async () => {
    const success = vi.spyOn(notifications, 'success');
    invoke.mockResolvedValueOnce(
      reply({ paused: true, retryAfterSeconds: 7200, liftsLeft: 3, brakeOn: true })
    );
    invoke.mockResolvedValueOnce(
      reply({
        paused: true,
        retryAfterSeconds: 600,
        liftsLeft: 2,
        brakeOn: false,
        result: 'lifted',
      })
    );

    render(<SignInPauseNotice showId="show-1" />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Allow sign-ins on this connection' })
    );

    expect(await screen.findByText(/sign in again within about 10 minutes/)).toBeInTheDocument();
    expect(success).not.toHaveBeenCalled();
  });

  it('explains when this connection cannot be allowed during the brake', async () => {
    invoke.mockResolvedValue(
      reply({ paused: true, retryAfterSeconds: 7200, liftsLeft: 0, brakeOn: true })
    );

    render(<SignInPauseNotice showId="show-1" />);

    expect(
      await screen.findByText(/Sign-ins can't be allowed from this connection right now/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('offers no button when no lifts are available', async () => {
    invoke.mockResolvedValue(reply({ paused: true, retryAfterSeconds: 600, liftsLeft: 0 }));

    render(<SignInPauseNotice showId="show-1" />);

    expect(await screen.findByText(/No lifts are available right now/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
