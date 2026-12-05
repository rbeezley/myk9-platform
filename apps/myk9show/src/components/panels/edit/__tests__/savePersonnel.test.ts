/**
 * MYK9-2642: Save Changes writes the Personnel draft with the RPCs the controls used to call
 * on change. Each failure is reported on its own field and stays in the draft.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  officials: { secretaries: [] as unknown[], chairmen: [] as unknown[], stewards: [] as unknown[] },
  fetchError: null as Error | null,
  replaceShowCommittee: vi.fn(),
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
  COMMITTEE_CHANGED: 'This committee was changed by someone else.',
  replaceShowCommittee: h.replaceShowCommittee,
}));

import { savePersonnel } from '../savePersonnel';
import {
  EMPTY_PERSONNEL_DRAFT,
  OFFLINE_SAVE_MESSAGE,
  type PersonnelDraft,
} from '../personnelDraft';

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
    h.replaceShowCommittee.mockResolvedValue(undefined);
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

  describe('committee (MYK9-2650: one server call)', () => {
    it('drops the show\'s own list for "Use the club\'s committee"', async () => {
      const result = await savePersonnel(SHOW, draftOf({ committee: { kind: 'club' } }));
      expect(h.replaceShowCommittee).toHaveBeenCalledTimes(1);
      expect(h.replaceShowCommittee).toHaveBeenCalledWith(SHOW, null);
      expect(result.wroteCommittee).toBe(true);
      expect(result.remaining.committee).toBeNull();
    });

    it('sends the whole ordered list: kept rows by id, new members by person or name', async () => {
      await savePersonnel(
        SHOW,
        draftOf({
          committee: {
            kind: 'own',
            copiedFromClub: false,
            members: [
              { id: 'c', name: 'Sam' },
              { id: 'new:1', name: 'Kim', target: { displayName: ' Kim ' } },
              { id: 'new:2', name: 'Lee Ray', target: { personId: 'person-lee' } },
              { id: 'a', name: 'Olive' },
            ],
          },
        })
      );
      expect(h.replaceShowCommittee).toHaveBeenCalledTimes(1);
      expect(h.replaceShowCommittee).toHaveBeenCalledWith(
        SHOW,
        [{ id: 'c' }, { display_name: 'Kim' }, { person_id: 'person-lee' }, { id: 'a' }],
        false
      );
    });

    it("names the club's members by position and name when the list was copied from the club", async () => {
      await savePersonnel(
        SHOW,
        draftOf({
          committee: {
            kind: 'own',
            copiedFromClub: true,
            members: [
              { id: 'club:1', name: 'Sam Typed' },
              { id: 'new:1', name: 'Kim', target: { displayName: 'Kim' } },
            ],
          },
        })
      );
      expect(h.replaceShowCommittee).toHaveBeenCalledWith(
        SHOW,
        [{ club_position: 1, name: 'Sam Typed' }, { display_name: 'Kim' }],
        true
      );
    });

    it('refuses to copy over a list someone else just made, and keeps the draft', async () => {
      h.replaceShowCommittee.mockRejectedValue(
        new Error('This show already has its own committee.')
      );
      const committee = {
        kind: 'own' as const,
        copiedFromClub: true,
        members: [{ id: 'club:0', name: 'Pat Chair' }],
      };
      const result = await savePersonnel(SHOW, draftOf({ committee }));
      expect(result.errors.committee).toBe(
        'This show already has its own committee. Close this dialog and reopen it to see it.'
      );
      expect(result.remaining.committee).toEqual(committee);
      expect(result.wroteCommittee).toBe(false);
      expect(result.committeeStale).toBe(true);
    });

    it('says to reopen when the list changed on the server', async () => {
      h.replaceShowCommittee.mockRejectedValue(
        new Error('This committee was changed by someone else.')
      );
      const committee = {
        kind: 'own' as const,
        copiedFromClub: false,
        members: [{ id: 'gone', name: 'Olive' }],
      };
      const result = await savePersonnel(SHOW, draftOf({ committee }));
      expect(result.errors.committee).toBe(
        'This committee was changed by someone else. Close this dialog and reopen it to see it.'
      );
      expect(result.remaining.committee).toEqual(committee);
      expect(result.committeeStale).toBe(true);
    });

    it('keeps the whole draft unchanged when the save fails, so a retry sends it again', async () => {
      h.replaceShowCommittee.mockRejectedValueOnce(new Error('network'));
      const committee = {
        kind: 'own' as const,
        copiedFromClub: false,
        members: [
          { id: 'a', name: 'Olive' },
          { id: 'new:1', name: 'Ann', target: { displayName: 'Ann' } },
        ],
      };
      const first = await savePersonnel(SHOW, draftOf({ committee }));
      expect(first.errors.committee).toMatch(/couldn.t save the committee/i);
      expect(first.remaining.committee).toEqual(committee);
      expect(first.wroteCommittee).toBe(false);
      expect(first.committeeStale).toBe(false);

      const second = await savePersonnel(SHOW, draftOf({ committee: first.remaining.committee }));
      expect(second.errors).toEqual({});
      expect(h.replaceShowCommittee).toHaveBeenLastCalledWith(
        SHOW,
        [{ id: 'a' }, { display_name: 'Ann' }],
        false
      );
    });

    it('says to reconnect when offline', async () => {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      h.replaceShowCommittee.mockRejectedValue(new Error('Failed to fetch'));
      const result = await savePersonnel(SHOW, draftOf({ committee: { kind: 'club' } }));
      expect(result.errors.committee).toBe(OFFLINE_SAVE_MESSAGE);
      expect(result.remaining.committee).toEqual({ kind: 'club' });
    });
  });
});
