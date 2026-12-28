import { screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { render } from '@/test/utils/testUtils';
import { buildSecretaryCockpitModel } from './secretaryCockpitModel';
import { SecretaryCockpitSchedule } from './SecretaryCockpitSchedule';
import type { SecretaryCockpitSnapshot } from './secretaryCockpitTypes';

const mocks = vi.hoisted(() => ({ classes: vi.fn() }));
vi.mock('@/services/database/waitlists', async importOriginal => ({
  ...(await importOriginal<typeof import('@/services/database/waitlists')>()),
  getClassesWithWaitlistCounts: mocks.classes,
}));

const snapshot: SecretaryCockpitSnapshot = {
  showId: 'show-1',
  timeZone: 'America/Chicago',
  registryId: 'AKC',
  now: new Date('2026-07-20T14:00:00.000Z'),
  printTrackingInUse: true,
  checklistInUse: true,
  trials: [
    { id: 't1', date: '2026-07-20', number: '1', order: 0 },
    { id: 't2', date: '2026-07-20', number: '2', order: 1 },
  ],
  classes: [],
};

const cls = (trialId: string, limit: number | null, accepted: number, waiting: number) => ({
  id: `${trialId}-${accepted}`,
  trial_id: trialId,
  trial: { id: trialId, max_total_entries: limit },
  accepted_count: accepted,
  waitlist_count: waiting,
});

function scheduleFor(manager: boolean) {
  const model = buildSecretaryCockpitModel(snapshot, {
    statuses: [],
    selectedDays: undefined,
    focusedClassId: undefined,
  });
  return (
    <SecretaryCockpitSchedule
      showId="show-1"
      model={model}
      sourceClasses={snapshot.classes}
      sourceTrials={snapshot.trials}
      filtered={false}
      onFocusClass={vi.fn()}
      renderTrialActions={manager ? () => null : undefined}
    />
  );
}

const renderFor = (manager: boolean) => render(scheduleFor(manager));

describe('Show Desk trial entry limit bar (MYK9-3672)', () => {
  beforeEach(() => {
    mocks.classes.mockReset().mockResolvedValue({
      data: [cls('t1', 60, 41, 1), cls('t1', 60, 19, 2), cls('t2', null, 30, 0)],
      error: null,
    });
  });

  it('shows a full trial with its waitlist link, and no bar on a trial without a limit', async () => {
    renderFor(true);
    expect(await screen.findByText(/60 of 60 entries/)).toHaveTextContent(
      '60 of 60 entries · Full'
    );
    expect(screen.getAllByText(/ of \d+ entries/)).toHaveLength(1);
    expect(screen.getByRole('link', { name: /3 waiting/ })).toHaveAttribute(
      'href',
      expect.stringMatching(/^\/shows\/show-1\/entries\?.*waitlist/)
    );
  });

  it('reads nothing for someone who cannot manage the show', () => {
    renderFor(false);
    expect(mocks.classes).not.toHaveBeenCalled();
  });

  it('drops the bar when the viewer stops managing the show, though the count is cached', async () => {
    const { rerender } = renderFor(true);
    expect(await screen.findByText(/60 of 60 entries/)).toBeInTheDocument();
    rerender(scheduleFor(false));
    expect(screen.queryByText(/60 of 60 entries/)).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /waiting/ })).not.toBeInTheDocument();
  });
});
