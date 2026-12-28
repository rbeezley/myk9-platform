/**
 * MYK9-795: the page's bespoke search box was replaced by the shared `ListFilterBar`.
 * MYK9-1004: "View Waitlist" on a judge-day lists every waiting dog across the judge-day's
 * classes (grouped by class, join order) with the judge-day card's own numbers, and the tab,
 * already scoped to one show, no longer asks for a show or a class.
 */
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, createTestQueryClient } from '@/test/utils/testUtils';
import type { JudgeDayCapacity } from '@/types/waitlist-types';
import { useTrialStore } from '@/store/trialStore';
import WaitlistManagementPage from '../index';
import { pickFromRowMenu } from './rowMenu';

const state = vi.hoisted(() => ({
  hasRole: true,
  // A pending read for class c3 (Judge Two's day), settled by the test.
  holdC3: null as null | { resolve: () => void },
  failNextRead: false,
  replicaListeners: [] as Array<() => void>,
  // Cached judge-day figures that are no longer current, and a settings read that never answers.
  capacityOver: {} as { isPaused?: boolean; error?: string },
  settingsPending: false,
  // MYK9-3410: a random-draw show, before and after its draw has run.
  entryMethod: 'first_received',
  drawRun: false,
  drawReadFails: false,
}));

const h = vi.hoisted(() => ({
  cls: (id: string, name: string, number: string, waiting: number, entered: number) => ({
    id,
    name,
    class_number: number,
    max_entries: null,
    trial_id: 't1',
    trial: { id: 't1', name: 'Trial 1', date: '2026-10-10' },
    accepted_count: entered,
    waitlist_count: waiting,
  }),
  entry: (id: string, classId: string, className: string, position: number, dog: string) => ({
    id,
    class_id: classId,
    dog_id: `dog-${id}`,
    exhibitor_id: 'ex1',
    handler_id: null,
    joined_via: null,
    position,
    status: 'waiting',
    offered_at: null,
    offer_expires_at: null,
    created_at: '2026-03-01T10:00:00Z',
    updated_at: '2026-03-01T10:00:00Z',
    dog: { id: `dog-${id}`, name: dog, call_name: dog },
    class: { id: classId, name: className, class_number: null, max_entries: null },
  }),
}));

vi.mock('@/services/database/waitlists', () => ({
  getClassesWithWaitlistCounts: vi.fn().mockResolvedValue({
    data: [
      h.cls('c1', 'Novice A', '1', 2, 2),
      h.cls('c2', 'Novice B', '2', 1, 1),
      h.cls('c3', 'Master', '3', 1, 0),
    ],
    error: null,
  }),
  // Deliberately returned out of order: the page must show join order itself.
  getWaitlistOffersByClass: vi.fn().mockResolvedValue({ data: [], error: null }),
  getWaitlistByClass: vi.fn(async (classId: string) => {
    if (state.failNextRead) {
      state.failNextRead = false;
      return { data: [], error: new Error('replica unavailable') };
    }
    if (classId === 'c3' && state.holdC3) {
      await new Promise<void>(resolve => {
        state.holdC3 = { resolve };
      });
    }
    return {
      data:
        {
          c1: [
            h.entry('w2', 'c1', 'Novice A', 2, 'Rexy'),
            h.entry('w1', 'c1', 'Novice A', 1, 'Bella'),
          ],
          c2: [h.entry('w3', 'c2', 'Novice B', 1, 'Tera')],
          c3: [h.entry('w4', 'c3', 'Master', 1, 'Otherjudge')],
          c4: [h.entry('w5', 'c4', 'Novice A', 1, 'Zed')],
        }[classId] ?? [],
      error: null,
    };
  }),
  promoteWaitlistEntry: vi.fn(),
  removeFromWaitlist: vi.fn(),
  sendWaitlistOfferMessage: vi.fn(),
}));

const judgeDay = (over: Partial<JudgeDayCapacity>): JudgeDayCapacity => ({
  judgeId: 'j1',
  judgeName: 'Judge One',
  showDate: '2026-10-10',
  capacity: 3,
  confirmedCount: 3,
  waitlistCount: 3,
  mailInReserved: 0,
  availableSpots: 0,
  classIds: ['c1', 'c2'],
  classNames: ['Novice A', 'Novice B'],
  ...over,
});

