/**
 * MYK9-3680: leaving Edit show asks only when something typed would be lost.
 * MYK9-3697: one Save Changes writes the show and what every card holds.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { VenueWifiCard } from '@/components/secretary/VenueWifiCard';
import { ShowEditPanel } from '../ShowEditPanel';

vi.mock('@/hooks/queries/useJudgesWithQualifications', () => ({
  useJudgesWithQualifications: () => ({ data: [] }),
}));

// A trial, so Edit show offers somewhere else to go.
vi.mock('@/hooks/queries/useShowTrials', () => ({
  useShowTrials: () => ({
    data: [
      { id: 't1', show_id: 'show-1', trial_number: '1', date: '2027-11-07' },
      { id: 't2', show_id: 'show-1', trial_number: '2', date: '2027-11-08' },
    ],
    isPending: false,
    isError: false,
    refetch: vi.fn(),
  }),
}));

const saveWifi = vi.hoisted(() => vi.fn());

// The real Wi-Fi card stands in for the cards below the form.
vi.mock('@/components/shows/ShowDetails/ShowSettingsCards', () => ({
  ShowSettingsCards: () => (
    <VenueWifiCard showId="show-1" network="" password="" onSave={saveWifi} />
  ),
}));

// Complete enough to pass the save checks.
const SHOW = {
  id: 'show-1',
  name: 'Heartland',
  status: 'draft',
  organization: 'AKC',
  clubId: 'club-1',
  startDate: '2027-11-07',
  endDate: '2027-11-08',
  location: 'Expo Hall',
  entryOpenDate: '2027-10-01',
  entryCloseDate: '2027-10-24',
  preEntryFee: '30',
  dayOfShowFee: '35',
};

function renderPanel({ onSave = vi.fn() } = {}) {
  const calls: string[] = [];
  const utils = render(
    <ShowEditPanel
      open
      showId="show-1"
      showName="Heartland"
      initialShowData={SHOW}
      initialTab="judges"
      onClose={() => calls.push('close')}
      onSave={data => {
        calls.push('save');
        return onSave(data);
      }}
      onAssignJudges={() => calls.push('assign')}
      onEditTrial={id => calls.push(`trial:${id}`)}
    />
  );
  return { ...utils, calls };
}

const assign = () => screen.getByRole('button', { name: 'Assign judges to classes' });
const leave = () => screen.getAllByRole('button', { name: /Edit trial$/ })[0]!;
const renameShow = async (user: ReturnType<typeof renderPanel>['user']) =>
  user.type(screen.getByLabelText(/show name/i), ' Classic');

const save = () => screen.getByRole('button', { name: 'Save Changes' });

beforeEach(() => {
  saveWifi.mockReset();
});

describe('one Save Changes (MYK9-3697)', () => {
  it('writes the show and what a card holds, and the card has no button of its own', async () => {
    const onSave = vi.fn();
    const { user, calls } = renderPanel({ onSave });
    await renameShow(user);
    await user.type(screen.getByLabelText('Network Name'), 'ClubWiFi');
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
    await user.click(save());
    await waitFor(() => expect(calls).toEqual(['save', 'close']));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: 'Heartland Classic' }));
    expect(saveWifi).toHaveBeenCalledWith('ClubWiFi', '');
  });

  it('saves a change made only in a card', async () => {
    const onSave = vi.fn();
    const { user, calls } = renderPanel({ onSave });
    await user.type(screen.getByLabelText('Network Name'), 'ClubWiFi');
    await user.click(save());
    await waitFor(() => expect(calls).toEqual(['close']));
    expect(saveWifi).toHaveBeenCalledWith('ClubWiFi', '');
    expect(onSave).not.toHaveBeenCalled();
  });

  it('holds the form still while the writes run, so nothing typed misses the Save', async () => {
    let finish = () => {};
    saveWifi.mockReturnValue(new Promise<void>(resolve => (finish = resolve)));
    const { user, calls } = renderPanel();
    const network = screen.getByLabelText('Network Name');
    await user.type(network, 'ClubWiFi');
    expect(network.closest('[inert]')).toBeNull();
    await user.click(save());
    await waitFor(() => expect(network.closest('[inert]')).not.toBeNull());
    finish();
    await waitFor(() => expect(calls).toEqual(['close']));
  });

  it('stays open, keeping the typing, when a card does not save', async () => {
    saveWifi.mockRejectedValue(new Error('offline'));
    const { user, calls } = renderPanel();
    await user.type(screen.getByLabelText('Network Name'), 'ClubWiFi');
    await user.click(save());
    await waitFor(() => expect(saveWifi).toHaveBeenCalled());
    expect(calls).toEqual([]);
    expect(screen.getByLabelText('Network Name')).toHaveValue('ClubWiFi');
  });
});

describe('Assign judges to classes (MYK9-3698)', () => {
  it('closes and opens the panel straight away when nothing is unsaved', async () => {
    const { user, calls } = renderPanel();
    await user.click(assign());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(calls).toEqual(['close', 'assign']);
  });

  it('asks to save first, with no way past it that leaves edits unsaved', async () => {
    const { user, calls } = renderPanel();
    await renameShow(user);
    await user.click(assign());
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Save your changes first?');
    expect(screen.queryByRole('button', { name: /without saving/ })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Stay here' }));
    expect(calls).toEqual([]);
    expect(screen.getByLabelText(/show name/i)).toHaveValue('Heartland Classic');
  });

  it('saves, then opens the panel, on Save and assign judges', async () => {
    const onSave = vi.fn();
    const { user, calls } = renderPanel({ onSave });
    await renameShow(user);
    await user.click(assign());
    await user.click(screen.getByRole('button', { name: 'Save and assign judges' }));
    await waitFor(() => expect(calls).toEqual(['save', 'close', 'assign']));
  });
});

describe('leaving Edit show (to a trial)', () => {
  it('goes straight there when nothing is unsaved', async () => {
    const { user, calls } = renderPanel();
    await user.click(leave());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(calls).toEqual(['close', 'trial:t1']);
  });

  it('asks about unsaved changes, and Stay here keeps them', async () => {
    const { user, calls } = renderPanel();
    await renameShow(user);
    await user.click(leave());
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Save your changes first?');
    await user.click(screen.getByRole('button', { name: 'Stay here' }));
    expect(calls).toEqual([]);
    expect(screen.getByLabelText(/show name/i)).toHaveValue('Heartland Classic');
  });

  it('saves, then goes, on Save and open trial', async () => {
    const onSave = vi.fn();
    const { user, calls } = renderPanel({ onSave });
    await renameShow(user);
    await user.click(leave());
    await user.click(screen.getByRole('button', { name: 'Save and open trial' }));
    await waitFor(() => expect(calls).toEqual(['save', 'close', 'trial:t1']));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: 'Heartland Classic' }));
  });

  it('stays in Edit show when the save fails', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('offline'));
    const { user, calls } = renderPanel({ onSave });
    await renameShow(user);
    await user.click(leave());
    await user.click(screen.getByRole('button', { name: 'Save and open trial' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(calls).toEqual(['save']);
    expect(screen.getByLabelText(/show name/i)).toHaveValue('Heartland Classic');
  });

  it('goes without saving when asked to', async () => {
    const { user, calls } = renderPanel();
    await renameShow(user);
    await user.click(leave());
    await user.click(screen.getByRole('button', { name: 'Open trial without saving' }));
    expect(calls).toEqual(['close', 'trial:t1']);
  });

  it('saves a card with the show, then goes', async () => {
    const { user, calls } = renderPanel();
    await user.type(screen.getByLabelText('Network Name'), 'ClubWiFi');
    await user.click(leave());
    await user.click(screen.getByRole('button', { name: 'Save and open trial' }));
    await waitFor(() => expect(calls).toEqual(['close', 'trial:t1']));
    expect(saveWifi).toHaveBeenCalledWith('ClubWiFi', '');
  });

  it('counts a card typed into and then cleared as saved already', async () => {
    const { user, calls } = renderPanel();
    const network = screen.getByLabelText('Network Name');
    await user.type(network, 'x');
    await user.clear(network);
    await user.click(leave());
    expect(calls).toEqual(['close', 'trial:t1']);
  });

  it('asks before Cancel drops a card that was not saved', async () => {
    const { user, calls } = renderPanel();
    await user.type(screen.getByLabelText('Network Name'), 'ClubWiFi');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Discard changes?');
    expect(calls).toEqual([]);
  });
});
