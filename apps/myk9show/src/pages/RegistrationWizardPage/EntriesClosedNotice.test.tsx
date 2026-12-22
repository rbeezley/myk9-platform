import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { EntriesClosedNotice } from './EntriesClosedNotice';

const base = {
  notYetOpen: false,
  reason: 'Entries closed on March 6 at 8:00 AM CST.',
  recoveryHref: '/messages/show-1',
  exitLabel: 'Back to show',
  onExit: vi.fn(),
};

describe('EntriesClosedNotice day-of entries (MYK9-3065)', () => {
  it('explains a late scan of a day-of show: the close passed and the form takes no entry', () => {
    render(<EntriesClosedNotice {...base} dayOfEntries />);
    expect(screen.getByRole('heading', { name: 'Entries are closed' })).toBeInTheDocument();
    expect(screen.getByText(base.reason)).toBeInTheDocument();
    expect(screen.getByText(/took day-of entries until its published close/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Message the show secretary' })).toBeInTheDocument();
  });

  it('adds nothing for a show that does not take day-of entries', () => {
    render(<EntriesClosedNotice {...base} />);
    expect(screen.queryByText(/took day-of entries/)).not.toBeInTheDocument();
  });

  it('adds nothing before entries open', () => {
    render(<EntriesClosedNotice {...base} notYetOpen dayOfEntries />);
    expect(screen.queryByText(/took day-of entries/)).not.toBeInTheDocument();
  });
});

describe('EntriesClosedNotice heading (MYK9-3296)', () => {
  it.each([
    [{}, 'Entries are closed'],
    [{ notYetOpen: true }, 'Entries are not open yet'],
    [{ drawPending: true }, 'The draw period has ended'],
  ])('names the state for %o', (props, heading) => {
    render(<EntriesClosedNotice {...base} {...props} />);
    expect(screen.getByRole('heading', { name: heading })).toBeInTheDocument();
  });
});
