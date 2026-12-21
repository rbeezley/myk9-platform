/**
 * MYK9-3271: Review says what a cloned new show took from its source and what is copied on save.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { useWizardStore } from '@/store/wizardStore';
import { useShowStore } from '@/store/showStore';
import type { Show } from '@/types/show-types';
import { ReviewCloneCopy } from '../ReviewCloneCopy';

const network = vi.hoisted(() => ({ online: true }));
vi.mock('@/hooks/useNetworkStatus', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useNetworkStatus')>()),
  useIsOnline: () => network.online,
}));

const source = {
  id: 'source-show',
  name: 'Heartland Spring 2026',
  clubId: 'club-1',
  location: 'Heartland Park',
  latitude: 36.1,
  longitude: -95.9,
} as unknown as Show;

function draft(overrides: {
  cloneSourceShowId?: string | null;
  location?: string;
  latitude?: number | null;
  editBaselineJudgeIds?: string[] | null;
}) {
  const { cloneSourceShowId = 'source-show', editBaselineJudgeIds = null, ...show } = overrides;
  useWizardStore.setState({
    cloneSourceShowId,
    editBaselineJudgeIds,
    show: {
      ...useWizardStore.getState().show,
      clubId: 'club-1',
      location: 'Heartland Park',
      latitude: 36.1,
      longitude: -95.9,
      ...show,
    },
  });
}

beforeEach(() => {
  network.online = true;
  useShowStore.setState({ shows: [source] });
});

describe('ReviewCloneCopy', () => {
  it('names the source, the copied pin and what is copied on save', () => {
    draft({});
    render(<ReviewCloneCopy />);
    expect(screen.getByText('Copied from Heartland Spring 2026')).toBeInTheDocument();
    expect(screen.getByText('Venue map pin: copied with the venue.')).toBeInTheDocument();
    expect(screen.getByText('Venue Wi-Fi, when the venue is the same')).toBeInTheDocument();
    expect(
      screen.getByText(
        "Withdrawal policy (not its cutoff date; check its wording for last year's dates)"
      )
    ).toBeInTheDocument();
    expect(screen.getByText('The club waivers it requires')).toBeInTheDocument();
  });

  it('says the Wi-Fi stays behind when the venue changed', () => {
    draft({ location: 'Tulsa Fairgrounds', latitude: null });
    render(<ReviewCloneCopy />);
    expect(
      screen.getByText(
        'Venue Wi-Fi: not copied, because this show is at a different venue or club.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByText('Venue map pin: copied with the venue.')).not.toBeInTheDocument();
  });

  it('says nothing is copied when saving offline', () => {
    network.online = false;
    draft({});
    render(<ReviewCloneCopy />);
    expect(
      screen.getByText(
        'You are offline, so saving now will not copy these settings. Save online to copy them, or set them afterwards:'
      )
    ).toBeInTheDocument();
  });

  it("says another club's show keeps its own withdrawal policy", () => {
    draft({});
    useWizardStore.setState({ show: { ...useWizardStore.getState().show, clubId: 'club-2' } });
    render(<ReviewCloneCopy />);
    expect(
      screen.getByText('Withdrawal policy: not copied, because this show is for another club.')
    ).toBeInTheDocument();
  });

  it('shows nothing for a show that was not cloned, or for an edit', () => {
    draft({ cloneSourceShowId: null });
    const { container, rerender } = render(<ReviewCloneCopy />);
    expect(container).toBeEmptyDOMElement();
    draft({ editBaselineJudgeIds: [] });
    rerender(<ReviewCloneCopy />);
    expect(screen.queryByTestId('review-clone-copy')).not.toBeInTheDocument();
  });
});
