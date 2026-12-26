import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';
import { useAskQPanelStore } from '@/store/useAskQPanelStore';
import { WelcomeTourHost } from '../WelcomeTourHost';
import { answerKey, TOUR_OFF_KEY } from '../tourAnswer';
import { TOUR_STEPS } from '../tourSteps';
import { useWelcomeTourStore } from '../welcomeTourStore';
import { cardPosition } from '../useTourPosition';

const harness = vi.hoisted(() => ({
  canOperate: true,
  secretaryRole: true,
  load: vi.fn(),
  update: vi.fn(),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' }, isSecretary: harness.secretaryRole }),
}));
vi.mock('@/hooks/useShowManageScope', () => ({
  useShowManageScope: () => ({ status: 'resolved', canOperate: harness.canOperate }),
}));
vi.mock('@/services/preferences/userPreferencesService', () => ({
  userPreferencesService: {
    loadPreferences: (...args: unknown[]) => harness.load(...args),
    updatePreferences: (...args: unknown[]) => harness.update(...args),
  },
}));

const show = (date: string) =>
  ({ id: 'show-1', trials: [{ id: 't1', date, timezone: 'America/Chicago' }] }) as unknown as Show;
const FUTURE = '2099-02-08';
const today = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Chicago' }).format(new Date());

const invitation = () => screen.queryByRole('heading', { name: 'Welcome to your Show Desk' });

describe('WelcomeTourHost', () => {
  beforeEach(() => {
    localStorage.clear();
    harness.canOperate = true;
    harness.secretaryRole = true;
    harness.load.mockReset().mockResolvedValue({ data: {} });
    harness.update.mockReset().mockResolvedValue({});
    useWelcomeTourStore.getState().end();
    useAskQPanelStore.getState().close();
  });

  it('asks once, and records "Maybe later" in the account', async () => {
    const { unmount } = render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    fireEvent.click(await screen.findByRole('button', { name: 'Maybe later' }));

    await waitFor(() =>
      expect(harness.update).toHaveBeenCalledWith('user-1', {
        data: { secretaryTour: { answeredAt: expect.any(Number) } },
      })
    );
    expect(await screen.findByRole('status')).toHaveTextContent('The tour is in Help');
    unmount();

    render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    expect(invitation()).not.toBeInTheDocument();
  });

  it('walks all six steps and ends on Done, with no Skip on the last', async () => {
    render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    fireEvent.click(await screen.findByRole('button', { name: 'Take a quick tour' }));

    for (const [index, step] of TOUR_STEPS.entries()) {
      expect(await screen.findByRole('dialog', { name: step.title })).toHaveTextContent(
        `${index + 1} of 6`
      );
      if (index < TOUR_STEPS.length - 1) {
        fireEvent.click(screen.getByRole('button', { name: 'Next' }));
      }
    }
    expect(screen.queryByText('Skip tour')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('counts a tour started from Help as the answer', async () => {
    harness.load.mockReturnValue(new Promise(() => undefined));
    useWelcomeTourStore.getState().start('show-1');
    render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    await waitFor(() =>
      expect(harness.update).toHaveBeenCalledWith('user-1', {
        data: { secretaryTour: { answeredAt: expect.any(Number) } },
      })
    );
  });

  it('leaves on Escape and says where the tour went', async () => {
    useWelcomeTourStore.getState().start('show-1');
    render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    const dialog = await screen.findByRole('dialog');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(await screen.findByRole('status')).toHaveTextContent('The tour is in Help');
  });

  // Coming from another tab the show page is rebuilt after the replay has started.
  // The page is rebuilt on every change of tab, so this cannot lean on the host staying put.
  it('drops the note once the page is left', async () => {
    const first = render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    fireEvent.click(await screen.findByRole('button', { name: 'Maybe later' }));
    await screen.findByRole('status');
    first.unmount();
    await waitFor(() => expect(useWelcomeTourStore.getState().phase).toBe('idle'));
  });

  it('keeps the launcher shut while the tour runs', async () => {
    useWelcomeTourStore.getState().start('show-1');
    render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    await screen.findByRole('dialog');
    const later = vi.fn();
    window.addEventListener('keydown', later);
    fireEvent.keyDown(document.body, { key: 'k', ctrlKey: true });
    window.removeEventListener('keydown', later);
    expect(later).not.toHaveBeenCalled();
  });

  it('keeps a replayed tour when the page remounts', async () => {
    const first = render(<WelcomeTourHost show={show(FUTURE)} isShowDesk={false} />);
    useWelcomeTourStore.getState().start('show-1');
    first.unmount();
    render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    expect(await screen.findByRole('dialog', { name: TOUR_STEPS[0]!.title })).toBeInTheDocument();
  });

  it.each([
    ['on a show day', () => ({ show: show(today()), isShowDesk: true })],
    ['off Show Desk', () => ({ show: show(FUTURE), isShowDesk: false })],
  ])('does not invite %s', async (_name, props) => {
    render(<WelcomeTourHost {...props()} />);
    await Promise.resolve();
    expect(invitation()).not.toBeInTheDocument();
    expect(harness.load).not.toHaveBeenCalled();
  });

  it('does not invite a site admin who is not a secretary', () => {
    harness.secretaryRole = false;
    render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    expect(harness.load).not.toHaveBeenCalled();
  });

  it('does not invite someone who is not the secretary', () => {
    harness.canOperate = false;
    render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    expect(harness.load).not.toHaveBeenCalled();
  });

  it.each([
    [
      'the account says they answered',
      () => Promise.resolve({ data: { secretaryTour: { answeredAt: 1 } } }),
    ],
    ['the account cannot be read', () => Promise.reject(new Error('offline'))],
  ])('does not invite when %s', async (_name, load) => {
    harness.load.mockImplementation(load);
    render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    await waitFor(() => expect(harness.load).toHaveBeenCalled());
    expect(invitation()).not.toBeInTheDocument();
  });

  it('sends an answer given offline on a later visit', async () => {
    localStorage.setItem(answerKey('user-1'), JSON.stringify({ answeredAt: 5, synced: false }));
    render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    await waitFor(() =>
      expect(harness.update).toHaveBeenCalledWith('user-1', {
        data: { secretaryTour: { answeredAt: 5 } },
      })
    );
    expect(invitation()).not.toBeInTheDocument();
  });

  it('never invites on a browser with the tour switched off', () => {
    localStorage.setItem(TOUR_OFF_KEY, '1');
    render(<WelcomeTourHost show={show(FUTURE)} isShowDesk />);
    expect(harness.load).not.toHaveBeenCalled();
  });
});

describe('cardPosition on a phone', () => {
  const tabs = { left: 12, top: 539, width: 64, height: 71 };

  it('stays a bottom sheet when the target is clear of it', () => {
    expect(cardPosition({ ...tabs, top: 250 }, 300, 390, 780)).toBeNull();
  });

  it('moves to the top rather than cover the target', () => {
    expect(cardPosition(tabs, 300, 390, 780)).toEqual({ top: 12, bottom: 'auto' });
  });
});
