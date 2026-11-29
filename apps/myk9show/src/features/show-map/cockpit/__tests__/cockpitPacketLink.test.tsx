import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import { SecretaryCockpit } from '../SecretaryCockpit';
import type { SecretaryCockpitSnapshot } from '../secretaryCockpitTypes';

vi.mock('@/hooks/useElementWidth', () => ({
  useElementWidth: () => ({ ref: { current: null }, width: null }),
}));
vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowQuery: () => ({ data: { id: 'show-1', organization: 'AKC' } }),
}));
vi.mock('@/hooks/queries/useJudgesWithQualifications', () => ({
  useJudgesWithQualifications: () => ({ data: [] }),
}));
vi.mock('../trialPacket/TrialPacketPanel', () => ({
  TrialPacketPanel: ({ trialId, onClose }: { trialId: string; onClose: () => void }) => (
    <div role="dialog" aria-label="Trial packet">
      <p>Packet for {trialId}</p>
      <button type="button" onClick={onClose}>
        Close packet
      </button>
    </div>
  ),
}));

const snapshot: SecretaryCockpitSnapshot = {
  showId: 'show-1',
  timeZone: 'America/Chicago',
  registryId: 'AKC',
  now: new Date('2026-07-20T14:00:00.000Z'),
  printTrackingInUse: true,
  checklistInUse: true,
  trials: [{ id: 'trial-1', date: '2026-07-20', number: '1', order: 0 }],
  classes: [],
};

function Harness() {
  const [canManage, setCanManage] = useState(false);
  return (
    <>
      <SecretaryCockpit snapshot={snapshot} canManageShow={canManage} onCommand={vi.fn()} />
      <Link to="/shows/show-1?packet=trial-1">Paperwork link</Link>
      <button type="button" onClick={() => setCanManage(true)}>
        Permissions resolved
      </button>
      <p data-testid="search">{useLocation().search}</p>
    </>
  );
}

describe('the Ready for show day paperwork link, with the cockpit already mounted', () => {
  it('opens the packet panel when ?packet= appears, and clears it when the panel closes', async () => {
    const user = userEvent.setup();
    render(<Harness />, { initialRoute: '/shows/show-1' });
    await user.click(screen.getByRole('button', { name: 'Permissions resolved' }));
    expect(screen.queryByRole('dialog', { name: 'Trial packet' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Paperwork link' }));
    expect(await screen.findByText('Packet for trial-1')).toBeInTheDocument();
    expect(screen.getByTestId('search')).toHaveTextContent('packet=trial-1');

    await user.click(screen.getByRole('button', { name: 'Close packet' }));
    expect(screen.queryByText('Packet for trial-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('search')).toHaveTextContent('');
  });

  it('keeps the link until permissions resolve, then opens the panel', async () => {
    const user = userEvent.setup();
    render(<Harness />, { initialRoute: '/shows/show-1?packet=trial-1' });
    expect(screen.queryByText('Packet for trial-1')).not.toBeInTheDocument();
    expect(screen.getByTestId('search')).toHaveTextContent('packet=trial-1');

    await user.click(screen.getByRole('button', { name: 'Permissions resolved' }));
    expect(await screen.findByText('Packet for trial-1')).toBeInTheDocument();
  });
});

// MYK9-2075 / MYK9-2575: a class on the day gives the cockpit something to focus, so its
// normalizing effect rewrites the URL on arrival; the packet link must survive that rewrite.
const snapshotWithClass: SecretaryCockpitSnapshot = {
  ...snapshot,
  classes: [
    {
      id: 'class-1',
      trialId: 'trial-1',
      name: 'Container Novice',
      classOrder: 0,
      lifecycle: 'not-started',
      entryCount: 10,
      scoredCount: 0,
      actions: [],
      paperwork: [],
      entryRows: [],
      attention: [],
    },
  ],
};

function LinkHarness() {
  return (
    <>
      <SecretaryCockpit snapshot={snapshotWithClass} canManageShow onCommand={vi.fn()} />
      <Link to="/shows/show-1?day=2026-07-20&packet=trial-1">Print trial 1 paperwork</Link>
      <p data-testid="search">{useLocation().search}</p>
    </>
  );
}

describe('a ?day=&packet= link, through the cockpit URL normalization', () => {
  it('opens the packet panel and keeps it open after the cockpit rewrites the URL', async () => {
    const user = userEvent.setup();
    render(<LinkHarness />, { initialRoute: '/shows/show-1' });

    await user.click(screen.getByRole('link', { name: 'Print trial 1 paperwork' }));

    expect(await screen.findByText('Packet for trial-1')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('search')).toHaveTextContent('focus='));
    expect(screen.getByTestId('search')).toHaveTextContent('packet=trial-1');
    expect(screen.getByText('Packet for trial-1')).toBeInTheDocument();
  });
});