vi.mock('@/hooks/queries/useJudgeDayCapacity', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/queries/useJudgeDayCapacity')>()),
  useJudgeDayCapacity: () => ({
    ...state.capacityOver,
    isKnown: true,
    judgeDays: [
      judgeDay({}),
      judgeDay({
        judgeId: 'j2',
        judgeName: 'Judge Two',
        capacity: 10,
        confirmedCount: 0,
        waitlistCount: 1,
        availableSpots: 10,
        classIds: ['c3'],
        classNames: ['Master'],
      }),
    ],
  }),
}));

// The show offers spots by hand, so the page recommends who to offer.
vi.mock('@/components/shows/waitListSettingsQuery', () => ({
  waitListSettingsQueryOptions: (showId: string) => ({
    queryKey: ['waitlist-settings', showId],
    queryFn: () =>
      state.settingsPending
        ? new Promise<never>(() => undefined)
        : Promise.resolve({
            config: {
              waitlistPaymentDeadlineHours: 24,
              entryCloseDate: '2026-09-01',
              entryCloseTime: null,
            },
            autoOffer: false,
            entryMethod: state.entryMethod,
            drawPeriod: { entryOpenDate: null, entryOpenTime: null },
          }),
  }),
}));

vi.mock('@/components/shows/RunDrawPanel', () => ({ RunDrawPanel: () => null }));
vi.mock('@/components/shows/drawState', () => ({
  drawStateKey: (showId: string) => ['draw-state', showId],
  readDrawState: async () => {
    if (state.drawReadFails) throw new Error('offline');
    return {
      waitingRequests: 0,
      run: state.drawRun ? { runAt: '2026-09-02T00:00:00Z' } : null,
    };
  },
}));

vi.mock('@/services/replication/ReplicatedWaitlistEntriesTable', () => ({
  replicatedWaitlistEntriesTable: {
    subscribe: (cb: () => void) => {
      state.replicaListeners.push(cb);
      return () => undefined;
    },
  },
}));
vi.mock('@/services/replication/ReplicatedEntriesTable', () => ({
  replicatedEntriesTable: { subscribe: () => () => undefined },
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: { subscribe: () => () => undefined },
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ hasRole: () => state.hasRole }),
}));

const viewWaitList = (judgeName: string) =>
  fireEvent.click(
    screen.getByRole('button', {
      name: new RegExp(`^Show who is waiting for ${judgeName},`),
    })
  );

