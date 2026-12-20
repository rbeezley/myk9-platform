import { describe, expect, it, vi } from 'vitest';
import { screen } from '@testing-library/react';

import { render } from '@/test/utils/testUtils';

import { EntryFormsStatusCard } from './EntryFormsStatusCard';

const card = vi.hoisted(() => ({ props: undefined as Record<string, unknown> | undefined }));

vi.mock('@/features/show-map/cockpit/EntryStatusCard', () => ({
  EntryStatusCard: (props: Record<string, unknown>) => {
    card.props = props;
    return <div data-testid="entry-status-card" />;
  },
}));
vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: (id: string) => ({ show: id === 'show-1' ? { id: 'show-1' } : undefined }),
}));
vi.mock('@/hooks/queries/useShowJudges', () => ({ useShowJudges: () => ({ data: [] }) }));
const schedule = vi.hoisted(() => ({ confirmed: true }));
vi.mock('./useShowDeskScheduleRead', () => ({
  useShowDeskScheduleRead: () => ({
    hasConfirmedSnapshot: schedule.confirmed,
    trials: [
      { id: 't2', showId: 'show-1', order: '2', trialDate: '2026-06-13' },
      { id: 't1', showId: 'show-1', order: '1', trialDate: '2026-06-12' },
      { id: 'other', showId: 'show-2', order: '1', trialDate: '2026-06-12' },
    ],
    trialClasses: {
      t1: [{ id: 'c1', element: 'Container', level: 'Novice', judgeName: 'Pat Donovan' }],
    },
  }),
}));

describe('EntryFormsStatusCard (MYK9-3246)', () => {
  it("gives the card this show's trials in order, its classes, and the Show Desk steps link", () => {
    render(<EntryFormsStatusCard showId="show-1" />);

    expect(screen.getByTestId('entry-status-card')).toBeInTheDocument();
    const props = card.props as {
      trials: { id: string }[];
      classes: { id: string; name: string; trialId: string }[];
      stepsHref: string;
    };
    expect(props.trials.map(trial => trial.id)).toEqual(['t1', 't2']);
    expect(props.classes).toEqual([
      expect.objectContaining({ id: 'c1', name: 'Container Novice', trialId: 't1' }),
    ]);
    expect(props.stepsHref).toBe('/shows/show-1/attention#publish-requirements');
  });

  it('waits for a confirmed schedule read before stating readiness', () => {
    schedule.confirmed = false;
    render(<EntryFormsStatusCard showId="show-1" />);
    expect(screen.queryByTestId('entry-status-card')).not.toBeInTheDocument();
    schedule.confirmed = true;
  });

  it('passes the late-entry reason and this page as the preview return', () => {
    render(<EntryFormsStatusCard showId="show-1" lateEntryReason="Show is closed" />);
    const props = card.props as { lateEntryReason: string; previewReturnTo: string };
    expect(props.lateEntryReason).toBe('Show is closed');
    expect(props.previewReturnTo).toBe('/');
  });

  it('renders nothing until the show is known', () => {
    render(<EntryFormsStatusCard showId="unknown" />);
    expect(screen.queryByTestId('entry-status-card')).not.toBeInTheDocument();
  });
});
