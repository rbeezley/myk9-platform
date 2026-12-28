/**
 * MYK9-1100: ringside Requirements shows the class's rules from the shared
 * requirement cards, offline from the rule cached on the class, read live, and
 * leads with the class's saved max time, which opens Set Max Time for those who
 * can set it.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen, fireEvent } from '@/test/utils/testUtils';

const replica = vi.hoisted(() => {
  const rows = new Map<string, Record<string, unknown>>();
  const listeners = new Set<() => void>();
  return {
    rows,
    listeners,
    getClassById: vi.fn(async (id: string) => rows.get(id) ?? null),
    subscribe: vi.fn((listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
  };
});
vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { getClassById: replica.getClassById, subscribe: replica.subscribe },
}));

import { ClassRequirementsDialog } from './RequirementsDialog';

const classData = {
  id: 'c1',
  element: 'Interior',
  level: 'Master',
  class_name: 'Interior Master',
  entry_count: 12,
  registry: 'AKC',
  per_area_times: true,
};

const rule = {
  min: 60,
  max: 180,
  forElement: 'Interior',
  forLevel: 'Master',
  display: {
    hideFixed: null,
    hideMin: 2,
    hideMax: 6,
    hidesKnown: false,
    distractionMin: 1,
    distractionMax: 2,
    areaCount: 3,
    hasBlank: true,
    timerMode: 'single',
    odors: ['Birch', 'Anise', 'Clove'],
  },
};

function seed(over: Record<string, unknown> = {}) {
  replica.rows.set('c1', {
    id: 'c1',
    element: 'Interior',
    level: 'Master',
    areaCount: 3,
    hideCount: 4,
    timeLimitSeconds: 90,
    timeLimitArea2Seconds: 120,
    timeLimitArea3Seconds: 150,
    timeLimitRule: rule,
    ...over,
  });
}

describe('ringside ClassRequirementsDialog (MYK9-1100)', () => {
  beforeEach(() => {
    replica.rows.clear();
    replica.listeners.clear();
    seed();
  });

  it('shows the cached rule offline, led by the saved max time per area', async () => {
    render(<ClassRequirementsDialog isOpen onClose={vi.fn()} classData={classData} />);

    expect(await screen.findByText('Area 1 1:30 · Area 2 2:00 · Area 3 2:30')).toBeInTheDocument();
    // One time card: the saved times, with no second rule card beside them (MYK9-2362).
    expect(screen.queryByText('1:00–3:00')).not.toBeInTheDocument();
    expect(screen.getAllByText('Time Limit')).toHaveLength(1);
    // The rule's range, not the class's chosen total.
    expect(screen.getByText('2–6')).toBeInTheDocument();
    // AKC's odors come from the judge setup sheet, not the rule row (MYK9-3715).
    expect(screen.getByText('Birch, Anise, Clove and/or Cypress')).toBeInTheDocument();
    expect(screen.getByText('Blank Area')).toBeInTheDocument();
    expect(screen.getByText('Interior Master · 12 entries')).toBeInTheDocument();
  });

  it('falls back to the class values for a rule cached before display fields', async () => {
    seed({ timeLimitRule: { ...rule, display: undefined } });
    render(<ClassRequirementsDialog isOpen onClose={vi.fn()} classData={classData} />);
    expect(await screen.findByText('4')).toBeInTheDocument();
  });

  it('shows a max time saved elsewhere without reopening', async () => {
    render(<ClassRequirementsDialog isOpen onClose={vi.fn()} classData={classData} />);
    await screen.findByText(/Area 1 1:30/);

    seed({ timeLimitSeconds: 180 });
    await act(async () => replica.listeners.forEach(listener => listener()));

    expect(await screen.findByText(/Area 1 3:00/)).toBeInTheDocument();
  });

  it('opens Set Max Time from the max time card', async () => {
    const onSetMaxTime = vi.fn();
    render(
      <ClassRequirementsDialog
        isOpen
        onClose={vi.fn()}
        onSetMaxTime={onSetMaxTime}
        classData={classData}
      />
    );
    fireEvent.click(await screen.findByRole('button', { name: /set max time/i }));
    expect(onSetMaxTime).toHaveBeenCalled();
  });

  it('is read-only for someone who cannot set the time, and says Not set', async () => {
    seed({
      timeLimitSeconds: undefined,
      timeLimitArea2Seconds: undefined,
      timeLimitArea3Seconds: undefined,
    });
    render(<ClassRequirementsDialog isOpen onClose={vi.fn()} classData={classData} />);
    expect(await screen.findByText('Not set')).toBeInTheDocument();
    expect(screen.getByText('Judge sets within 1:00–3:00')).toBeInTheDocument();
    expect(screen.getAllByText('Time Limit')).toHaveLength(1);
    expect(screen.queryByRole('button', { name: /set max time/i })).not.toBeInTheDocument();
  });

  it('shows a rule that fixes the time once, never Not set (MYK9-2362)', async () => {
    seed({
      timeLimitSeconds: undefined,
      timeLimitArea2Seconds: undefined,
      timeLimitArea3Seconds: undefined,
      timeLimitRule: { ...rule, fixed: 120 },
    });
    render(
      <ClassRequirementsDialog
        isOpen
        onClose={vi.fn()}
        classData={{ ...classData, per_area_times: false }}
      />
    );
    expect(await screen.findByText('2:00')).toBeInTheDocument();
    expect(screen.getAllByText('Time Limit')).toHaveLength(1);
    expect(screen.queryByText('Not set')).not.toBeInTheDocument();
  });

  it('notes No 30-second warning only when the cached rule says so', async () => {
    seed({ timeLimitRule: { ...rule, thirtySecondWarning: false } });
    const { unmount } = render(
      <ClassRequirementsDialog isOpen onClose={vi.fn()} classData={classData} />
    );
    expect(await screen.findByText(/No 30-second warning/)).toBeInTheDocument();
    unmount();

    seed({ timeLimitRule: { ...rule, thirtySecondWarning: undefined } });
    render(<ClassRequirementsDialog isOpen onClose={vi.fn()} classData={classData} />);
    await screen.findByText(/Area 1 1:30/);
    expect(screen.queryByText(/No 30-second warning/)).not.toBeInTheDocument();
  });

  it('shows saved area 2 and 3 times even when area 1 is unset', async () => {
    seed({ timeLimitSeconds: undefined });
    render(<ClassRequirementsDialog isOpen onClose={vi.fn()} classData={classData} />);
    expect(
      await screen.findByText('Area 1 Not set \u00b7 Area 2 2:00 \u00b7 Area 3 2:30')
    ).toBeInTheDocument();
  });

  it('keeps Set Max Time reachable when the class is not on this device', async () => {
    replica.rows.clear();
    const onSetMaxTime = vi.fn();
    render(
      <ClassRequirementsDialog
        isOpen
        onClose={vi.fn()}
        onSetMaxTime={onSetMaxTime}
        classData={classData}
      />
    );
    expect(await screen.findByText(/aren.t on this device yet/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /set max time/i }));
    expect(onSetMaxTime).toHaveBeenCalled();
  });

  it('shows the search area size from the judge setup sheet (MYK9-1738)', async () => {
    render(<ClassRequirementsDialog isOpen onClose={vi.fn()} classData={classData} />);
    expect(await screen.findByText('Search Area Size')).toBeInTheDocument();
    expect(screen.getByText('3 areas, 600 to 1,000 sq ft total')).toBeInTheDocument();
  });

  it('shows a UKC class its UKC size', async () => {
    seed({
      level: 'Superior',
      timeLimitRule: { ...rule, forLevel: 'Superior' },
    });
    render(
      <ClassRequirementsDialog
        isOpen
        onClose={vi.fn()}
        classData={{ ...classData, level: 'Superior', registry: 'UKC' }}
      />
    );
    expect(await screen.findByText('2 areas: 100 to 200 and 300 to 400 sq ft')).toBeInTheDocument();
  });

  it('shows no size card for ASCA, which has no setup sheet', async () => {
    render(
      <ClassRequirementsDialog
        isOpen
        onClose={vi.fn()}
        classData={{ ...classData, registry: 'ASCA' }}
      />
    );
    await screen.findByText(/Area 1 1:30/);
    expect(screen.queryByText('Search Area Size')).not.toBeInTheDocument();
  });

  it('says 1 entry, not 1 entries', async () => {
    render(
      <ClassRequirementsDialog
        isOpen
        onClose={vi.fn()}
        classData={{ ...classData, entry_count: 1 }}
      />
    );
    expect(await screen.findByText('Interior Master \u00b7 1 entry')).toBeInTheDocument();
  });

  it("says when the max time was set, in the show's zone, and never offers Tap to set read-only (MYK9-2137)", async () => {
    seed({ timeLimitSetAt: '2024-03-05T20:14:00Z' });
    render(
      <ClassRequirementsDialog
        isOpen
        onClose={vi.fn()}
        classData={classData}
        timeZone="America/Chicago"
      />
    );
    expect(await screen.findByText(/set Mar 5, 2024, 2:14 PM/)).toBeInTheDocument();
    expect(screen.queryByText(/Tap to set/)).not.toBeInTheDocument();
  });

  it('says nothing about when for a class with no saved max time', async () => {
    seed({
      timeLimitSeconds: undefined,
      timeLimitArea2Seconds: undefined,
      timeLimitArea3Seconds: undefined,
      timeLimitSetAt: '2024-03-05T20:14:00Z',
    });
    render(
      <ClassRequirementsDialog
        isOpen
        onClose={vi.fn()}
        classData={classData}
        timeZone="America/Chicago"
      />
    );
    await screen.findByText('Not set');
    expect(screen.queryByText(/set Mar 5/)).not.toBeInTheDocument();
  });

  it('draws no blank subtitle when the class names no element, level or count (MYK9-2137)', async () => {
    replica.rows.clear();
    render(
      <ClassRequirementsDialog
        isOpen
        onClose={vi.fn()}
        showEntryCount={false}
        classData={{ ...classData, element: '', level: '' }}
      />
    );
    await screen.findByText(/aren.t on this device yet/);
    expect(screen.getByRole('dialog').querySelector('p:empty')).toBeNull();
    expect(screen.queryByText('·')).not.toBeInTheDocument();
  });

  it("follows the class's areas for per-area times only when the caller opts in", async () => {
    const { unmount } = render(
      <ClassRequirementsDialog
        isOpen
        onClose={vi.fn()}
        classData={{ ...classData, per_area_times: undefined }}
      />
    );
    expect(await screen.findByText('1:30')).toBeInTheDocument();
    unmount();
    render(
      <ClassRequirementsDialog
        isOpen
        onClose={vi.fn()}
        perAreaFromClass
        classData={{ ...classData, per_area_times: undefined }}
      />
    );
    expect(await screen.findByText(/Area 1 1:30/)).toBeInTheDocument();
  });
});
