/**
 * MYK9-2642: Edit Show's Personnel tab holds drafts like every other tab. A pick, a mailing
 * address or a committee change enables Save Changes and writes nothing; Cancel leaves the
 * database as it was; Save Changes writes with the existing RPCs, each failure on its own field.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { QueryClient } from '@tanstack/react-query';
import { render } from '@/test/utils/testUtils';
import { publishInfoQueryKey } from '@/features/premium/usePublishInfo';
import type { OfficialPickerProps } from '@/components/shows/wizard/steps/OfficialPicker';
import type { Show } from '@/types/show-types';

const h = vi.hoisted(() => ({
  rpc: vi.fn(),
  officials: {
    secretaries: [] as unknown[],
    chairmen: [] as unknown[],
    stewards: [] as unknown[],
  },
  club: [] as string[],
  own: [] as Array<{ id: string; personId: null; name: string; sortOrder: number }>,
  replaceShowCommittee: vi.fn(),
  getCommittee: vi.fn(),
  addCommitteeMember: vi.fn(),
  removeCommitteeMember: vi.fn(),
  order: [] as string[],
}));

vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc: h.rpc } }));
vi.mock('@/hooks/queries/useJudgesWithQualifications', () => ({
  useJudgesWithQualifications: () => ({ data: [] }),
}));
vi.mock('@/hooks/queries/useShowOfficials', () => ({
  useShowOfficials: () => ({ data: h.officials, isLoading: false }),
  fetchShowOfficials: async () => h.officials,
}));
vi.mock('@/store/userStore', async importOriginal => {
  const original = await importOriginal<typeof import('@/store/userStore')>();
  const people = [{ id: 'new-person', firstName: 'Alex', lastName: 'Whitfield' }];
  const state = { people, loadPeople: vi.fn(), loadUsers: vi.fn() };
  const useUserStore = Object.assign(() => state, original.useUserStore);
  return { ...original, useUserStore };
});
vi.mock('@/services/database/club-memberships/committee', () => ({
  SHOW_HAS_OWN_COMMITTEE: 'This show already has its own committee.',
  getCommittee: h.getCommittee,
  fetchShowCommittee: vi.fn(async () => (h.own.length > 0 ? h.own.map(m => m.name) : h.club)),
  COMMITTEE_CHANGED: 'This committee was changed by someone else.',
  replaceShowCommittee: h.replaceShowCommittee,
  addCommitteeMember: h.addCommitteeMember,
  removeCommitteeMember: h.removeCommitteeMember,
  moveCommitteeMember: vi.fn(),
}));
// The Entry limits section reads on mount; this suite counts Personnel's own calls.
vi.mock('../entryLimits/ShowEditLimitsSection', () => ({ ShowEditLimitsSection: () => null }));
vi.mock('@/components/shows/wizard/steps/OfficialPicker', () => ({
  OfficialPicker: ({ label, onSelect }: Pick<OfficialPickerProps, 'label' | 'onSelect'>) => (
    <button onClick={() => void onSelect('new-person')}>{`pick ${label}`}</button>
  ),
}));

import { ShowEditPanel } from '../ShowEditPanel';
import { sectionButton } from './sectionNav';

const SHOW: Partial<Show> = {
  id: 'show-1',
  name: 'Fall Trial',
  status: 'published',
  organization: 'AKC',
  clubId: 'club-1',
  startDate: '2026-11-07',
  endDate: '2026-11-08',
  location: 'Expo Hall',
  entryOpenDate: '2026-10-01',
  entryCloseDate: '2026-10-24',
  preEntryFee: '30',
  dayOfShowFee: '35',
};

const holder = (personId: string, firstName: string, lastName: string, mailingAddress = '') => ({
  personId,
  firstName,
  lastName,
  email: null,
  mailingAddress,
});

const setup = () => {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  const onSave = vi.fn(async () => {
    h.order.push('show');
  });
  const onClose = vi.fn();
  const view = render(
    <ShowEditPanel
      open
      onClose={onClose}
      showId="show-1"
      showName="Fall Trial"
      initialShowData={SHOW}
      initialTab="personnel"
      onSave={onSave}
    />,
    { queryClient }
  );
  return { onSave, onClose, invalidate, ...view };
};

const saveButton = () => screen.getByRole('button', { name: 'Save Changes' });
const writes = () => h.rpc.mock.calls.map(call => call[0] as string);
const noCommitteeWrites = () => {
  expect(h.replaceShowCommittee).not.toHaveBeenCalled();
  expect(h.addCommitteeMember).not.toHaveBeenCalled();
  expect(h.removeCommitteeMember).not.toHaveBeenCalled();
};

describe('Edit Show Personnel holds drafts until Save Changes (MYK9-2642)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    h.order = [];
    h.rpc.mockImplementation(async (name: string) => {
      h.order.push(name);
      return { error: null };
    });
    h.officials = {
      secretaries: [holder('s1', 'Sam', 'Sec')],
      chairmen: [holder('c1', 'Caleb', 'Morgan', 'PO Box 1')],
      stewards: [],
    };
    h.club = ['Pat Chair'];
    h.own = [
      { id: 'r1', personId: null, name: 'Olive', sortOrder: 0 },
      { id: 'r2', personId: null, name: 'Pat', sortOrder: 1 },
    ];
    h.replaceShowCommittee.mockResolvedValue(undefined);
    h.getCommittee.mockImplementation(async () => h.own.map(m => ({ ...m })));
    vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(true);
  });

  it('starts with Save Changes disabled', async () => {
    setup();
    await screen.findByText('pick Trial Chair');
    expect(saveButton()).toBeDisabled();
  });

  describe('Chair and Secretary', () => {
    it('enables Save Changes and writes nothing until it is pressed', async () => {
      const { user } = setup();
      await user.click(await screen.findByText('pick Trial Chair'));

      expect(saveButton()).toBeEnabled();
      expect(h.rpc).not.toHaveBeenCalled();
    });

    it('Cancel throws the pick away: nothing is written', async () => {
      const { user, onClose } = setup();
      await user.click(await screen.findByText('pick Trial Secretary'));

      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(await screen.findByRole('button', { name: 'Discard changes' }));

      expect(onClose).toHaveBeenCalled();
      expect(h.rpc).not.toHaveBeenCalled();
    });

    it('Save Changes grants the new Chair, revokes the old one and refetches the premium notice', async () => {
      const { user, onClose, onSave, invalidate } = setup();
      await user.click(await screen.findByText('pick Trial Chair'));
      await user.click(saveButton());

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(h.rpc).toHaveBeenCalledWith('grant_show_official', {
        p_person_id: 'new-person',
        p_role_name: 'chairman',
        p_show_id: 'show-1',
      });
      expect(h.rpc).toHaveBeenCalledWith('revoke_show_official', {
        p_person_id: 'c1',
        p_role_name: 'chairman',
        p_show_id: 'show-1',
      });
      // Only Personnel changed: the show itself is not written.
      expect(onSave).not.toHaveBeenCalled();
      expect(invalidate).toHaveBeenCalledWith({ queryKey: publishInfoQueryKey('show-1') });
    });

    it('a failed grant keeps the panel open with the pick, and says so under the picker', async () => {
      h.rpc.mockResolvedValue({ error: { message: 'nope' } });
      const { user, onClose } = setup();
      await user.click(await screen.findByText('pick Trial Chair'));
      await user.click(saveButton());

      expect(
        await screen.findByText('Chair was not changed: nope. Try again.')
      ).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
      expect(saveButton()).toBeEnabled();
    });
  });

  describe('mailing address', () => {
    const label = 'Trial Chair: Mailing address for the premium';

    it('enables Save Changes and writes nothing, even after the field loses focus', async () => {
      const { user } = setup();
      await user.type(await screen.findByLabelText(label), ' and Suite 2');
      await user.tab();

      expect(saveButton()).toBeEnabled();
      expect(h.rpc).not.toHaveBeenCalled();
    });

    it('Cancel throws the address away', async () => {
      const { user, onClose } = setup();
      await user.type(await screen.findByLabelText(label), 'x');

      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(await screen.findByRole('button', { name: 'Discard changes' }));

      expect(onClose).toHaveBeenCalled();
      expect(h.rpc).not.toHaveBeenCalled();
    });

    it('Save Changes writes the address for the official on screen', async () => {
      const { user, onClose } = setup();
      const field = await screen.findByLabelText(label);
      await user.clear(field);
      await user.type(field, 'PO Box 77');
      await user.click(saveButton());

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(h.rpc).toHaveBeenCalledWith('set_show_official_mailing_address', {
        p_show_id: 'show-1',
        p_role_name: 'chairman',
        p_person_id: 'c1',
        p_address: 'PO Box 77',
      });
    });

    it('a refused address stays on its own field and the panel stays open', async () => {
      h.rpc.mockResolvedValue({ error: { message: 'denied' } });
      const { user, onClose } = setup();
      await user.type(await screen.findByLabelText(label), 'x');
      await user.click(saveButton());

      expect(
        await screen.findByText('Could not save the Chair mailing address: denied')
      ).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('says to reconnect when the device is offline', async () => {
      vi.spyOn(window.navigator, 'onLine', 'get').mockReturnValue(false);
      h.rpc.mockRejectedValue(new TypeError('Failed to fetch'));
      const { user, onClose } = setup();
      await user.type(await screen.findByLabelText(label), 'x');
      await user.click(saveButton());

      expect(
        await screen.findByText('You are offline. Reconnect to save this address.')
      ).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  describe('Event Committee', () => {
    it('enables Save Changes and writes nothing until it is pressed', async () => {
      const { user } = setup();
      await user.click(await screen.findByRole('button', { name: 'Remove Olive' }));

      expect(saveButton()).toBeEnabled();
      noCommitteeWrites();
    });

    it('Cancel throws the committee change away', async () => {
      const { user, onClose } = setup();
      await user.click(await screen.findByRole('button', { name: 'Remove Olive' }));

      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await user.click(await screen.findByRole('button', { name: 'Discard changes' }));

      expect(onClose).toHaveBeenCalled();
      noCommitteeWrites();
    });

    it('Save Changes removes the member', async () => {
      const { user, onClose } = setup();
      await user.click(await screen.findByRole('button', { name: 'Remove Olive' }));
      await user.click(saveButton());

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(h.replaceShowCommittee).toHaveBeenCalledTimes(1);
      expect(h.replaceShowCommittee).toHaveBeenCalledWith(
        'show-1',
        h.own.filter(m => m.id !== 'r1').map(m => ({ id: m.id })),
        false
      );
    });

    it("Save Changes switches back to the club's committee", async () => {
      const { user, onClose } = setup();
      await user.click(await screen.findByRole('button', { name: "Use the club's committee" }));
      expect(h.replaceShowCommittee).not.toHaveBeenCalled();
      await user.click(saveButton());

      await waitFor(() => expect(onClose).toHaveBeenCalled());
      expect(h.replaceShowCommittee).toHaveBeenCalledWith('show-1', null);
    });

    it('a failed committee write keeps the panel open and says so', async () => {
      h.replaceShowCommittee.mockRejectedValue(new Error('nope'));
      const { user, onClose } = setup();
      await user.click(await screen.findByRole('button', { name: 'Remove Olive' }));
      await user.click(saveButton());

      expect(await screen.findByText(/couldn.t save the committee/i)).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
    });

    it('refetches the committee when the server list changed, so reopening shows it', async () => {
      h.replaceShowCommittee.mockRejectedValue(
        new Error('This committee was changed by someone else.')
      );
      const { user, onClose } = setup();
      await user.click(await screen.findByRole('button', { name: 'Remove Olive' }));
      const readsBefore = h.getCommittee.mock.calls.length;
      await user.click(saveButton());

      expect(
        await screen.findByText(/changed by someone else\. Close this dialog and reopen it/i)
      ).toBeInTheDocument();
      await waitFor(() => expect(h.getCommittee.mock.calls.length).toBeGreaterThan(readsBefore));
      expect(onClose).not.toHaveBeenCalled();
    });
  });

  it('saves the show first, then Personnel, in one press', async () => {
    const { user, onClose, onSave } = setup();
    await user.click(sectionButton('Basic Info'));
    const name = screen.getByLabelText(/show name/i);
    await user.clear(name);
    await user.type(name, 'Renamed');
    await user.click(sectionButton('Officials'));
    await user.click(await screen.findByText('pick Trial Secretary'));
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledTimes(1);
    expect(h.order[0]).toBe('show');
    expect(writes()).toContain('grant_show_official');
  });

  it('after a Personnel failure, a second Save does not send the show again', async () => {
    h.rpc.mockResolvedValueOnce({ error: { message: 'denied' } });
    const { user, onClose, onSave } = setup();
    await user.click(sectionButton('Basic Info'));
    const name = screen.getByLabelText(/show name/i);
    await user.clear(name);
    await user.type(name, 'Renamed');
    await user.click(sectionButton('Officials'));
    await user.click(await screen.findByText('pick Trial Secretary'));
    await user.click(saveButton());

    expect(await screen.findByText(/Secretary was not changed/)).toBeInTheDocument();
    await user.click(saveButton());

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onSave).toHaveBeenCalledTimes(1);
  });
});