describe('WaitlistManagementPage', () => {
  beforeEach(() => {
    state.hasRole = true;
    state.holdC3 = null;
    state.failNextRead = false;
    state.replicaListeners = [];
    state.capacityOver = {};
    state.settingsPending = false;
    state.entryMethod = 'first_received';
    state.drawRun = false;
    state.drawReadFails = false;
  });

  it('shows every waiting dog in the show, grouped by class, before any judge-day is chosen', async () => {
    render(<WaitlistManagementPage showId="show-1" />);
    expect(await screen.findByText('Bella')).toBeInTheDocument();
    expect(screen.getByText('Otherjudge')).toBeInTheDocument();
    expect(screen.getByText('Tera')).toBeInTheDocument();
  });

  it('sends a judge-day limit change to Entry limits, not an editor here (MYK9-3700)', async () => {
    render(<WaitlistManagementPage showId="show-1" />);

    const link = await screen.findByRole('link', { name: 'Change limits' });
    expect(link).toHaveAttribute(
      'href',
      '/shows/show-1?edit=true&editTab=limits&editFocus=judge-limits'
    );
    expect(screen.queryByLabelText(/daily capacity/i)).not.toBeInTheDocument();
  });

  it('says drawn order, not first come first served, once the draw has run (MYK9-3410)', async () => {
    state.entryMethod = 'random_draw';
    state.drawRun = true;
    render(<WaitlistManagementPage showId="show-1" />);

    expect(await screen.findAllByText(/In drawn order, then later requests/)).toHaveLength(3);
    expect(screen.queryByText(/first come, first served/)).not.toBeInTheDocument();
  });

  it('keeps the join-order wording on a draw show whose draw has not run', async () => {
    state.entryMethod = 'random_draw';
    render(<WaitlistManagementPage showId="show-1" />);

    expect(await screen.findAllByText(/first come, first served/)).toHaveLength(3);
  });

  it('claims no order while it cannot tell how the queue was ordered (MYK9-3410)', async () => {
    state.settingsPending = true;
    render(<WaitlistManagementPage showId="show-1" />);

    await screen.findByText('Otherjudge');
    expect(screen.queryByText(/first come|drawn order/i)).not.toBeInTheDocument();
  });

  it('claims no order on a draw show when the draw record cannot be read (MYK9-3410)', async () => {
    state.entryMethod = 'random_draw';
    state.drawReadFails = true;
    render(<WaitlistManagementPage showId="show-1" />);

    await screen.findByText('Otherjudge');
    expect(screen.queryByText(/first come|drawn order/i)).not.toBeInTheDocument();
  });

  // MYK9-1004: it used to open only the judge-day's FIRST class and show that class's (unlimited)
  // numbers under a Full 3/3 card.
  it('View Waitlist lists the dogs of every class of the judge-day, grouped, in join order', async () => {
    render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Otherjudge');

    viewWaitList('Judge One');

    await waitFor(() => expect(screen.queryByText('Otherjudge')).not.toBeInTheDocument());
    await screen.findByText('Tera');
    const headings = screen
      .getAllByRole('heading', { level: 3 })
      .map(h => h.textContent ?? '')
      .filter(t => /Novice/.test(t));
    expect(headings.map(h => h.replace(/\s+/g, ' ').trim())).toEqual(
      expect.arrayContaining([
        expect.stringContaining('Novice A'),
        expect.stringContaining('Novice B'),
      ])
    );
    // Join order within a class: Bella (#1) before Rexy (#2); Novice B's dog is there too.
    const text = document.body.textContent ?? '';
    expect(text.indexOf('Bella')).toBeGreaterThan(-1);
    expect(text.indexOf('Bella')).toBeLessThan(text.indexOf('Rexy'));
    expect(text.indexOf('Rexy')).toBeLessThan(text.indexOf('Tera'));
  });

  // MYK9-3148: the chosen day's details open far below the day cards; the heading must be
  // scrolled to and focused so the click visibly does something.
  describe('scrolling to the chosen day', () => {
    const original = Element.prototype.scrollIntoView;
    const scroll = vi.fn();
    beforeEach(() => {
      scroll.mockClear();
      Element.prototype.scrollIntoView = scroll;
    });
    afterEach(() => {
      Element.prototype.scrollIntoView = original;
    });
    const scrolledIds = () => scroll.mock.contexts.map(c => (c as HTMLElement).id);

    it('focuses and scrolls to the heading for the first and last day', async () => {
      render(<WaitlistManagementPage showId="show-1" />);
      await screen.findByText('Otherjudge');

      viewWaitList('Judge One');
      const heading = await screen.findByTestId('waitlist-selected-heading');
      expect(heading).toHaveTextContent('Judge One');
      await waitFor(() => expect(heading).toHaveFocus());
      expect(scroll.mock.contexts).toContain(heading);

      fireEvent.click(screen.getByRole('button', { name: 'Show every class' }));
      await screen.findByText('Otherjudge');
      scroll.mockClear();

      viewWaitList('Judge Two');
      const second = await screen.findByTestId('waitlist-selected-heading');
      expect(second).toHaveTextContent('Judge Two');
      await waitFor(() => expect(second).toHaveFocus());
      expect(scroll.mock.contexts).toContain(second);
    });

    it("returns to the chosen day's own card, and View Waitlist works again from there", async () => {
      render(<WaitlistManagementPage showId="show-1" />);
      await screen.findByText('Otherjudge');
      viewWaitList('Judge Two');
      const heading = await screen.findByTestId('waitlist-selected-heading');
      await waitFor(() => expect(heading).toHaveFocus());
      scroll.mockClear();

      fireEvent.click(screen.getByRole('button', { name: "Back to this day's card" }));
      expect(scrolledIds()).toEqual(['judge-day-card-j2-2026-10-10']);
      const viewButton = document.getElementById('judge-day-card-j2-2026-10-10-view');
      expect(viewButton).toHaveFocus();
      scroll.mockClear();

      // Same day again: still the selected day, but the tap scrolls back down.
      fireEvent.click(viewButton as HTMLElement);
      await waitFor(() => expect(heading).toHaveFocus());
      expect(scroll.mock.contexts).toContain(heading);
    });
  });

  it("shows the judge-day numbers, not a class's, under the stat cards", async () => {
    render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Otherjudge');
    viewWaitList('Judge One');

    const entryLimit = (await screen.findByText('Entry limit')).closest('div')!.parentElement!;
    expect(entryLimit).toHaveTextContent('3');
    expect(entryLimit).not.toHaveTextContent('∞');
    expect(screen.getByText('Spots taken').closest('div')!.parentElement).toHaveTextContent('3');
    expect(screen.getByTestId('available-online')).toHaveTextContent('0');
  });

  it("describes each judge-day button with that day's figures for a screen reader", async () => {
    render(<WaitlistManagementPage showId="show-1" />);
    const button = await screen.findByRole('button', {
      name: /^Show who is waiting for Judge One,/,
    });
    expect(button).toHaveAccessibleDescription(/3 of 3\s*· Full/);
  });

  it('has no show or class selector, heading or Refresh button inside the tab', async () => {
    render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Bella');
    expect(screen.queryByText('Select Show and Class')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByText('Waitlist Management')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /refresh/i })).not.toBeInTheDocument();
  });

  it('"Show every class" returns to the whole show', async () => {
    render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Otherjudge');
    viewWaitList('Judge One');
    await waitFor(() => expect(screen.queryByText('Otherjudge')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: 'Show every class' }));
    await waitFor(() => expect(screen.getByText('Otherjudge')).toBeInTheDocument());
  });

  it("names the next dog when the judge's day has room, with one main button", async () => {
    render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Otherjudge');
    const notices = await screen.findAllByTestId('waitlist-spot-notice');
    expect(notices.map(n => n.textContent)).toContain(
      '10 spots open. Next in line: Otherjudge (joined Mar 1)'
    );
    expect(screen.getAllByRole('button', { name: 'Offer spot to Otherjudge' })).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /offer spot$/i })).not.toBeInTheDocument();
  });

  it("names the judge's day, and offers no spot, when a class has room but the day is full", async () => {
    render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Bella');
    expect(
      await screen.findByText("Novice A has room, but Judge One's Saturday is full.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /offer spot to (bella|rexy|tera)/i })
    ).not.toBeInTheDocument();
  });

  it.each([
    ['offline (the query is parked)', { isPaused: true }],
    ['a failed re-read', { error: 'rpc down' }],
  ])(
    'recommends no dog and offers nothing from cached judge-day figures after %s',
    async (_name, over) => {
      state.capacityOver = over;
      render(<WaitlistManagementPage showId="show-1" />);
      await screen.findByText('Otherjudge');
      expect(screen.queryByText(/Next in line/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^offer spot to /i })).not.toBeInTheDocument();
    }
  );

  it('recommends no dog and shows no Offer while the automatic-offer setting is unread', async () => {
    state.settingsPending = true;
    render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Otherjudge');
    expect(screen.getAllByTestId('waitlist-spot-notice').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Next in line/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^offer spot to /i })).not.toBeInTheDocument();
  });

  it('skips a dog that already has an open offer and names the following dog', async () => {
    const { getWaitlistByClass, getWaitlistOffersByClass } =
      await import('@/services/database/waitlists');
    const original = vi.mocked(getWaitlistByClass).getMockImplementation()!;
    vi.mocked(getWaitlistByClass).mockImplementation(async (classId: string) =>
      classId === 'c3'
        ? {
            data: [
              h.entry('w4', 'c3', 'Master', 1, 'Otherjudge'),
              h.entry('w6', 'c3', 'Master', 2, 'Following'),
            ],
            error: null,
          }
        : original(classId)
    );
    // Otherjudge's dog (dog-w4) holds an open offer, so it is not the next to offer.
    vi.mocked(getWaitlistOffersByClass).mockImplementation(
      async (classId: string) =>
        ({
          data:
            classId === 'c3'
              ? [
                  {
                    ...h.entry('o1', 'c3', 'Master', 1, 'Otherjudge'),
                    dog_id: 'dog-w4',
                    status: 'offered',
                  },
                ]
              : [],
          error: null,
        }) as never
    );
    try {
      render(<WaitlistManagementPage showId="show-1" />);
      expect(await screen.findByText(/Next in line: Following/)).toBeInTheDocument();
      expect(screen.queryByText(/Next in line: Otherjudge/)).not.toBeInTheDocument();
    } finally {
      vi.mocked(getWaitlistByClass).mockImplementation(original);
      vi.mocked(getWaitlistOffersByClass).mockImplementation((async () => ({
        data: [],
        error: null,
      })) as never);
    }
  });

  it('narrows the queues through the shared ListFilterBar search', async () => {
    render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Bella');

    fireEvent.change(screen.getByPlaceholderText('Search by dog...'), {
      target: { value: 'tera' },
    });

    await waitFor(() => expect(screen.queryByText('Bella')).not.toBeInTheDocument());
    expect(screen.getByText('Tera')).toBeInTheDocument();
    expect(screen.getByText(/Showing 1 of 4 dogs./)).toBeInTheDocument();
  });

  // MYK9-3185: the settings form lives once, on Edit show; the tab links to it for its own show.
  it('links Waitlist Settings to the show Edit panel instead of repeating the form', async () => {
    render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Bella');
    const link = screen.getByRole('link', {
      name: 'Waitlist settings',
    });
    expect(link).toHaveAttribute('href', '/shows/show-1?edit=true&editTab=waitlist');
    expect(screen.queryByTestId('waitlist-settings-card')).not.toBeInTheDocument();
  });

  it('is closed to a user without a secretary role', () => {
    state.hasRole = false;
    render(<WaitlistManagementPage showId="show-1" />);
    expect(screen.getByText('Access Restricted')).toBeInTheDocument();
  });

  // Codex P2: switching judge-days kept the previous day's dogs on screen, actionable, until the
  // new read finished (or forever if it failed).
  it("drops the previous judge-day's dogs while the next judge-day is still loading", async () => {
    render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Otherjudge');
    viewWaitList('Judge One');
    await waitFor(() => expect(screen.queryByText('Otherjudge')).not.toBeInTheDocument());
    expect(await screen.findByText('Bella')).toBeInTheDocument();

    state.holdC3 = { resolve: () => undefined };
    viewWaitList('Judge Two');

    await waitFor(() =>
      expect(screen.getByText('Waitlist for Judge Two,', { exact: false })).toBeInTheDocument()
    );
    expect(screen.queryByText('Bella')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /offer spot|remove/i })).not.toBeInTheDocument();

    state.holdC3!.resolve();
    expect(await screen.findByText('Otherjudge')).toBeInTheDocument();
  });

  it('shows a failed read with a Try again that recovers', async () => {
    state.failNextRead = true;
    render(<WaitlistManagementPage showId="show-1" />);
    expect(
      await screen.findByText("We couldn't load the waitlist. Try again.")
    ).toBeInTheDocument();
    expect(screen.queryByText('Bella')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Bella')).toBeInTheDocument();
  });

  it('re-reads the queues when the replica reports a change', async () => {
    const { getWaitlistByClass } = await import('@/services/database/waitlists');
    render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Bella');
    const before = vi.mocked(getWaitlistByClass).mock.calls.length;

    state.replicaListeners.forEach(cb => cb());

    await waitFor(() =>
      expect(vi.mocked(getWaitlistByClass).mock.calls.length).toBeGreaterThan(before)
    );
  });

  // Codex round 2: a mounted tab handed another show kept the old show's rows, actionable.
  it("hides the old show's rows at once when the show changes, and while the new read fails", async () => {
    const { getClassesWithWaitlistCounts } = await import('@/services/database/waitlists');
    const { rerender } = render(<WaitlistManagementPage showId="show-1" />);
    expect(await screen.findByText('Bella')).toBeInTheDocument();

    vi.mocked(getClassesWithWaitlistCounts).mockReturnValueOnce(new Promise(() => undefined));
    rerender(<WaitlistManagementPage showId="show-2" />);
    expect(screen.queryByText('Bella')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /offer spot|remove/i })).not.toBeInTheDocument();

    vi.mocked(getClassesWithWaitlistCounts).mockResolvedValueOnce({
      data: [],
      error: new Error('down'),
    } as never);
    rerender(<WaitlistManagementPage showId="show-3" />);
    expect(
      await screen.findByText("We couldn't load this show's classes. Try again.")
    ).toBeInTheDocument();
    expect(screen.queryByText('Bella')).not.toBeInTheDocument();
  });

  it('re-reads the judge-day capacity cards when the replica reports a change', async () => {
    const { judgeDayCapacityKey } = await import('@/hooks/queries/useJudgeDayCapacity');
    const queryClient = createTestQueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
    render(<WaitlistManagementPage showId="show-1" />, { queryClient });
    await screen.findByText('Bella');

    state.replicaListeners.forEach(cb => cb());

    await waitFor(() =>
      expect(invalidate).toHaveBeenCalledWith({ queryKey: judgeDayCapacityKey('show-1') })
    );
  });

  // Codex round 3: a failed removal's message must not outlive "Try again" or the show.
  async function failARemoval() {
    const { removeFromWaitlist } = await import('@/services/database/waitlists');
    vi.mocked(removeFromWaitlist).mockResolvedValueOnce({
      data: null,
      error: new Error('nope'),
    } as never);
    const view = render(<WaitlistManagementPage showId="show-1" />);
    await screen.findByText('Bella');
    await pickFromRowMenu('Bella', 'Remove from waitlist');
    const dialog = await screen.findByRole('alertdialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /^remove$/i }));
    expect(
      await screen.findByText(/We couldn't remove this dog from the waitlist/)
    ).toBeInTheDocument();
    return view;
  }

  it('Try again clears a failed removal message', async () => {
    await failARemoval();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() =>
      expect(
        screen.queryByText(/We couldn't remove this dog from the waitlist/)
      ).not.toBeInTheDocument()
    );
  });

  it('a failed removal message does not follow the tab to another show', async () => {
    const { rerender } = await failARemoval();
    rerender(<WaitlistManagementPage showId="show-2" />);
    expect(
      screen.queryByText(/We couldn't remove this dog from the waitlist/)
    ).not.toBeInTheDocument();
  });

  it('tells apart same-named classes in different trials by trial name and date', async () => {
    const { getClassesWithWaitlistCounts } = await import('@/services/database/waitlists');
    vi.mocked(getClassesWithWaitlistCounts).mockResolvedValueOnce({
      data: [
        h.cls('c1', 'Novice A', '1', 2, 2),
        {
          ...h.cls('c4', 'Novice A', '1', 1, 0),
          trial_id: 't2',
          trial: { id: 't2', name: 'Trial 2', date: '2026-10-11' },
        },
      ],
      error: null,
    } as never);
    render(<WaitlistManagementPage showId="show-1" />);
    const card = async (trial: RegExp) => (await screen.findByText(trial)).parentElement!;
    expect(await card(/· Trial 1$/)).toHaveTextContent('Sat, Oct 10');
    expect(await card(/· Trial 2$/)).toHaveTextContent('Sun, Oct 11');
  });

  // docs/INTENT.md: 44px floor; Button `sm` (32px) is for dense grids and never for a primary or
  // destructive action or the only route to one.
  it('keeps every action on the 44px touch floor', async () => {
    state.failNextRead = true;
    render(<WaitlistManagementPage showId="show-1" />);
    const tryAgain = await screen.findByRole('button', { name: 'Try again' });
    fireEvent.click(tryAgain);
    await screen.findByText('Bella');
    viewWaitList('Judge One');
    const showEvery = await screen.findByRole('button', { name: 'Show every class' });

    const rowActions = await screen.findAllByRole('button', {
      name: /^(offer spot to|more for) /i,
    });
    expect(rowActions.length).toBeGreaterThan(0);
    for (const button of [tryAgain, showEvery, ...rowActions]) {
      expect(button.className).toContain('h-11');
      expect(button.className).not.toContain('h-8');
    }
  });

  // MYK9-3147: the page hands the card the show's entry window and the show's zone.
  describe('entry access wiring', () => {
    const readTrials = (ready: boolean) =>
      useTrialStore.setState({
        trials: ready
          ? ([
              { id: 't1', showId: 'show-1', trialDate: '2026-10-10', timezone: 'America/Chicago' },
            ] as never)
          : [],
        trialsReadStatus: ready ? 'ready' : 'loading',
      });

    it('reads the settings window in the show zone and leads with the closed moment', async () => {
      // Before the judge-day (Oct 10) and after the settings' close day (Sep 1), so the window
      // decides, and a Chicago close prints CDT: a dropped zone would print EDT.
      vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-01T15:00:00Z') });
      try {
        readTrials(true);
        render(<WaitlistManagementPage showId="show-1" />);
        await screen.findByText('Otherjudge');
        viewWaitList('Judge One');
        expect(await screen.findByText('Online entries closed')).toBeInTheDocument();
        expect(screen.getByTestId('available-online')).toHaveTextContent(
          'Entries closed Sep 1 at 11:59 PM CDT.'
        );
      } finally {
        vi.useRealTimers();
      }
    });

    it('claims nothing while the show zone is unread', async () => {
      readTrials(false);
      render(<WaitlistManagementPage showId="show-1" />);
      await screen.findByText('Otherjudge');
      viewWaitList('Judge One');
      expect(await screen.findByText('Unused spots')).toBeInTheDocument();
      expect(screen.queryByText('This day has passed')).not.toBeInTheDocument();
    });
  });
});
