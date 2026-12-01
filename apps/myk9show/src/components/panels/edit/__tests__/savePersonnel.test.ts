/**
 * MYK9-2642: Save Changes writes the Personnel draft with the RPCs the controls used to call
 * on change. Each failure is reported on its own field and stays in the draft.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  officials: { secretaries: [] as unknown[], chairmen: [] as unknown[], stewards: [] as unknown[] },
  fetchError: null as Error | null,
  rows: [] as Array<{ id: string; personId: null; name: string; sortOrder: number }>,
  getCommittee: vi.fn(),
  addCommitteeMember: vi.fn(),
  removeCommitteeMember: vi.fn(),
  clearShowCommittee: vi.fn(),
  copyClubCommitteeToShow: vi.fn(),
  setCommitteeSortOrders: vi.fn(),
}));

vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc: h.rpc } }));
vi.mock('@/hooks/queries/useShowOfficials', () => ({
  fetchShowOfficials: async () => {
    if (h.fetchError) throw h.fetchError;
    return h.officials;
  },
}));
vi.mock('@/services/database/club-memberships/committee', () => ({
  SHOW_HAS_OWN_COMMITTEE: 'This show already has its own committee.',
  getCommittee: h.getCommittee,
  addCommitteeMember: h.addCommitteeMember,
  removeCommitteeMember: h.removeCommitteeMember,
  clearShowCommittee: h.clearShowCommittee,
  copyClubCommitteeToShow: h.copyClubCommitteeToShow,
  setCommitteeSortOrders: h.setCommitteeSortOrders,
}));

import { savePersonnel } from '../savePersonnel';
import { EMPTY_PERSONNEL_DRAFT, type PersonnelDraft } from '../personnelDraft';

const SHOW = 'show-1';
const holder = (personId: string, firstName: string, lastName: string) => ({
  personId,
  firstName,
  lastName,
  email: null,
  mailingAddress: null as string | null,
});
const draftOf = (partial: Partial<PersonnelDraft>): PersonnelDraft => ({
  ...EMPTY_PERSONNEL_DRAFT,
  ...partial,
});
const alex = { personId: 'new-person', name: 'Alex Whitfield' };

describe('savePersonnel', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.rpc.mockResolvedValue({ error: null });
    h.officials = { secretaries: [], chairmen: [], stewards: [] };
    h.fetchError = null;
    h.rows = [];
    h.getCommittee.mockImplementation(async () => h.rows.map(row => ({ ...row })));
    h.addCommitteeMember.mockResolvedValue(undefined);
    h.removeCommitteeMember.mockResolvedValue(undefined);
    h.clearShowCommittee.mockResolvedValue(undefined);
    h.copyClubCommitteeToShow.mockResolvedValue(undefined);
    h.setCommitteeSortOrders.mockResolvedValue(undefined);
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
  });

  it('writes nothing for an empty draft', async () => {
    const result = await savePersonnel(SHOW, EMPTY_PERSONNEL_DRAFT);
    expect(h.rpc).not.toHaveBeenCalled();
    expect(result.errors).toEqual({});
  });

  describe('Chair and Secretary', () => {
    it('grants the new Chair and revokes the old one', async () => {
      h.officials.chairmen = [holder('old-1', 'Caleb', 'Morgan')];
      const result = await savePersonnel(SHOW, draftOf({ picks: { chairman: alex } }));

      expect(h.rpc).toHaveBeenCalledWith('grant_show_official', {
        p_person_id: 'new-person',
        p_role_name: 'chairman',
        p_show_id: SHOW,
      });
      expect(h.rpc).toHaveBeenCalledWith('revoke_show_official', {
        p_person_id: 'old-1',
        p_role_name: 'chairman',
        p_show_id: SHOW,
      });
      expect(result.errors).toEqual({});
      expect(result.remaining).toEqual(EMPTY_PERSONNEL_DRAFT);
      expect(result.wroteOfficials).toBe(true);
    });

    it('revokes every prior holder of the role', async () => {
      h.officials.secretaries = [holder('s1', 'A', 'One'), holder('s2', 'B', 'Two')];
      await savePersonnel(SHOW, draftOf({ picks: { secretary: alex } }));
      for (const id of ['s1', 's2']) {
        expect(h.rpc).toHaveBeenCalledWith('revoke_show_official', {
          p_person_id: id,
          p_role_name: 'secretary',
          p_show_id: SHOW,
        });
      }
    });

    it('does not revoke anyone, and keeps the pick, when the grant fails', async () => {
      h.officials.chairmen = [holder('old-1', 'Caleb', 'Morgan')];
      h.rpc.mockResolvedValue({ error: { message: 'nope' } });
      const result = await savePersonnel(SHOW, draftOf({ picks: { chairman: alex } }));

      expect(h.rpc).not.toHaveBeenCalledWith('revoke_show_official', expect.anything());
      expect(result.errors.chairman).toBe('Chair was not changed: nope. Try again.');
      expect(result.remaining.picks.chairman).toEqual(alex);
    });

    it('names who is still listed when a revoke fails, and drops the pick that was granted', async () => {
      h.officials.chairmen = [holder('old-1', 'Caleb', 'Morgan')];
      h.rpc.mockImplementation(async (name: string) =>
        name === 'revoke_show_official' ? { error: { message: 'denied' } } : { error: null }
      );
      const result = await savePersonnel(SHOW, draftOf({ picks: { chairman: alex } }));

      expect(result.errors.chairman).toBe(
        'Alex Whitfield is now Chair, but Caleb Morgan is still listed. Try again.'
      );
      expect(result.remaining.picks).toEqual({});
    });

    it('names only the holders whose revoke failed, in the plural', async () => {
      h.officials.chairmen = [
        holder('old-1', 'Caleb', 'Morgan'),
        holder('old-2', 'Liz', 'Beezley'),
        holder('old-3', 'Pat', 'Kerr'),
      ];
      h.rpc.mockImplementation(async (name: string, args: { p_person_id: string }) => {
        if (name !== 'revoke_show_official' || args.p_person_id === 'old-2') return { error: null };
        if (args.p_person_id === 'old-3') throw new Error('network');
        return { error: { message: 'denied' } };
      });
      const result = await savePersonnel(SHOW, draftOf({ picks: { chairman: alex } }));
      expect(result.errors.chairman).toBe(
        'Alex Whitfield is now Chair, but Caleb Morgan, Pat Kerr are still listed. Try again.'
      );
    });

    it('grants nothing when the current officials cannot be read', async () => {
      h.fetchError = new Error('offline');
      const result = await savePersonnel(SHOW, draftOf({ picks: { chairman: alex } }));
      expect(h.rpc).not.toHaveBeenCalled();
      expect(result.errors.chairman).toBe('Chair was not changed: offline. Try again.');
    });

    it('refuses a Chair the server already has as Secretary', async () => {
      h.officials.secretaries = [holder('new-person', 'Alex', 'Whitfield')];
      const result = await savePersonnel(SHOW, draftOf({ picks: { chairman: alex } }));
      expect(result.errors.chairman).toBe(
        'Alex Whitfield is already the Secretary. Pick a different person for Chair.'
      );
      expect(h.rpc).not.toHaveBeenCalled();
    });

    it('says to reconnect when the device is offline', async () => {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      h.rpc.mockRejectedValue(new TypeError('Failed to fetch'));
      const result = await savePersonnel(SHOW, draftOf({ picks: { secretary: alex } }));
      expect(result.errors.secretary).toBe(
        'You are offline. Reconnect, then press Save Changes again.'
      );
      expect(result.remaining.picks.secretary).toEqual(alex);
    });
  });

  it('grants a Steward without revoking anyone', async () => {
    h.officials.stewards = [holder('st-1', 'Sam', 'Steward')];
    await savePersonnel(SHOW, draftOf({ picks: { steward: alex } }));
    expect(h.rpc).toHaveBeenCalledTimes(1);
    expect(h.rpc).toHaveBeenCalledWith('grant_show_official', {
      p_person_id: 'new-person',
      p_role_name: 'steward',
      p_show_id: SHOW,
    });
  });

  describe('mailing address', () => {
    it("saves the typed address for the server's current Chair", async () => {
      h.officials.chairmen = [holder('c1', 'Caleb', 'Morgan')];
      await savePersonnel(SHOW, draftOf({ addresses: { chairman: ' PO Box 77 ' } }));
      expect(h.rpc).toHaveBeenCalledWith('set_show_official_mailing_address', {
        p_show_id: SHOW,
        p_role_name: 'chairman',
        p_person_id: 'c1',
        p_address: 'PO Box 77',
      });
    });

    it('clears an emptied address', async () => {
      h.officials.secretaries = [holder('s1', 'Sam', 'Sec')];
      await savePersonnel(SHOW, draftOf({ addresses: { secretary: '' } }));
      expect(h.rpc).toHaveBeenCalledWith('set_show_official_mailing_address', {
        p_show_id: SHOW,
        p_role_name: 'secretary',
        p_person_id: 's1',
        p_address: '',
      });
    });

    it('names the new official, after the pick is saved', async () => {
      h.officials.chairmen = [holder('old-1', 'Caleb', 'Morgan')];
      await savePersonnel(
        SHOW,
        draftOf({ picks: { chairman: alex }, addresses: { chairman: 'PO Box 5' } })
      );
      const names = h.rpc.mock.calls.map(call => call[0]);
      expect(names.indexOf('grant_show_official')).toBeLessThan(
        names.indexOf('set_show_official_mailing_address')
      );
      expect(h.rpc).toHaveBeenCalledWith('set_show_official_mailing_address', {
        p_show_id: SHOW,
        p_role_name: 'chairman',
        p_person_id: 'new-person',
        p_address: 'PO Box 5',
      });
    });

    it('skips the address when its official change failed, and says so on the address', async () => {
      h.rpc.mockResolvedValue({ error: { message: 'nope' } });
      const result = await savePersonnel(
        SHOW,
        draftOf({ picks: { chairman: alex }, addresses: { chairman: 'PO Box 5' } })
      );
      expect(h.rpc).not.toHaveBeenCalledWith(
        'set_show_official_mailing_address',
        expect.anything()
      );
      expect(result.errors.chairmanAddress).toBe('Not saved: the Chair change did not save.');
      expect(result.remaining.addresses.chairman).toBe('PO Box 5');
    });

    it('reports a server refusal on the address field and keeps the draft', async () => {
      h.officials.chairmen = [holder('c1', 'Caleb', 'Morgan')];
      h.rpc.mockResolvedValue({ error: { message: 'denied' } });
      const result = await savePersonnel(SHOW, draftOf({ addresses: { chairman: 'x' } }));
      expect(result.errors.chairmanAddress).toBe(
        'Could not save the Chair mailing address: denied'
      );
      expect(result.remaining.addresses.chairman).toBe('x');
    });

    it('says the official changed on P0002', async () => {
      h.officials.chairmen = [holder('c1', 'Caleb', 'Morgan')];
      h.rpc.mockResolvedValue({ error: { code: 'P0002', message: 'raw server text' } });
      const result = await savePersonnel(SHOW, draftOf({ addresses: { chairman: 'x' } }));
      expect(result.errors.chairmanAddress).toBe(
        'This official was changed by someone else. Refresh this page to see who it is now.'
      );
    });

    it('names the official the field showed, so a replaced official is refused, not overwritten', async () => {
      // Typed while c1 was shown; another manager has since made c2 the Chair.
      h.officials.chairmen = [holder('c2', 'Dana', 'Reyes')];
      h.rpc.mockImplementation(async (_name: string, args: { p_person_id: string }) =>
        args.p_person_id === 'c2' ? { error: null } : { error: { code: 'P0002', message: 'gone' } }
      );
      const result = await savePersonnel(
        SHOW,
        draftOf({ addresses: { chairman: 'PO Box 9' }, addressHolders: { chairman: 'c1' } })
      );
      expect(h.rpc).toHaveBeenCalledWith('set_show_official_mailing_address', {
        p_show_id: SHOW,
        p_role_name: 'chairman',
        p_person_id: 'c1',
        p_address: 'PO Box 9',
      });
      expect(result.errors.chairmanAddress).toBe(
        'This official was changed by someone else. Refresh this page to see who it is now.'
      );
      expect(result.remaining.addresses.chairman).toBe('PO Box 9');
      expect(result.remaining.addressHolders.chairman).toBe('c1');
    });

    it('says to reconnect when offline', async () => {
      h.officials.chairmen = [holder('c1', 'Caleb', 'Morgan')];
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      h.rpc.mockRejectedValue(new TypeError('Failed to fetch'));
      const result = await savePersonnel(SHOW, draftOf({ addresses: { chairman: 'x' } }));
      expect(result.errors.chairmanAddress).toBe(
        'You are offline. Reconnect to save this address.'
      );
    });
  });

  describe('committee', () => {
    const row = (id: string, name: string, sortOrder: number) => ({
      id,
      personId: null,
      name,
      sortOrder,
    });

    it('drops the show\'s own rows for "Use the club\'s committee"', async () => {
      h.rows = [row('a', 'Olive', 0)];
      await savePersonnel(SHOW, draftOf({ committee: { kind: 'club' } }));
      expect(h.clearShowCommittee).toHaveBeenCalledWith(SHOW);
    });

    it('removes, reorders and adds to reach the draft list', async () => {
      h.rows = [row('a', 'Olive', 0), row('b', 'Pat', 1), row('c', 'Sam', 2)];
      await savePersonnel(
        SHOW,
        draftOf({
          committee: {
            kind: 'own',
            copiedFromClub: false,
            members: [
              { id: 'c', name: 'Sam' },
              { id: 'new:1', name: 'Kim', target: { displayName: 'Kim' } },
              { id: 'a', name: 'Olive' },
            ],
          },
        })
      );
      const scope = { kind: 'show', showId: SHOW };
      expect(h.removeCommitteeMember).toHaveBeenCalledWith(scope, 'b');
      expect(h.setCommitteeSortOrders).toHaveBeenCalledWith(scope, [
        { id: 'c', sortOrder: 0 },
        { id: 'a', sortOrder: 2 },
      ]);
      expect(h.addCommitteeMember).toHaveBeenCalledWith(scope, { displayName: 'Kim' }, 1);
    });

    it('copies the club list first, then applies the edits to the copied rows', async () => {
      h.copyClubCommitteeToShow.mockImplementation(async () => {
        h.rows = [row('r0', 'Pat Chair', 0), row('r1', 'Sam Typed', 1)];
      });
      await savePersonnel(
        SHOW,
        draftOf({
          committee: {
            kind: 'own',
            copiedFromClub: true,
            members: [{ id: 'club:1', name: 'Sam Typed' }],
          },
        })
      );
      expect(h.copyClubCommitteeToShow).toHaveBeenCalledWith(SHOW);
      expect(h.removeCommitteeMember).toHaveBeenCalledWith(expect.anything(), 'r0');
      expect(h.removeCommitteeMember).not.toHaveBeenCalledWith(expect.anything(), 'r1');
      expect(h.setCommitteeSortOrders).toHaveBeenCalledWith(expect.anything(), [
        { id: 'r1', sortOrder: 0 },
      ]);
    });

    it('refuses to copy over a list someone else just made, and keeps the draft', async () => {
      h.rows = [row('a', 'Olive', 0)];
      const committee = {
        kind: 'own' as const,
        copiedFromClub: true,
        members: [{ id: 'club:0', name: 'Pat Chair' }],
      };
      const result = await savePersonnel(SHOW, draftOf({ committee }));
      expect(h.copyClubCommitteeToShow).not.toHaveBeenCalled();
      expect(result.errors.committee).toContain('already has its own committee');
      expect(result.remaining.committee).toEqual(committee);
    });

    describe('retry after a partial failure', () => {
      let nextId = 0;
      let failOn: string | null = null;
      beforeEach(() => {
        nextId = 0;
        failOn = null;
        h.addCommitteeMember.mockImplementation(async (_scope: unknown, target: unknown) => {
          nextId += 1;
          const name = (target as { displayName: string }).displayName;
          if (name === failOn) throw new Error('network');
          h.rows.push(row(`row-${nextId}`, name, h.rows.length));
        });
      });
      const added = (name: string) =>
        h.addCommitteeMember.mock.calls.filter(c => c[1].displayName === name);
      const member = (n: number, name: string) => ({
        id: `new:${n}`,
        name,
        target: { displayName: name },
      });

      it("adds each new member exactly once to the show's own list", async () => {
        h.rows = [row('a', 'Olive', 0)];
        const committee = {
          kind: 'own' as const,
          copiedFromClub: false,
          members: [
            { id: 'a', name: 'Olive' },
            member(1, 'Ann'),
            member(2, 'Bob'),
            member(3, 'Cy'),
          ],
        };
        failOn = 'Cy';

        const first = await savePersonnel(SHOW, draftOf({ committee }));
        expect(first.errors.committee).toMatch(/couldn.t save the committee/i);
        expect(first.remaining.committee).toEqual({
          kind: 'own',
          copiedFromClub: false,
          members: [
            { id: 'a', name: 'Olive' },
            { id: 'row-1', name: 'Ann' },
            { id: 'row-2', name: 'Bob' },
            member(3, 'Cy'),
          ],
        });

        failOn = null;
        const second = await savePersonnel(SHOW, draftOf({ committee: first.remaining.committee }));
        expect(second.errors).toEqual({});
        expect(added('Ann')).toHaveLength(1);
        expect(added('Bob')).toHaveLength(1);
        expect(added('Cy')).toHaveLength(2);
        expect(h.rows.map(r => r.name)).toEqual(['Olive', 'Ann', 'Bob', 'Cy']);
      });

      it('finishes a copied-from-club list on retry instead of refusing it', async () => {
        h.copyClubCommitteeToShow.mockImplementation(async () => {
          h.rows = [row('r0', 'Pat Chair', 0), row('r1', 'Sam Typed', 1)];
        });
        const committee = {
          kind: 'own' as const,
          copiedFromClub: true,
          members: [
            { id: 'club:0', name: 'Pat Chair' },
            { id: 'club:1', name: 'Sam Typed' },
            member(1, 'Ann'),
            member(2, 'Bob'),
          ],
        };
        failOn = 'Bob';

        const first = await savePersonnel(SHOW, draftOf({ committee }));
        expect(first.remaining.committee).toEqual({
          kind: 'own',
          copiedFromClub: false,
          members: [
            { id: 'r0', name: 'Pat Chair' },
            { id: 'r1', name: 'Sam Typed' },
            { id: 'row-1', name: 'Ann' },
            member(2, 'Bob'),
          ],
        });

        failOn = null;
        const second = await savePersonnel(SHOW, draftOf({ committee: first.remaining.committee }));
        expect(second.errors).toEqual({});
        expect(h.copyClubCommitteeToShow).toHaveBeenCalledTimes(1);
        expect(added('Ann')).toHaveLength(1);
        expect(added('Bob')).toHaveLength(2);
        expect(h.rows.map(r => r.name)).toEqual(['Pat Chair', 'Sam Typed', 'Ann', 'Bob']);
      });
    });

    it('keeps the draft and says so when a write fails', async () => {
      h.rows = [row('a', 'Olive', 0)];
      h.clearShowCommittee.mockRejectedValue(new Error('nope'));
      const result = await savePersonnel(SHOW, draftOf({ committee: { kind: 'club' } }));
      expect(result.errors.committee).toMatch(/couldn.t save the committee/i);
      expect(result.remaining.committee).toEqual({ kind: 'club' });
    });
  });
});
