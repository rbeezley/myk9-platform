import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fromPartial } from '@total-typescript/shoehorn';
import { render } from '@/test/utils/testUtils';
import { EntryStatus, PaymentStatus } from '@/types/show-registration-types';
import { groupEntriesByOrder } from '@/pages/MyEntriesPage/modules/groupEntriesByOrder';
import type { EntryClass, MyEntry } from '@/pages/MyEntriesPage/modules/my-entries-types';
import { withFixtureKind } from '@/test/fixtures/entryClassKind';

const mocks = vi.hoisted(() => ({
  data: {} as Record<string, unknown>,
  judges: {} as Record<string, string>,
  revealed: null as unknown,
  dialogs: {} as Record<string, unknown>,
  dayRow: 'a',
}));

vi.mock('@/pages/MyEntriesPage/modules/useMyShowsEntries', async () => {
  const { useRefreshOnReturn } = await import('@/hooks/useRefreshOnReturn');
  return {
    useMyShowsEntries: (changeKey?: string) => {
      useRefreshOnReturn(mocks.data.refreshEntries as () => Promise<void>, true, false, changeKey);
      return mocks.data;
    },
  };
});
vi.mock('@/pages/MyEntriesPage/modules/useMyShowJudges', () => ({
  useMyShowJudges: () => mocks.judges,
}));
vi.mock('@/hooks/useEntriesPersonId', () => ({ useEntriesPersonId: () => 'person-1' }));
vi.mock('@/hooks/useDogStoreCompat', () => ({ useDogStoreCompat: () => ({ dogs: [] }) }));
vi.mock('@/hooks/queries/useSelfCheckinEnabled', () => ({ useSelfCheckinMap: () => ({}) }));
vi.mock('@/features/at-show/usePaperClaims', () => ({
  usePaperClaims: () => ({ paperClassIds: new Set<string>() }),
}));
vi.mock('@/pages/MyEntriesPage/modules/MyEntriesDialogs', () => ({
  MyEntriesDialogGroup: (props: Record<string, unknown>) => {
    mocks.revealed = props.resultRevealModel;
    // What is open, without the handlers.
    mocks.dialogs = Object.fromEntries(
      Object.entries(props).filter(([key]) => /Dialog$/.test(key))
    );
    return null;
  },
}));

import {
  buildSubmittedEntryProjection,
  toSubmittedEntryProjectionRow,
} from '@/features/exhibitor-entry/submittedEntryProjection';
import { queryKeys } from '@/lib/queryClient';
import { MY_SHOWS_LIST_HEADING_ID } from '@/pages/MyEntriesPage/modules/dogCardAnchor';
import { ShowDogEntries } from './ShowDogEntries';
import { useShowDogData } from './useShowDogData';

const SATURDAY = new Date('2030-10-26T00:00:00');

function makeClass(id: string, overrides: Partial<EntryClass> = {}): EntryClass {
  return withFixtureKind({
    id,
    entryStatus: EntryStatus.ACCEPTED,
    classId: `class-${id}`,
    name: `Class ${id}`,
    number: '101',
    fee: 25,
    status: 'entered',
    trialDate: SATURDAY,
    trialNumber: '1',
    trialTimezone: 'America/Chicago',
    paymentStatus: PaymentStatus.PAID_ONLINE,
    paymentMethod: 'online',
    ...overrides,
  } as EntryClass);
}

function makeEntry(
  id: string,
  dogName: string,
  classes: EntryClass[],
  overrides: Partial<MyEntry> = {}
): MyEntry {
  return fromPartial<MyEntry>({
    id,
    registrationId: `r-${id}`,
    showId: 'show-1',
    showName: 'Heartland Classic',
    showDate: SATURDAY,
    showEndDate: SATURDAY,
    location: { venue: 'Expo Hall', city: 'Tulsa', state: 'OK' },
    dogName,
    dogId: `dog-${dogName}`,
    armband: '10',
    classes,
    dogs: [],
    totalFee: 25,
    entryStatus: EntryStatus.ACCEPTED,
    paymentStatus: PaymentStatus.PAID_ONLINE,
    submittedAt: new Date('2030-09-01'),
    lastUpdated: new Date('2030-09-02'),
    ...overrides,
  });
}

