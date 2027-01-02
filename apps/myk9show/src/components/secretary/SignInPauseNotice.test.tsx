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

  it('says when the site-wide brake applies here, with no action to take', async () => {
    invoke.mockResolvedValue(
      reply({ paused: false, retryAfterSeconds: 0, liftsLeft: 3, brakeOn: true })
    );

    render(<SignInPauseNotice showId="show-1" />);

    expect(
      await screen.findByText('Some access codes are paused on new connections')
    ).toBeInTheDocument();
    expect(screen.getByText(/People already signed in are not affected/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('does not promise sign-ins resume when the site-wide brake also applies', async () => {
    const info = vi.spyOn(notifications, 'info');
    const success = vi.spyOn(notifications, 'success');
    invoke.mockResolvedValueOnce(
      reply({ paused: true, retryAfterSeconds: 600, liftsLeft: 1, brakeOn: true })
    );
    invoke.mockResolvedValueOnce(
      reply({ paused: false, retryAfterSeconds: 0, liftsLeft: 0, brakeOn: true, result: 'lifted' })
    );

    render(<SignInPauseNotice showId="show-1" />);
    expect(await screen.findByText(/are paused for about 10 minutes/)).toBeInTheDocument();
    expect(screen.queryByText(/Other connections still work/)).not.toBeInTheDocument();
    expect(screen.queryByText(/sign in again within/)).not.toBeInTheDocument();
    expect(screen.getByText(/work only on connections your show staff/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Allow sign-ins again' }));

    await waitFor(() =>
      expect(info).toHaveBeenCalledWith(
        'That pause is lifted. Some codes still work only on connections your show staff have already used.'
      )
    );
    expect(success).not.toHaveBeenCalled();
    expect(
      await screen.findByText('Some access codes are paused on new connections')
    ).toBeInTheDocument();
  });

  it('does not promise other connections work while the brake is on elsewhere', async () => {
    const info = vi.spyOn(notifications, 'info');
    invoke.mockResolvedValueOnce(
      reply({
        paused: true,
        retryAfterSeconds: 600,
        liftsLeft: 2,
        brakeOn: false,
        brakeActive: true,
      })
    );
    invoke.mockResolvedValueOnce(
      reply({
        paused: false,
        retryAfterSeconds: 0,
        liftsLeft: 1,
        brakeOn: false,
        brakeActive: true,
        result: 'lifted',
      })
    );

    render(<SignInPauseNotice showId="show-1" />);
    expect(await screen.findByText(/are paused for about 10 minutes/)).toBeInTheDocument();
    expect(screen.queryByText(/Other connections still work/)).not.toBeInTheDocument();
    expect(screen.getByText(/work only on connections your show staff/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Allow sign-ins again' }));

    await waitFor(() =>
      expect(info).toHaveBeenCalledWith(
        'That pause is lifted. Some codes still work only on connections your show staff have already used.'
      )
    );
  });

  it('does not claim sign-ins are back after a partial lift while the brake is on', async () => {
    const info = vi.spyOn(notifications, 'info');
    invoke.mockResolvedValueOnce(
      reply({ paused: true, retryAfterSeconds: 600, liftsLeft: 2, brakeActive: true })
    );
    invoke.mockResolvedValueOnce(
      reply({
        paused: true,
        retryAfterSeconds: 300,
        liftsLeft: 1,
        brakeActive: true,
        result: 'lifted',
      })
    );

    render(<SignInPauseNotice showId="show-1" />);
    await userEvent.click(await screen.findByRole('button', { name: 'Allow sign-ins again' }));

    await waitFor(() =>
      expect(info).toHaveBeenCalledWith(
        'That pause is lifted. Some codes still work only on connections your show staff have already used.'
      )
    );
    expect(info).not.toHaveBeenCalledWith(
      'Some sign-ins are allowed again. The rest end their wait on their own.'
    );
  });

  it('offers no button when no lifts are available', async () => {
    invoke.mockResolvedValue(reply({ paused: true, retryAfterSeconds: 600, liftsLeft: 0 }));

    render(<SignInPauseNotice showId="show-1" />);

    expect(await screen.findByText(/No lifts are available right now/)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
