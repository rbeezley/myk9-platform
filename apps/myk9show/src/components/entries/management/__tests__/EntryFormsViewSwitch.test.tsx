/** The Waitlist choice on the Entry Forms switch (MYK9-3712). */
import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';

const h = vi.hoisted(() => ({ classes: vi.fn(), settings: vi.fn() }));

vi.mock('@/services/database/waitlists', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/waitlists')>()),
  getClassesWithWaitlistCounts: h.classes,
}));
vi.mock('@/services/replication/ReplicatedWaitlistEntriesTable', async importOriginal => {
  const actual =
    await importOriginal<typeof import('@/services/replication/ReplicatedWaitlistEntriesTable')>();
  vi.spyOn(actual.replicatedWaitlistEntriesTable, 'getByClass').mockResolvedValue([]);
  return actual;
});
vi.mock('@/components/shows/waitListSettingsQuery', () => ({
  waitListSettingsQueryOptions: () => ({
    queryKey: ['switch-test-settings'],
    queryFn: h.settings,
  }),
}));

import { EntryFormsViewSwitch } from '../EntryFormsViewSwitch';

const cls = (waiting: number, offered = 0) => ({
  id: `class-${waiting}-${offered}`,
  waitlist_count: waiting,
  offered_count: offered,
  run_out_count: 0,
});
const draw = () => render(<EntryFormsViewSwitch showId="show-1" current="forms" />);

describe('EntryFormsViewSwitch Waitlist choice', () => {
  beforeEach(() => {
    h.classes.mockResolvedValue({ data: [], error: null });
    h.settings.mockResolvedValue({ allowWaitlists: true, entryMethod: 'first_received' });
  });

  it('counts the dogs waiting and links to the Waitlist', async () => {
    h.classes.mockResolvedValue({ data: [cls(2), cls(1)], error: null });
    draw();
    const link = await screen.findByRole('link', { name: /^Waitlist\s*3\s*waiting$/ });
    expect(link).toHaveAttribute('href', '/shows/show-1/entries?tab=exceptions&exception=waitlist');
  });

  it('shows no number when nobody is waiting', async () => {
    draw();
    expect(await screen.findByRole('link', { name: 'Waitlist' })).toBeInTheDocument();
  });

  it('is not offered by a show with no waitlist and no draw', async () => {
    h.settings.mockResolvedValue({ allowWaitlists: false, entryMethod: 'first_received' });
    draw();
    await waitFor(() => expect(h.settings).toHaveBeenCalled());
    expect(screen.queryByRole('link', { name: /Waitlist/ })).not.toBeInTheDocument();
  });

  it('is offered when one class takes a waitlist though the show does not', async () => {
    h.settings.mockResolvedValue({ allowWaitlists: false, entryMethod: 'first_received' });
    h.classes.mockResolvedValue({ data: [{ ...cls(0), allows_waitlist: true }], error: null });
    draw();
    expect(await screen.findByRole('link', { name: 'Waitlist' })).toBeInTheDocument();
  });

  it('stays reachable for a show switched off with a dog still holding an offer', async () => {
    h.settings.mockResolvedValue({ allowWaitlists: false, entryMethod: 'first_received' });
    h.classes.mockResolvedValue({ data: [cls(0, 1)], error: null });
    draw();
    expect(await screen.findByRole('link', { name: 'Waitlist' })).toBeInTheDocument();
  });
});
