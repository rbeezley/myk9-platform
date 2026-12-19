import { useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';
import type { PublishStepsState } from './entryStatusCardModel';

const state: { steps: PublishStepsState } = { steps: { state: 'ready', count: 0 } };
const retry = vi.fn();
const copy = vi.fn();
const handleTransition = vi.fn();
const copyState = { blocked: false };
const change = { online: true, isPending: false };

vi.mock('./usePublishSteps', () => ({ usePublishSteps: () => ({ steps: state.steps, retry }) }));
vi.mock('@/features/premium/useCopyShowLink', () => ({
  useCopyShowLink: () => ({
    copy,
    copied: false,
    blocked: copyState.blocked,
    url: 'https://x.test/shows/s1',
  }),
}));
vi.mock('@/components/shows/useShowStatusChange', () => ({
  useShowStatusChange: () => ({ ...change, handleTransition }),
}));

import { EntryStatusCard } from './EntryStatusCard';

const show = {
  id: 's1',
  status: 'draft',
  entryOpenDate: '2027-01-05',
  entryOpenTime: '08:00',
  entryCloseDate: '2027-02-01',
  entryCloseTime: '23:59',
  entryWindowTimeZone: 'America/Chicago',
} as unknown as Show;
const now = new Date('2027-01-01T18:00:00Z');

describe('EntryStatusCard', () => {
  it('draft with steps: names the count, offers Edit entry dates, no open-now button', () => {
    state.steps = { state: 'ready', count: 2 };
    render(<EntryStatusCard show={show} trials={[]} classes={[]} now={now} />);
    expect(screen.getByRole('heading', { name: 'Entry status' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Finish 2 steps' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit entry dates' })).toHaveAttribute(
      'href',
      expect.stringContaining('edit=true')
    );
    expect(screen.queryByText(/open entries now/i)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Edit entry dates' })).toHaveAttribute(
      'href',
      expect.stringContaining('editFocus=entry-dates')
    );
  });

  it('Finish steps opens the existing publish list', () => {
    state.steps = { state: 'ready', count: 2 };
    const scrollIntoView = vi.fn();
    window.HTMLElement.prototype.scrollIntoView = scrollIntoView;
    render(
      <>
        <details data-testid="before-you-can-publish">
          <summary>Before you publish</summary>
        </details>
        <EntryStatusCard show={show} trials={[]} classes={[]} now={now} />
      </>
    );
    fireEvent.click(screen.getByRole('button', { name: 'Finish 2 steps' }));
    expect(screen.getByTestId('before-you-can-publish')).toHaveAttribute('open');
    expect(scrollIntoView).toHaveBeenCalled();
  });

  it('Finish steps goes to the page that lists them when this card is elsewhere (MYK9-3246)', () => {
    state.steps = { state: 'ready', count: 2 };
    function Where() {
      const location = useLocation();
      return <p data-testid="where">{location.pathname + location.hash}</p>;
    }
    render(
      <>
        <EntryStatusCard
          show={show}
          trials={[]}
          classes={[]}
          now={now}
          stepsHref="/shows/s1#before-you-can-publish"
        />
        <Where />
      </>,
      { initialRoute: '/shows/s1/entries' }
    );
    fireEvent.click(screen.getByRole('button', { name: 'Finish 2 steps' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/shows/s1#before-you-can-publish');
  });

  it('published: copies the entry link and previews as exhibitor', () => {
    state.steps = { state: 'ready', count: 0 };
    render(
      <EntryStatusCard show={{ ...show, status: 'published' }} trials={[]} classes={[]} now={now} />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Copy entry link' }));
    expect(copy).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('link', { name: 'Preview as exhibitor' })).toHaveAttribute(
      'href',
      '/shows/s1?preview=public&returnTo=%2Fshows%2Fs1'
    );
  });

  it('previews back to the page the card sits on (MYK9-3246)', () => {
    state.steps = { state: 'ready', count: 0 };
    render(
      <EntryStatusCard
        show={{ ...show, status: 'published' }}
        trials={[]}
        classes={[]}
        now={now}
        previewReturnTo="/shows/s1/entries?tab=registrations"
      />
    );
    expect(screen.getByRole('link', { name: 'Preview as exhibitor' })).toHaveAttribute(
      'href',
      '/shows/s1?preview=public&returnTo=%2Fshows%2Fs1%2Fentries%3Ftab%3Dregistrations'
    );
  });

  it('failed check offers Try again and never says ready', () => {
    state.steps = { state: 'unavailable', offline: false };
    render(<EntryStatusCard show={show} trials={[]} classes={[]} now={now} />);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(retry).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Ready to publish')).not.toBeInTheDocument();
  });

  it('renders nothing for a cancelled show', () => {
    render(
      <EntryStatusCard show={{ ...show, status: 'cancelled' }} trials={[]} classes={[]} now={now} />
    );
    expect(screen.queryByTestId('entry-status-card')).not.toBeInTheDocument();
  });

  it('ready draft: the main action is Publish show to exhibitors (S9)', () => {
    state.steps = { state: 'ready', count: 0 };
    render(<EntryStatusCard show={show} trials={[]} classes={[]} now={now} />);
    fireEvent.click(screen.getByRole('button', { name: 'Publish show to exhibitors' }));
    expect(handleTransition).toHaveBeenCalledWith('published');
  });

  it('missed opening with nothing outstanding offers Publish too (S9)', () => {
    state.steps = { state: 'ready', count: 0 };
    render(
      <EntryStatusCard
        show={show}
        trials={[]}
        classes={[]}
        now={new Date('2027-01-05T15:00:00Z')}
      />
    );
    expect(screen.getByRole('button', { name: 'Publish show to exhibitors' })).toBeInTheDocument();
  });

  it('shows a selectable public link when the clipboard is blocked (S10)', () => {
    state.steps = { state: 'ready', count: 0 };
    copyState.blocked = true;
    render(
      <EntryStatusCard show={{ ...show, status: 'published' }} trials={[]} classes={[]} now={now} />
    );
    expect(screen.getByLabelText(/Copying was blocked/)).toHaveValue('https://x.test/shows/s1');
    copyState.blocked = false;
  });

  it('closed entries link to Add late entry and name the date change as for everyone (S15)', () => {
    state.steps = { state: 'ready', count: 0 };
    render(
      <EntryStatusCard
        show={{ ...show, status: 'published' }}
        trials={[]}
        classes={[]}
        now={new Date('2027-02-05T18:00:00Z')}
      />
    );
    expect(screen.getByRole('link', { name: 'Add late entry' })).toHaveAttribute(
      'href',
      expect.stringContaining('entryMode=late')
    );
    expect(screen.getByRole('link', { name: 'Change dates for everyone' })).toBeInTheDocument();
  });

  it('disables Add late entry with the Actions menu reason (MYK9-3246)', () => {
    state.steps = { state: 'ready', count: 0 };
    render(
      <EntryStatusCard
        show={{ ...show, status: 'published' }}
        trials={[]}
        classes={[]}
        now={new Date('2027-02-05T18:00:00Z')}
        lateEntryReason="No classes with space"
      />
    );
    expect(screen.queryByRole('link', { name: 'Add late entry' })).not.toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Add late entry' });
    expect(button).toBeDisabled();
    expect(button).toHaveAttribute('title', 'No classes with space');
    expect(
      screen.getByText('Late entries are unavailable: No classes with space.')
    ).toBeInTheDocument();
    expect(screen.queryByText(/You can still add late/)).not.toBeInTheDocument();
  });
});
