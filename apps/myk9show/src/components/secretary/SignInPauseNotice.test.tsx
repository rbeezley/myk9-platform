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

  it('opens this connection while the site-wide brake is on, as its own action', async () => {
    const success = vi.spyOn(notifications, 'success');
    invoke.mockResolvedValueOnce(
      reply({
        paused: false,
        retryAfterSeconds: 0,
        liftsLeft: 3,
        brakeOn: true,
        brakeCanOpen: true,
      })
    );
    invoke.mockResolvedValueOnce(
      reply({ paused: false, retryAfterSeconds: 0, liftsLeft: 2, brakeOn: false, result: 'opened' })
    );

    render(<SignInPauseNotice showId="show-1" />);
    expect(
      await screen.findByText('Some access codes are paused on new connections')
    ).toBeInTheDocument();
    await userEvent.click(
      screen.getByRole('button', { name: 'Allow sign-ins on this connection' })
    );

    expect(invoke).toHaveBeenLastCalledWith('validate-passcode', {
      body: { action: 'open-connection', showId: 'show-1' },
    });
    await waitFor(() =>
      expect(success).toHaveBeenCalledWith(
        'Sign-ins are allowed on this connection. Have people join the same Wi-Fi.'
      )
    );
  });

  it('offers no opening when this connection cannot be opened', async () => {
    invoke.mockResolvedValue(
      reply({
        paused: false,
        retryAfterSeconds: 0,
        liftsLeft: 0,
        brakeOn: true,
        brakeCanOpen: false,
      })
    );

    render(<SignInPauseNotice showId="show-1" />);

    expect(
      await screen.findByText(/Sign-ins can't be allowed from this connection right now/)
    ).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('shows one pause at a time and does not claim a lift cleared the site-wide pause', async () => {
    const info = vi.spyOn(notifications, 'info');
    const success = vi.spyOn(notifications, 'success');
    invoke.mockResolvedValueOnce(
      reply({
        paused: true,
        retryAfterSeconds: 600,
        liftsLeft: 1,
        brakeOn: true,
        brakeCanOpen: false,
      })
    );
    invoke.mockResolvedValueOnce(
      reply({
        paused: false,
        retryAfterSeconds: 0,
        liftsLeft: 0,
        brakeOn: true,
        brakeCanOpen: false,
        result: 'lifted',
      })
    );

    render(<SignInPauseNotice showId="show-1" />);
    expect(await screen.findByText(/A site-wide pause also applies here/)).toBeInTheDocument();
    expect(
      screen.queryByText('Some access codes are paused on new connections')
    ).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Allow sign-ins again' }));

    await waitFor(() =>
      expect(info).toHaveBeenCalledWith(
        'That pause is lifted. One more step: a site-wide pause also applies on this connection.'
      )
    );
    expect(success).not.toHaveBeenCalled();
    expect(
      await screen.findByText('Some access codes are paused on new connections')
    ).toBeInTheDocument();
  });

  it('offers no button when no lifts are available', async () => {
    invoke.mockResolvedValue(reply({ paused: true, retryAfterSeconds: 600, liftsLeft: 0 }));

    render(<SignInPauseNotice showId="show-1" />);

    expect(await screen.findByText(/No lifts are available right now/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
