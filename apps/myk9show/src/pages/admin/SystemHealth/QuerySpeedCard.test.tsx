import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { QuerySpeedRow } from '@/features/admin-system-health/querySpeedSelectors';

const state = vi.hoisted(() => ({
  value: {} as { data?: QuerySpeedRow[]; isLoading: boolean; error: unknown; refetch: () => void },
}));
vi.mock('@/features/admin-system-health/useQuerySpeedSnapshots', () => ({
  useQuerySpeedSnapshots: () => state.value,
}));

import { QuerySpeedCard } from './QuerySpeedCard';

/** A night: `calls` and `totalMs` are what happened since the previous snapshot. */
const row = (night: number, calls: number | null, totalMs: number | null): QuerySpeedRow => ({
  queryid: 'q1',
  captured_at: `2026-12-0${night}T06:50:00Z`,
  label: 'Sync read: armbands (ids only)',
  delta_calls: calls,
  delta_total_ms: totalMs,
});

describe('QuerySpeedCard', () => {
  beforeEach(() => {
    state.value = { data: [], isLoading: false, error: null, refetch: vi.fn() };
  });

  it('says there are no snapshots yet rather than showing an empty table', () => {
    render(<QuerySpeedCard />);
    expect(screen.getByText(/No snapshots yet/)).toBeInTheDocument();
  });

  it('needs a second night before comparing', () => {
    state.value.data = [row(1, null, null)];
    render(<QuerySpeedCard />);
    expect(screen.getByText(/Comparing needs a second night/)).toBeInTheDocument();
  });

  it('says the read failed instead of showing nothing slow', () => {
    state.value = { isLoading: false, error: new Error('boom'), refetch: vi.fn() };
    render(<QuerySpeedCard />);
    expect(screen.getByText(/Couldn.t read the query times/)).toBeInTheDocument();
  });

  it('warns when the newest snapshot is stale instead of calling it last night', () => {
    state.value.data = [
      row(1, null, null),
      row(2, 100, 40000),
      row(3, 100, 40000),
      row(4, 100, 5000),
    ];
    render(<QuerySpeedCard />);
    expect(
      screen.getByText(/days old, so these numbers are not from last night/)
    ).toBeInTheDocument();
  });

  it('shows the latest mean, call count and the drop against earlier nights', () => {
    state.value.data = [
      row(1, null, null),
      row(2, 100, 40000),
      row(3, 100, 40000),
      row(4, 100, 5000),
    ];
    render(<QuerySpeedCard />);
    expect(screen.getByText('Sync read: armbands (ids only)')).toBeInTheDocument();
    expect(screen.getByText(/50\.0 ms/)).toBeInTheDocument();
    expect(screen.getByText(/was 400 ms/)).toBeInTheDocument();
    expect(screen.getByText('100 calls')).toBeInTheDocument();
    expect(screen.getByText(/↓ 88% faster/)).toBeInTheDocument();
  });
});
