/**
 * MYK9-2647: the owner picker searches people as the secretary types, lists them "Last, First"
 * sorted by last name, never renders the whole directory, and says so when the list may be
 * incomplete (offline, or the server could not be asked).
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { onlineManager } from '@tanstack/react-query';
import { render } from '@/test/utils/testUtils';
import { useUserStore } from '@/store/userStore';
import type { User } from '@/types/user-types';
import { PERSON_LIST_MAY_BE_INCOMPLETE, PERSON_SEARCH_FAILED, PersonPicker } from './PersonPicker';

const search = vi.hoisted(() => ({ searchUsers: vi.fn() }));
vi.mock('@/services/database/users', () => ({ searchUsers: search.searchUsers }));

const person = (id: string, firstName: string, lastName: string, extra: Partial<User> = {}): User =>
  ({ id, firstName, lastName, ...extra }) as User;

function seedPeople(people: User[], directoryIncomplete = false) {
  useUserStore.setState({ people, users: people, isLoading: false, directoryIncomplete });
}

function Harness({ initial = '' }: { initial?: string }) {
  const [value, setValue] = React.useState(initial);
  return <PersonPicker id="owner" value={value} onChange={setValue} />;
}
beforeEach(() => {
  search.searchUsers.mockReset();
  search.searchUsers.mockResolvedValue({ data: [], error: null });
  onlineManager.setOnline(true);
});
afterEach(() => {
  onlineManager.setOnline(true);
  seedPeople([]);
});

describe('PersonPicker (MYK9-2647)', () => {
  it('never offers the excluded person (MYK9-2884: the record being merged into)', async () => {
    seedPeople([person('1', 'Jane', 'Smith'), person('2', 'Jane', 'Smithers')]);
    const { user } = render(<PersonPicker id="other" value="" onChange={vi.fn()} excludeId="1" />);

    await user.type(screen.getByRole('combobox'), 'jane');

    const options = await screen.findAllByRole('option');
    expect(options.map(option => option.textContent)).toEqual([
      expect.stringContaining('Smithers, Jane'),
    ]);
  });

  it('narrows the list as part of a first or last name is typed, shown as Last, First', async () => {
    seedPeople([
      person('1', 'Ann', 'Carter', { email: 'ann@example.com' }),
      person('2', 'marye', 'boyce'),
      person('3', 'Bob', 'Zimmer'),
    ]);
    const { user } = render(<Harness />);

    await user.type(screen.getByRole('combobox'), 'ar');

    const options = await screen.findAllByRole('option');
    expect(options.map(option => option.textContent)).toEqual([
      expect.stringContaining('boyce, marye'),
      expect.stringContaining('Carter, Ann'),
    ]);
    expect(screen.queryByText(/Zimmer/)).toBeNull();
  });

  it('finds a person by email or phone', async () => {
    seedPeople([
      person('1', 'Ann', 'Carter', { email: 'ann@example.com', phone: '(555) 014-2233' }),
      person('2', 'Bob', 'Zimmer', { phone: '555-999-0000' }),
    ]);
    const { user } = render(<Harness />);

    await user.type(screen.getByRole('combobox'), '014-22');
    expect(await screen.findByRole('option', { name: /Carter, Ann/ })).toBeInTheDocument();
    expect(screen.queryByText(/Zimmer/)).toBeNull();
  });

  it('with 5,000 people it renders only the capped matches, never the directory', async () => {
    seedPeople(
      Array.from({ length: 5000 }, (_, i) =>
        person(`p${i}`, 'Pat', `Person${String(i).padStart(4, '0')}`)
      )
    );
    const { user } = render(<Harness />);

    await user.type(screen.getByRole('combobox'), 'person');

    await screen.findAllByRole('option');
    expect(screen.getAllByRole('option')).toHaveLength(20);
    expect(screen.getByText(/Showing the first 20 of 5000/)).toBeInTheDocument();
  });

  it('picking a person shows them as the owner, and Change brings the search back', async () => {
    seedPeople([person('1', 'Ann', 'Carter')]);
    const { user } = render(<Harness />);
    await user.type(screen.getByRole('combobox'), 'carter');
    await user.click(await screen.findByRole('option', { name: /Carter, Ann/ }));

    expect(screen.getByText('Carter, Ann')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Change owner' }));
    expect(screen.getByRole('combobox')).toBeInTheDocument();
  });

  it('starts on a given owner', () => {
    seedPeople([person('1', 'Ann', 'Carter')]);
    render(<Harness initial="1" />);
    expect(screen.getByText('Carter, Ann')).toBeInTheDocument();
  });

  it('adds people only the server has when online', async () => {
    seedPeople([]);
    search.searchUsers.mockResolvedValue({
      data: [{ id: 's1', first_name: 'Sam', last_name: 'Server', email: 's@example.com' }],
      error: null,
    });
    const { user } = render(<Harness />);

    await user.type(screen.getByRole('combobox'), 'server');

    expect(await screen.findByRole('option', { name: /Server, Sam/ })).toBeInTheDocument();
    expect(search.searchUsers).toHaveBeenCalledWith('server');
    expect(screen.queryByText(PERSON_LIST_MAY_BE_INCOMPLETE)).toBeNull();
  });

  it('offline: searches the device and says the list may be incomplete', async () => {
    onlineManager.setOnline(false);
    seedPeople([person('1', 'Ann', 'Carter')]);
    const { user } = render(<Harness />);

    await user.type(screen.getByRole('combobox'), 'carter');

    expect(await screen.findByRole('option', { name: /Carter, Ann/ })).toBeInTheDocument();
    expect(screen.getByText(PERSON_LIST_MAY_BE_INCOMPLETE)).toBeInTheDocument();
    expect(search.searchUsers).not.toHaveBeenCalled();
  });

  it('warns when the server search failed, and still lists what the device holds', async () => {
    seedPeople([person('1', 'Ann', 'Carter')]);
    search.searchUsers.mockResolvedValue({ data: [], error: new Error('down') });
    const { user } = render(<Harness />);

    await user.type(screen.getByRole('combobox'), 'carter');

    await waitFor(() => expect(screen.getByText(PERSON_SEARCH_FAILED)).toBeInTheDocument());
    expect(screen.getByRole('option', { name: /Carter, Ann/ })).toBeInTheDocument();
  });
});
