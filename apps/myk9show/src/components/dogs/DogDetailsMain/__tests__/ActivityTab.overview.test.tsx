import { render, screen } from '@/test/utils/testUtils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Dog } from '@/types/dog-types';
import ActivityTab from '../ActivityTab';

const useEntriesByDogQueryMock = vi.hoisted(() => vi.fn());
const manualResults = vi.hoisted(() => ({ data: [] as unknown[] }));

vi.mock('@/hooks/queries/useManualResultsDatabase', () => ({
  useManualResultsQuery: () => ({ data: manualResults.data, isLoading: false }),
}));

vi.mock('@/hooks/queries/useEntriesDatabase', () => ({
  useEntriesByDogQuery: useEntriesByDogQueryMock,
}));
vi.mock('@/hooks/queries/useRegistrationsDatabase', () => ({
  useRailRegistrationsQuery: () => ({
    data: { registrations: [], offline: false },
    isError: false,
  }),
}));

const dog = { id: 'dog-1', callName: 'Scout', breed: 'Labrador Retriever' } as Dog;
const actions = { onAddPhoto: vi.fn(), findShowHref: '/shows?dogId=dog-1' };

const read = (rows: unknown[], extra: Record<string, unknown> = {}) =>
  useEntriesByDogQueryMock.mockReturnValue({
    data: { rows, verified: true, resultsVerified: true },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
    ...extra,
  });

const view = (over: Partial<Dog> = {}) =>
  render(
    <ActivityTab
      dog={{ ...dog, ...over }}
      dogId="dog-1"
      dogName="Scout"
      role="exhibitor"
      ownEntry
      welcomeActions={actions}
    />
  );

const entry = (id: string, showId: string, date: string, className: string) => ({
  id,
  entry_status: 'confirmed',
  show: { id: showId, name: `Show ${showId}`, start_date: date },
  class: { id, name: className },
});