function setData(entries: MyEntry[], overrides: Record<string, unknown> = {}) {
  mocks.data = {
    entries: groupEntriesByOrder(entries, new Date('2030-10-01')),
    source: 'confirmed',
    isCurrentRead: true,
    isLoading: false,
    isError: false,
    refreshing: false,
    refreshEntries: vi.fn(),
    updateEntryCheckIn: vi.fn(),
    ...overrides,
  };
}

function renderDogs(movedUpFrom: ReadonlyMap<string, string> = new Map()) {
  return render(dogsView(movedUpFrom));
}

function dogsView(movedUpFrom: ReadonlyMap<string, string>, pageRevision = 'first') {
  return (
    <ShowDogEntries
      showId="show-1"
      byDay={renderActions => (
        <>
          <p>day view</p>
          {renderActions(mocks.dayRow)}
        </>
      )}
      movedUpFromByEntryId={movedUpFrom}
      pageRevision={pageRevision}
    />
  );
}

const card = (dogName: string) => screen.getByRole('region', { name: `${dogName}'s entries` });

describe('ShowDogEntries', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2030-10-01T12:00:00Z'));
    localStorage.clear();
    mocks.judges = {};
    mocks.revealed = null;
    mocks.dayRow = 'a';
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  it('groups classes under each dog, with the dog page link and armband', () => {
    setData([
      makeEntry('e1', 'Maggie', [makeClass('a')]),
      makeEntry('e2', 'Daisy', [makeClass('b')], { armband: '11' }),
      makeEntry('other', 'Rex', [makeClass('z')], { showId: 'show-2' }),
    ]);
    renderDogs();

    expect(within(card('Maggie')).getByRole('link', { name: 'Maggie' })).toHaveAttribute(
      'href',
      '/dogs/dog-Maggie'
    );
    expect(within(card('Maggie')).getByText('Class a')).toBeInTheDocument();
    expect(within(card('Maggie')).queryByText('Class b')).not.toBeInTheDocument();
    expect(within(card('Daisy')).getByText('11')).toBeInTheDocument();
    expect(screen.queryByText('Rex')).not.toBeInTheDocument();
  });

  it('offers a By day row the same actions as its By dog row', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    setData([makeEntry('e1', 'Maggie', [makeClass('a')])]);
    renderDogs();

    await user.click(screen.getByRole('button', { name: /^Class a, Maggie.*open actions$/ }));
    const names = () =>
      within(screen.getByRole('dialog'))
        .getAllByRole('button')
        .map(button => button.getAttribute('aria-label') ?? button.textContent);
    const byDog = names();
    await user.keyboard('{Escape}');

    await user.click(screen.getByRole('button', { name: 'By day' }));
    expect(screen.getByText('day view')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /^Class a, Maggie.*open actions$/ }));
    expect(names()).toEqual(byDog);
    expect(byDog).toContain('Payment and receipt');
  });

  it.each(['By dog', 'By day'])('checks in the class and dog of the row tapped, %s', async view => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    vi.setSystemTime(new Date('2030-10-26T12:00:00Z'));
    mocks.dayRow = 'b';
    const updateEntryCheckIn = vi.fn().mockResolvedValue(undefined);
    setData(
      [makeEntry('e1', 'Maggie', [makeClass('a')]), makeEntry('e2', 'Daisy', [makeClass('b')])],
      { updateEntryCheckIn }
    );
    renderDogs();

    await user.click(screen.getByRole('button', { name: view }));
    await user.click(screen.getByRole('button', { name: /^Check in Daisy for Class b, / }));
    expect(updateEntryCheckIn).toHaveBeenCalledTimes(1);
    expect(updateEntryCheckIn).toHaveBeenCalledWith('e2', 'b', 'checked-in');
  });

  it.each(['By dog', 'By day'])('opens the result card of the row tapped, %s', async view => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    mocks.dayRow = 'b';
    const scored = {
      isScored: true,
      resultStatus: 'qualified',
      searchTimeSeconds: 38.5,
      resultsReleasedAt: '2030-10-01T00:00:00Z',
    } as Partial<EntryClass>;
    setData([
      makeEntry('e1', 'Maggie', [makeClass('a', scored)]),
      makeEntry('e2', 'Daisy', [makeClass('b', scored)]),
    ]);
    renderDogs();

    await user.click(screen.getByRole('button', { name: view }));
    const scope = view === 'By dog' ? within(card('Daisy')) : screen;
    await user.click(scope.getByRole('button', { name: /result/i }));
    expect(mocks.revealed).toMatchObject({ dogName: 'Daisy' });
  });

  it('wires every sheet item to the same thing from By day as from By dog', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    vi.setSystemTime(new Date('2030-10-26T12:00:00Z'));
    setData([makeEntry('e1', 'Maggie', [makeClass('a', { checkInStatus: 'checked-in' })])]);

    const open = () =>
      user.click(screen.getByRole('button', { name: /^Class a, Maggie.*open actions$/ }));
    const itemsOf = () =>
      within(screen.getByRole('dialog'))
        .getAllByRole('button')
        .map(button => button.getAttribute('aria-label') ?? button.textContent ?? '')
        .filter(name => !/close/i.test(name));
    const outcomes = async (view: string) => {
      localStorage.clear();
      const first = renderDogs();
      await user.click(screen.getByRole('button', { name: view }));
      await open();
      const items = itemsOf();
      first.unmount();
      const seen: Record<string, unknown> = {};
      for (const item of items) {
        const each = renderDogs();
        await user.click(screen.getByRole('button', { name: view }));
        await open();
        await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: item }));
        await vi.waitFor(() => expect(screen.queryByText(/^Loading/)).not.toBeInTheDocument());
        seen[item] = {
          dialogs: mocks.dialogs,
          onScreen: screen.queryByRole('dialog')?.textContent ?? null,
        };
        each.unmount();
      }
      return seen;
    };

    const byDog = await outcomes('By dog');
    expect(Object.keys(byDog).length).toBe(4);
    expect(await outcomes('By day')).toEqual(byDog);
    // Each item did something of its own.
    expect(new Set(Object.values(byDog).map(v => JSON.stringify(v))).size).toBe(
      Object.keys(byDog).length
    );
  });

  it.each(['By dog', 'By day'])('reads again from the retry button, %s', async view => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const refreshEntries = vi.fn().mockResolvedValue(undefined);
    setData([makeEntry('e1', 'Maggie', [makeClass('a')])], { isError: true, refreshEntries });
    renderDogs();

    await user.click(screen.getByRole('button', { name: view }));
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(refreshEntries).toHaveBeenCalledTimes(1);
  });

  it('keeps the schedule and offers a retry under By day when the account read fails', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    setData([], { isError: true });
    renderDogs();

    await user.click(screen.getByRole('button', { name: 'By day' }));
    expect(screen.getByText('day view')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
  });

  it('has somewhere for focus to land after the last class is left', () => {
    setData([makeEntry('e1', 'Maggie', [makeClass('a')])]);
    renderDogs();

    const fallback = document.getElementById(MY_SHOWS_LIST_HEADING_ID)!;
    fallback.focus();
    expect(fallback).toHaveFocus();
  });

  it('leaves a moved class out of the By day actions too', async () => {
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    setData([
      makeEntry('e1', 'Maggie', [
        makeClass('a', { status: 'moved', entryStatusKind: 'moved' }),
        makeClass('new'),
      ]),
    ]);
    renderDogs();

    await user.click(screen.getByRole('button', { name: 'By day' }));
    expect(screen.queryByRole('button', { name: /open actions$/ })).not.toBeInTheDocument();
  });

  it('drops the old row of a moved dog, as the tab badge does', () => {
    setData([
      makeEntry('e1', 'Maggie', [
        makeClass('old', { status: 'moved', entryStatusKind: 'moved' }),
        makeClass('new'),
      ]),
    ]);
    renderDogs(new Map([['new', 'Class old']]));

    expect(screen.queryByRole('button', { name: /^Class old/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /^Class new/ })).toBeInTheDocument();
    expect(screen.getByText('Class changed from Class old')).toBeInTheDocument();
  });

  it('marks the one class still waiting on the secretary for an otherwise accepted dog', () => {
    setData([
      makeEntry('e1', 'Maggie', [makeClass('a')]),
      makeEntry('e2', 'Maggie', [makeClass('b', { entryStatus: EntryStatus.PENDING })], {
        entryStatus: EntryStatus.PENDING,
      }),
    ]);
    renderDogs();

    const rows = within(card('Maggie')).getAllByRole('listitem');
    const rowFor = (name: string) => rows.find(row => within(row).queryByText(name))!;
    expect(within(rowFor('Class b')).getByText('Pending review')).toBeInTheDocument();
    expect(within(rowFor('Class a')).queryByText('Pending review')).not.toBeInTheDocument();
  });

  it('keeps an unreleased result preliminary and claims no placement', () => {
    setData([
      makeEntry('e1', 'Maggie', [
        makeClass('a', {
          isScored: true,
          resultStatus: 'qualified',
          searchTimeSeconds: 38.5,
          finalPlacement: 1,
          classScoredCount: 4,
        }),
      ]),
    ]);
    renderDogs();

    expect(screen.getByText('preliminary')).toBeInTheDocument();
    expect(screen.queryByText(/1st/)).not.toBeInTheDocument();
  });

  it('words an unset judge plainly', () => {
    mocks.judges = { 'class-a': 'TBD' };
    setData([makeEntry('e1', 'Maggie', [makeClass('a')])]);
    renderDogs();

    expect(screen.getByText(/Judge to be announced/)).toBeInTheDocument();
  });

  it('keeps cached rows and offers a retry when the refresh fails', () => {
    setData([makeEntry('e1', 'Maggie', [makeClass('a')])], { isError: true });
    renderDogs();

    expect(screen.getByRole('button', { name: /try again/i })).toBeInTheDocument();
    expect(card('Maggie')).toBeInTheDocument();
  });

  it('warns about fees still unpaid after the show', () => {
    vi.setSystemTime(new Date('2030-11-05T12:00:00Z'));
    setData([
      makeEntry(
        'e1',
        'Maggie',
        [makeClass('a', { paymentStatus: PaymentStatus.PENDING, paymentMethod: 'online' })],
        { paymentStatus: PaymentStatus.PENDING }
      ),
    ]);
    renderDogs();

    expect(screen.getByText(/outstanding balance\./)).toBeInTheDocument();
  });

  it('lists as many classes as the tab badge counts, with a withdrawn and a moved row', () => {
    const listed: Array<[string, string, Partial<EntryClass>]> = [
      ['a', 'Maggie', {}],
      ['b', 'Maggie', { status: 'withdrawn', entryStatusKind: 'withdrawn' }],
      ['c', 'Maggie', { status: 'moved', entryStatusKind: 'moved' }],
      ['d', 'Maggie', {}],
      ['e', 'Daisy', {}],
    ];
    const statusOf = { b: 'withdrawn', c: 'moved' } as Record<string, string>;
    const badge = buildSubmittedEntryProjection({
      rows: listed.flatMap(([id, dogName]) => {
        const row = toSubmittedEntryProjectionRow({
          id,
          show_id: 'show-1',
          dog_id: `dog-${dogName}`,
          class_id: `class-${id}`,
          entry_status: statusOf[id] ?? 'confirmed',
          payment_status: 'paid',
        });
        return row ? [row] : [];
      }),
      ownedDogIds: new Set(['dog-Maggie', 'dog-Daisy']),
      state: 'ready',
    }).historyCount;
    setData(
      listed.map(([id, dogName, overrides]) => makeEntry(id, dogName, [makeClass(id, overrides)]))
    );
    renderDogs();

    expect(badge).toBe(4);
    expect(screen.getAllByRole('button', { name: /open actions/ })).toHaveLength(badge);
  });

  it('says a withheld result is awaited, without showing it', () => {
    setData([makeEntry('e1', 'Maggie', [makeClass('a', { isScored: true })])]);
    renderDogs();

    expect(screen.getByText('Awaiting results')).toBeInTheDocument();
    expect(screen.queryByText(/Qualified/)).not.toBeInTheDocument();
  });

  it("reads again when the page's entries change, one read at a time", async () => {
    let finish = () => {};
    const refreshEntries = vi.fn(() => new Promise<void>(resolve => (finish = resolve)));
    setData([makeEntry('e1', 'Maggie', [makeClass('a')])], { refreshEntries });
    const { rerender } = renderDogs();
    expect(refreshEntries).not.toHaveBeenCalled();

    rerender(dogsView(new Map(), 'second'));
    rerender(dogsView(new Map(), 'third'));
    expect(refreshEntries).toHaveBeenCalledTimes(1);

    finish();
    await vi.waitFor(() => expect(refreshEntries).toHaveBeenCalledTimes(2));
  });

  it("re-reads the page's own entries when these change, as after a pull", () => {
    const client = new QueryClient();
    const invalidate = vi.spyOn(client, 'invalidateQueries');
    const view = () => (
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>
    );
    function Probe() {
      useShowDogData('show-1', 'first');
      return null;
    }
    setData([makeEntry('e1', 'Maggie', [makeClass('a')])]);
    const { rerender } = render(view());
    expect(invalidate).not.toHaveBeenCalled();

    setData([]);
    rerender(view());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: queryKeys.showEntries('show-1') });
  });

  it('does not send a pending entry to check in', () => {
    vi.setSystemTime(new Date('2030-10-26T12:00:00Z'));
    localStorage.setItem('myk9.showEntriesView.show-1', 'dog');
    setData([
      makeEntry('e1', 'Maggie', [makeClass('a', { entryStatus: EntryStatus.PENDING })], {
        entryStatus: EntryStatus.PENDING,
      }),
    ]);
    renderDogs();

    const row = within(card('Maggie')).getByRole('listitem');
    expect(within(row).getByText('Pending review')).toBeInTheDocument();
    expect(within(row).queryByText(/check in with/i)).not.toBeInTheDocument();
  });

  it('says a wait-listed class is wait-listed, and does not send it to check in', () => {
    vi.setSystemTime(new Date('2030-10-26T12:00:00Z'));
    localStorage.setItem('myk9.showEntriesView.show-1', 'dog');
    setData([
      makeEntry('e1', 'Maggie', [
        makeClass('a', { entryStatus: EntryStatus.WAITLIST, entryStatusKind: 'waitlist' }),
      ]),
    ]);
    renderDogs();

    const row = within(card('Maggie')).getByRole('listitem');
    expect(within(row).getByText('Waitlisted')).toBeInTheDocument();
    expect(within(row).queryByText(/check in with/i)).not.toBeInTheDocument();
  });

  it('leads with the Today panel on a trial day, with one check-in button, not two', () => {
    vi.setSystemTime(new Date('2030-10-26T12:00:00Z'));
    localStorage.setItem('myk9.showEntriesView.show-1', 'dog');
    setData([makeEntry('e1', 'Maggie', [makeClass('a', { startTime: '09:00:00' })])]);
    renderDogs();

    expect(screen.getByRole('heading', { name: 'Today' })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: /Check in Maggie .* today/ })).toHaveLength(1);
  });

  it('falls back to My Shows when there is nothing to list', () => {
    setData([]);
    renderDogs();

    expect(screen.getByRole('link', { name: 'Open My Shows' })).toHaveAttribute(
      'href',
      '/exhibitor/entries'
    );
  });
});
