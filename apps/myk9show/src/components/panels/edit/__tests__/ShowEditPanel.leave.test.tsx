/**
 * MYK9-3680: leaving Edit show asks only when something typed would be lost.
 */
import { describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { VenueWifiCard } from '@/components/secretary/VenueWifiCard';
import { ShowEditPanel } from '../ShowEditPanel';

vi.mock('@/hooks/queries/useJudgesWithQualifications', () => ({
  useJudgesWithQualifications: () => ({ data: [] }),
}));

// The real Wi-Fi card stands in for the venue cards: one of the cards with its own Save.
vi.mock('@/components/shows/ShowDetails/ShowSettingsCards', () => ({
  ShowSettingsCards: () => (
    <VenueWifiCard showId="show-1" network="" password="" onSave={vi.fn()} />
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
    />
  );
  return { ...utils, calls };
}

const assign = () => screen.getByRole('button', { name: 'Assign judges to classes' });
const renameShow = async (user: ReturnType<typeof renderPanel>['user']) =>
  user.type(screen.getByLabelText(/show name/i), ' Classic');

describe('leaving Edit show to assign judges', () => {
  it('goes straight there when nothing is unsaved', async () => {
    const { user, calls } = renderPanel();
    await user.click(assign());
    expect(screen.queryByRole('alertdialog')).toBeNull();
    expect(calls).toEqual(['close', 'assign']);
  });

  it('asks about unsaved changes, and Stay here keeps them', async () => {
    const { user, calls } = renderPanel();
    await renameShow(user);
    await user.click(assign());
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Save your changes first?');
    await user.click(screen.getByRole('button', { name: 'Stay here' }));
    expect(calls).toEqual([]);
    expect(screen.getByLabelText(/show name/i)).toHaveValue('Heartland Classic');
  });

  it('saves, then goes, on Save and assign judges', async () => {
    const onSave = vi.fn();
    const { user, calls } = renderPanel({ onSave });
    await renameShow(user);
    await user.click(assign());
    await user.click(screen.getByRole('button', { name: 'Save and assign judges' }));
    await waitFor(() => expect(calls).toEqual(['save', 'close', 'assign']));
    expect(onSave).toHaveBeenCalledWith(expect.objectContaining({ name: 'Heartland Classic' }));
  });

  it('stays in Edit show when the save fails', async () => {
    const onSave = vi.fn().mockRejectedValue(new Error('offline'));
    const { user, calls } = renderPanel({ onSave });
    await renameShow(user);
    await user.click(assign());
    await user.click(screen.getByRole('button', { name: 'Save and assign judges' }));
    await waitFor(() => expect(onSave).toHaveBeenCalled());
    expect(calls).toEqual(['save']);
    expect(screen.getByLabelText(/show name/i)).toHaveValue('Heartland Classic');
  });

  it('goes without saving when asked to', async () => {
    const { user, calls } = renderPanel();
    await renameShow(user);
    await user.click(assign());
    await user.click(screen.getByRole('button', { name: 'Assign judges without saving' }));
    expect(calls).toEqual(['close', 'assign']);
  });

  it('names a card with its own Save and takes her to it', async () => {
    const { user, calls } = renderPanel();
    const network = screen.getByLabelText('Network Name');
    await user.type(network, 'ClubWiFi');
    await user.click(assign());
    const dialog = screen.getByRole('alertdialog');
    expect(dialog).toHaveTextContent('Save Venue Wi-Fi first?');
    expect(screen.queryByRole('button', { name: 'Save and assign judges' })).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Take me there' }));
    expect(calls).toEqual([]);
    await waitFor(() => expect(network).toHaveFocus());
  });

  it('counts a card typed into and then cleared as saved already', async () => {
    const { user, calls } = renderPanel();
    const network = screen.getByLabelText('Network Name');
    await user.type(network, 'x');
    await user.clear(network);
    await user.click(assign());
    expect(calls).toEqual(['close', 'assign']);
  });

  it('asks before Cancel drops a card that was not saved', async () => {
    const { user, calls } = renderPanel();
    await user.type(screen.getByLabelText('Network Name'), 'ClubWiFi');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.getByRole('alertdialog')).toHaveTextContent('Discard changes?');
    expect(calls).toEqual([]);
  });
});