describe('dog Overview states', () => {
  beforeEach(() => {
    useEntriesByDogQueryMock.mockReset();
    manualResults.data = [];
  });

  it('is not the welcome for a dog with hand-added results (MYK9-3910)', () => {
    read([]);
    manualResults.data = [{ id: 'm1' }];
    render(
      <ActivityTab
        dog={dog}
        dogId="dog-1"
        dogName="Scout"
        role="exhibitor"
        ownEntry
        welcomeActions={actions}
      >
        <p>statistics here</p>
      </ActivityTab>
    );
    expect(screen.getByText('statistics here')).toBeInTheDocument();
  });

  it('groups the next show into one card that lands on it in My Shows', () => {
    read([
      entry('1', 'a', '2099-01-23', 'Container Advanced'),
      entry('2', 'a', '2099-01-23', 'Interior Advanced'),
      entry('3', 'b', '2099-03-01', 'Exterior Novice'),
    ]);
    view();
    expect(screen.getByText('Container Advanced, Interior Advanced')).toBeInTheDocument();
    expect(screen.queryByText('Exterior Novice')).toBeNull();
    expect(screen.getByText('1 more upcoming show under All shows.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View entry' })).toHaveAttribute(
      'href',
      '/exhibitor/entries?show=a'
    );
  });

  it('says a class that repeats every day once, with the range', () => {
    read(
      ['23', '24', '25', '26', '27'].map(day =>
        entry(day, 'a', `2099-12-${day}`, 'Container Novice A')
      )
    );
    view();
    expect(screen.getByText('Container Novice A, Dec 23 to 27')).toBeInTheDocument();
  });

  it('gives each day its own line when the classes differ between days', () => {
    read([
      entry('1', 'a', '2099-01-23', 'Container'),
      entry('2', 'a', '2099-01-24', 'Interior'),
      entry('3', 'a', '2099-01-24', 'Exterior'),
    ]);
    view();
    expect(screen.getByText('Jan 23: Container')).toBeInTheDocument();
    expect(screen.getByText('Jan 24: Interior, Exterior')).toBeInTheDocument();
  });

  it('still names the day of each class when their statuses differ', () => {
    read([
      entry('1', 'a', '2099-01-23', 'Container'),
      { ...entry('2', 'a', '2099-01-24', 'Container'), entry_status: 'waitlist' },
    ]);
    view();
    const lines = screen.getAllByRole('listitem').map(item => item.textContent);
    expect(lines[0]).toMatch(/^Jan 23 Container: /);
    expect(lines[1]).toMatch(/^Jan 24 Container: /);
  });

  it('welcomes a dog only after a verified read with no entries at all', () => {
    read([]);
    view();
    expect(screen.getByRole('heading', { name: 'Welcome, Scout!' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Add a photo/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse upcoming shows' })).toHaveAttribute(
      'href',
      '/shows?dogId=dog-1'
    );
  });

  it('does not welcome a co-owner, who may not be able to read the entries', () => {
    read([]);
    render(
      <ActivityTab
        dog={dog}
        dogId="dog-1"
        dogName="Scout"
        role="exhibitor"
        welcomeActions={actions}
      />
    );
    expect(screen.queryByRole('heading', { name: /Welcome/ })).toBeNull();
  });

  it('never tells a co-owner an empty read means no entries', () => {
    read([]);
    render(<ActivityTab dog={dog} dogId="dog-1" dogName="Scout" role="exhibitor" coOwner />);
    expect(screen.queryByText(/No upcoming entries/)).toBeNull();
    expect(screen.queryByRole('link', { name: 'Find a show' })).toBeNull();
    expect(screen.getByText(/As a co-owner, you may not see every entry/)).toBeInTheDocument();
  });

  it('does not present the entries a co-owner handles as the whole list', () => {
    read([entry('1', 'a', '2099-01-23', 'Container'), entry('2', 'b', '2099-03-01', 'Exterior')]);
    render(<ActivityTab dog={dog} dogId="dog-1" dogName="Scout" role="exhibitor" coOwner />);
    expect(screen.queryByText(/more upcoming show/)).toBeNull();
    expect(screen.getByText(/As a co-owner, you may not see every entry/)).toBeInTheDocument();
  });

  it('keeps the rest of the address when linking to the Shows section', () => {
    read([entry('1', 'a', '2099-01-23', 'Container')]);
    render(<ActivityTab dog={dog} dogId="dog-1" dogName="Scout" role="exhibitor" />, {
      initialRoute: '/dogs/dog-1?q=sco',
    });
    expect(screen.getByRole('link', { name: 'All shows' })).toHaveAttribute(
      'href',
      '/dogs/dog-1?q=sco&section=shows'
    );
  });

  it.each([
    ['offline', { data: { rows: [], verified: false } }],
    ['failed', { data: undefined, isError: true }],
    ['loading', { data: undefined, isLoading: true }],
  ])('never welcomes on a %s read', (_label, extra) => {
    read([], extra);
    view();
    expect(screen.queryByRole('heading', { name: /Welcome/ })).toBeNull();
  });

  it('does not welcome a dog whose only entry was withdrawn', () => {
    read([{ ...entry('1', 'a', '2020-01-01', 'Container'), entry_status: 'withdrawn' }]);
    view();
    expect(screen.queryByRole('heading', { name: /Welcome/ })).toBeNull();
  });

  it('keeps history for a retired dog without prompting for a next show', () => {
    read([]);
    view({ status: 'retired' });
    expect(screen.getByText(/Scout is retired/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Next show' })).toBeNull();
    expect(screen.queryByRole('heading', { name: /Welcome/ })).toBeNull();
  });

  it('reads as a memorial, with its date, for a dog that has died', () => {
    read([]);
    view({ status: 'deceased', deceasedDate: '2026-03-05' });
    expect(screen.getByRole('heading', { name: 'In memory of Scout' })).toBeInTheDocument();
    expect(screen.getByText(/Passed away .*2026/)).toBeInTheDocument();
  });
});
