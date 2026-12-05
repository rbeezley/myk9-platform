import { beforeEach, describe, expect, it, vi } from 'vitest';

const { from, rpc } = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }));

vi.mock('../supabaseClient', () => ({ supabase: { from, rpc } }));

import {
  addCommitteeMember,
  fetchShowCommittee,
  getCommittee,
  moveCommitteeMember,
  replaceShowCommittee,
} from './committee';

const CLUB = { kind: 'club', clubId: 'club-1' } as const;
const SHOW = { kind: 'show', showId: 'show-1' } as const;

describe('Event Committee service (MYK9-2064)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('inserts a typed name into the club list with a null person_id and the trimmed name', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    from.mockReturnValue({ insert });

    await addCommitteeMember(CLUB, { displayName: '  Sam Typed ' }, 3);

    expect(from).toHaveBeenCalledWith('club_committee_members');
    expect(insert).toHaveBeenCalledWith({
      club_id: 'club-1',
      person_id: null,
      display_name: 'Sam Typed',
      sort_order: 3,
    });
  });

  it('inserts a person with an account into the show list with no display_name', async () => {
    const insert = vi.fn().mockResolvedValue({ error: null });
    from.mockReturnValue({ insert });

    await addCommitteeMember(SHOW, { personId: 'p-1' }, 0);

    expect(from).toHaveBeenCalledWith('show_committee_members');
    expect(insert).toHaveBeenCalledWith({
      show_id: 'show-1',
      person_id: 'p-1',
      display_name: null,
      sort_order: 0,
    });
  });

  it('reads a linked person by name and a typed member by display_name, in order', async () => {
    const order2 = vi.fn().mockResolvedValue({
      data: [
        {
          id: 'm-1',
          person_id: 'p-1',
          display_name: null,
          sort_order: 0,
          people: { first_name: 'Ada', last_name: 'Lovelace' },
        },
        { id: 'm-2', person_id: null, display_name: 'Sam Typed', sort_order: 1, people: null },
      ],
      error: null,
    });
    const order1 = vi.fn().mockReturnValue({ order: order2 });
    const eq = vi.fn().mockReturnValue({ order: order1 });
    from.mockReturnValue({ select: () => ({ eq }) });

    const members = await getCommittee(SHOW);

    expect(eq).toHaveBeenCalledWith('show_id', 'show-1');
    expect(members.map(m => m.name)).toEqual(['Ada Lovelace', 'Sam Typed']);
    expect(members.map(m => m.personId)).toEqual(['p-1', null]);
  });

  it('moves a member down by renumbering the list and writing only the rows that changed', async () => {
    const eq = vi.fn().mockResolvedValue({ error: null });
    const update = vi.fn().mockReturnValue({ eq });
    from.mockReturnValue({ update });
    const members = [
      { id: 'a', personId: null, name: 'A', sortOrder: 5 },
      { id: 'b', personId: null, name: 'B', sortOrder: 5 },
      { id: 'c', personId: null, name: 'C', sortOrder: 9 },
    ];

    await moveCommitteeMember(CLUB, members, 'a', 'down');

    // Order becomes b, a, c at 0, 1, 2. c was 9, so it is renumbered too; every row changed.
    expect(update).toHaveBeenCalledWith({ sort_order: 0 });
    expect(update).toHaveBeenCalledWith({ sort_order: 1 });
    expect(update).toHaveBeenCalledWith({ sort_order: 2 });
    expect(eq).toHaveBeenCalledWith('id', 'b');
    expect(eq).toHaveBeenCalledWith('id', 'a');
    expect(eq).toHaveBeenCalledWith('id', 'c');
  });

  it('does nothing moving the first member up', async () => {
    const members = [{ id: 'a', personId: null, name: 'A', sortOrder: 0 }];
    await moveCommitteeMember(CLUB, members, 'a', 'up');
    expect(from).not.toHaveBeenCalled();
  });

  it('saves the whole show list in one replace_show_committee call', async () => {
    rpc.mockResolvedValueOnce({ data: 3, error: null });

    await replaceShowCommittee(
      'show-1',
      [{ id: 'row-a' }, { club_position: 0, name: 'Pat Chair' }, { display_name: 'Kim' }],
      true
    );

    expect(rpc).toHaveBeenCalledWith('replace_show_committee', {
      p_show_id: 'show-1',
      p_members: [
        { id: 'row-a' },
        { club_position: 0, name: 'Pat Chair' },
        { display_name: 'Kim' },
      ],
      p_from_club: true,
    });
    expect(from).not.toHaveBeenCalled();
  });

  it('sends null members for "use the club\'s committee"', async () => {
    rpc.mockResolvedValueOnce({ data: 0, error: null });

    await replaceShowCommittee('show-1', null);

    expect(rpc).toHaveBeenCalledWith('replace_show_committee', {
      p_show_id: 'show-1',
      p_members: null,
      p_from_club: false,
    });
  });

  it('maps the already-has-its-own-list error to the user message', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'P0001', message: 'show already has its own committee' },
    });

    await expect(replaceShowCommittee('show-1', [], true)).rejects.toThrow(
      'This show already has its own committee.'
    );
  });

  it('maps a list changed on the server to the user message', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'P0002', message: 'the committee was changed by someone else' },
    });

    await expect(replaceShowCommittee('show-1', [{ id: 'gone' }])).rejects.toThrow(
      'This committee was changed by someone else.'
    );
  });

  it('rethrows any other failure unchanged', async () => {
    const failure = { code: '42501', message: 'not allowed to manage this show' };
    rpc.mockResolvedValueOnce({ data: null, error: failure });

    await expect(replaceShowCommittee('show-1', null)).rejects.toBe(failure);
  });

  it('reads a show committee through get_show_committee, null on failure', async () => {
    rpc.mockResolvedValueOnce({ data: [{ name: 'Pat Chair', sort_order: 0 }], error: null });
    expect(await fetchShowCommittee('show-1')).toEqual(['Pat Chair']);
    expect(rpc).toHaveBeenCalledWith('get_show_committee', { p_show_id: 'show-1' });

    rpc.mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    expect(await fetchShowCommittee('show-1')).toBeNull();
  });
});
