import { beforeEach, describe, expect, it, vi } from 'vitest';
import userEvent from '@testing-library/user-event';

import { render, screen } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';

import { SetupShortcutsCard } from '../SetupShortcutsCard';

vi.mock('@/hooks/queries/useShowOfficials', () => ({
  useShowOfficials: () => ({ data: undefined }),
}));

const show = {
  id: 'show-1',
  status: 'draft',
  startDate: '2999-03-06',
  endDate: '2999-03-06',
  entryOpenDate: '2999-01-15',
  entryCloseDate: '2999-02-20',
  preEntryFee: '30',
  venueName: 'Town Hall',
  publishesOwnPremium: false,
} as Show;

const renderCard = (overrides: Partial<Show> = {}, judgeCount: number | 'unread' = 0) =>
  render(
    <SetupShortcutsCard
      show={{ ...show, ...overrides }}
      trialCount={1}
      classCount={8}
      judgeCount={judgeCount === 'unread' ? undefined : judgeCount}
    />
  );

const link = (name: string) => screen.getByRole('link', { name: new RegExp(name) });

describe('SetupShortcutsCard (MYK9-3656)', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('links each job to the control that owns it', () => {
    renderCard();
    expect(link('Judges')).toHaveAttribute('href', '/?edit=true&editTab=judges');
    expect(link('Officials')).toHaveAttribute('href', '/?edit=true&editTab=personnel');
    expect(link('Entry dates')).toHaveAttribute('href', '/?edit=true&editFocus=entry-dates');
    expect(link('Entry fees')).toHaveAttribute('href', '/?edit=true&editTab=fees');
    expect(link('Show entry limit')).toHaveAttribute(
      'href',
      '/?edit=true&editTab=fees&editFocus=show-entry-limit'
    );
    expect(link('Premium list')).toHaveAttribute(
      'href',
      '/?edit=true&editTab=venue&editFocus=own-premium'
    );
    expect(link('Venue and policies')).toHaveAttribute(
      'href',
      '/?edit=true&editTab=venue&editFocus=venue-map'
    );
    expect(link('Trials and classes').getAttribute('href')).toContain('show-1');
  });

  it('states what is set, and never says "none" for judges that are not read yet', () => {
    const { unmount } = renderCard({ maxTotalEntries: 125 });
    expect(link('Judges')).toHaveTextContent('None added yet');
    expect(link('Show entry limit')).toHaveTextContent('125 entries');
    expect(link('Entry fees')).toHaveTextContent('$30.00 pre-entry');
    unmount();
    renderCard({}, 'unread');
    expect(link('Judges')).not.toHaveTextContent('None added yet');
  });

  it('can be hidden, and stays hidden for that show', async () => {
    const { unmount } = renderCard();
    await userEvent.click(screen.getByRole('button', { name: 'Hide' }));
    expect(screen.queryByRole('link', { name: /Judges/ })).not.toBeInTheDocument();
    unmount();
    renderCard();
    expect(screen.getByRole('button', { name: 'Show' })).toBeInTheDocument();
  });

  it('opens a hidden card when Show tools asks for it', () => {
    window.localStorage.setItem('myk9.setup-card.show-1', 'closed');
    render(<SetupShortcutsCard show={show} trialCount={1} classCount={8} judgeCount={0} />, {
      initialRoute: '/?setup=open',
    });
    expect(screen.getByRole('button', { name: 'Hide' })).toBeInTheDocument();
    expect(window.localStorage.getItem('myk9.setup-card.show-1')).toBe('open');
  });

  it('starts folded once the show has started', () => {
    renderCard({ startDate: '2000-01-01' });
    expect(screen.getByRole('button', { name: 'Show' })).toHaveAttribute('aria-expanded', 'false');
  });
});
