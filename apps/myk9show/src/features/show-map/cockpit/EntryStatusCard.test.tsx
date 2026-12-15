import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';
import type { PublishStepsState } from './entryStatusCardModel';

const state: { steps: PublishStepsState } = { steps: { state: 'ready', count: 0 } };
const retry = vi.fn();
const copy = vi.fn();

vi.mock('./usePublishSteps', () => ({ usePublishSteps: () => ({ steps: state.steps, retry }) }));
vi.mock('@/features/premium/useCopyShowLink', () => ({
  useCopyShowLink: () => ({ copy, copied: false, url: 'https://x.test/shows/s1' }),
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
});
