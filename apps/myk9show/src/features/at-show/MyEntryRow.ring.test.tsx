/**
 * MYK9-3294: the exhibitor's row in "Your dogs today" names the ring once the secretary posts
 * it, read from the class list row (`toAtShowClassSummary`), and says nothing until then.
 */
import { describe, expect, it, vi } from 'vitest';
import type { ClassEntry } from '@myk9/ringside';
import { render, screen } from '@/test/utils/testUtils';
import type { ReplicatedEntry } from '@/services/replication';
import { MyEntryRow } from './MyEntryRow';
import { buildMyAtShowEntryDetails, toAtShowClassSummary } from './myAtShowEntryDetails.helpers';

function classRow(ring?: string): ClassEntry {
  return {
    id: 'class-1',
    element: 'Container',
    level: 'Novice',
    section: 'A',
    class_name: 'Container Novice A',
    class_order: 1,
    judge_name: 'Jane Judge',
    entry_count: 4,
    completed_count: 0,
    class_status: 'no-status',
    is_favorite: false,
    dogs: [],
    ...(ring ? { ring } : {}),
  } as ClassEntry;
}

function renderRow(ring?: string) {
  const summary = toAtShowClassSummary(classRow(ring), 'America/Chicago', 'allowed');
  const entry: ReplicatedEntry = { id: 'e1', classId: 'class-1', dogCallName: 'Ranger' };
  const [detail] = buildMyAtShowEntryDetails(
    [entry],
    new Set(['e1']),
    new Map([['class-1', summary]]),
    new Map(),
    new Map()
  );
  if (!detail) throw new Error('no detail');
  render(
    <ul>
      <MyEntryRow
        showId="show-1"
        detail={detail}
        place={undefined}
        placeUpdatedAt={null}
        conflictLabel={undefined}
        onOpenClass={vi.fn()}
        onCheckIn={vi.fn()}
        checkInPending={false}
      />
    </ul>
  );
  return detail;
}

describe('MyEntryRow ring (MYK9-3294)', () => {
  it('names the posted ring', () => {
    expect(renderRow('3').ringLabel).toBe('Ring 3');
    expect(screen.getByText('Ring 3')).toBeInTheDocument();
  });

  it('shows a named ring as posted', () => {
    renderRow('Gym');
    expect(screen.getByText('Gym')).toBeInTheDocument();
  });

  it('says nothing about a ring until one is posted', () => {
    expect(renderRow().ringLabel).toBeNull();
    expect(screen.queryByText(/^Ring /)).not.toBeInTheDocument();
  });
});
