/**
 * MYK9-2700: the Show Desk scoresheet asks for a judge-set class's max time
 * before the first score, as ringside does, through the same MaxTimeDialog.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { useEffect } from 'react';
import { act, render, screen, waitFor } from '@/test/utils/testUtils';

const sheetReplicas = vi.hoisted(() => {
  const listeners = new Set<() => void>();
  return {
    trial: { id: 't1', showId: 's1' } as Record<string, unknown> | null,
    show: { id: 's1' } as Record<string, unknown> | null,
    listeners,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
});
const replica = vi.hoisted(() => {
  const rows = new Map<string, Record<string, unknown>>();
  return {
    rows,
    getClassById: vi.fn(async (id: string) => rows.get(id) ?? null),
    subscribe: vi.fn(() => () => undefined),
  };
});
vi.mock('@/services/replication', () => ({
  replicatedTrialsTable: {
    getTrialById: vi.fn(async () => sheetReplicas.trial),
    subscribe: sheetReplicas.subscribe,
  },
  replicatedShowsTable: {
    get: vi.fn(async () => sheetReplicas.show),
    subscribe: sheetReplicas.subscribe,
  },
  replicatedClassesTable: {
    getClassById: replica.getClassById,
    subscribe: replica.subscribe,
  },
}));

const access = vi.hoisted(() => ({ canManageClasses: true }));
vi.mock('@/features/at-show/useRingsideEffectiveRole', () => ({
  useRingsideEffectiveRole: () => ({
    showRole: undefined,
    hasPermission: () => access.canManageClasses,
  }),
}));
vi.mock('@/features/at-show/useJudgeAssignedToClass', () => ({
  useJudgeAssignedToClass: () => ({ status: 'not-applicable' }),
}));
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { is_anonymous: false } }),
}));
const sheetKey = vi.hoisted(() => ({ lookup: vi.fn() }));
vi.mock('./types', () => ({ scoresheetKeyForClass: sheetKey.lookup }));

const dialogProps = vi.hoisted(() => ({ latest: null as Record<string, unknown> | null }));
vi.mock('@/features/at-show/slots/MaxTimeDialog', () => ({
  MaxTimeDialog: (props: Record<string, unknown>) => {
    dialogProps.latest = props;
    return props.isOpen ? <div role="dialog">Max Time</div> : null;
  },
}));

import { useDeskMaxTimeGate } from './useDeskMaxTimeGate';

const judgeSet = { min: 60, max: 180, forElement: 'Interior', forLevel: 'Novice' };

function seed(over: Record<string, unknown> = {}) {
  replica.rows.set('c1', {
    id: 'c1',
    name: 'Interior Novice B',
    trialId: 't1',
    element: 'Interior',
    level: 'Novice',
    classStatus: 'upcoming',
    areaCount: 2,
    timeLimitRule: judgeSet,
    ...over,
  });
}

function setup(ready = true) {
  const gateRef: { current: ReturnType<typeof useDeskMaxTimeGate> | null } = { current: null };
  function Harness() {
    const value = useDeskMaxTimeGate('c1', 'show-1', ready);
    useEffect(() => {
      gateRef.current = value;
    });
    return <>{value.dialog}</>;
  }
  render(<Harness />);
  return gateRef;
}

describe('useDeskMaxTimeGate (MYK9-2700)', () => {
  beforeEach(() => {
    replica.rows.clear();
    access.canManageClasses = true;
    dialogProps.latest = null;
    sheetReplicas.trial = { id: 't1', showId: 's1' };
    sheetReplicas.show = { id: 's1' };
    sheetReplicas.listeners.clear();
    sheetKey.lookup.mockReset();
    sheetKey.lookup.mockResolvedValue('AKC_SCENT_WORK');
  });

  it('blocks scoring and opens Set Max Time with the required banner', async () => {
    seed();
    const gate = setup();
    await waitFor(() => expect(gate.current?.blocking).toBe(true));
    await waitFor(() => expect(screen.getByRole('dialog')).toBeTruthy());
    expect(dialogProps.latest).toMatchObject({
      isOpen: true,
      showWarning: true,
      classData: {
        id: 'c1',
        class_name: 'Interior Novice B',
        element: 'Interior',
        level: 'Novice',
        per_area_times: true,
      },
    });
  });

  it('reopens the dialog after Cancel through reopen', async () => {
    seed();
    const gate = setup();
    await waitFor(() => expect(dialogProps.latest?.isOpen).toBe(true));
    act(() => (dialogProps.latest?.onClose as () => void)());
    await waitFor(() => expect(dialogProps.latest?.isOpen).toBe(false));
    expect(gate.current?.blocking).toBe(true);
    act(() => gate.current?.reopen());
    await waitFor(() =>
      expect(dialogProps.latest).toMatchObject({ isOpen: true, showWarning: true })
    );
  });

  it('does not block once the class has a saved time', async () => {
    seed({ timeLimitSeconds: 180 });
    const gate = setup();
    await waitFor(() => expect(replica.getClassById).toHaveBeenCalled());
    expect(gate.current?.blocking).toBe(false);
    expect(gate.current?.dialog).toBeNull();
  });

  it('does not block a rulebook (fixed) time class', async () => {
    seed({
      element: 'Container',
      timeLimitRule: { fixed: 120, forElement: 'Container', forLevel: 'Novice' },
    });
    const gate = setup();
    await waitFor(() => expect(replica.getClassById).toHaveBeenCalled());
    expect(gate.current?.blocking).toBe(false);
  });

  it('does not hold someone who cannot set the max time', async () => {
    seed();
    access.canManageClasses = false;
    const gate = setup();
    await waitFor(() => expect(replica.getClassById).toHaveBeenCalled());
    expect(gate.current?.blocking).toBe(false);
    expect(gate.current?.dialog).toBeNull();
  });

  it('keeps the dialog shut until the timing lookup answers, then asks per area', async () => {
    seed();
    let answer: (key: string) => void = () => undefined;
    sheetKey.lookup.mockReturnValue(new Promise<string>(resolve => (answer = resolve)));
    const gate = setup();
    await waitFor(() => expect(gate.current?.blocking).toBe(true));
    expect(dialogProps.latest?.isOpen).toBe(false);
    await act(async () => answer('AKC_SCENT_WORK'));
    await waitFor(() => expect(dialogProps.latest?.isOpen).toBe(true));
    expect(dialogProps.latest).toMatchObject({ classData: { per_area_times: true } });
  });

  it('stays pending on a cold device until the trial and show arrive, then asks per area', async () => {
    seed();
    sheetReplicas.trial = null;
    sheetReplicas.show = null;
    const gate = setup();
    await waitFor(() => expect(gate.current?.blocking).toBe(true));
    await waitFor(() => expect(sheetReplicas.listeners.size).toBeGreaterThan(0));
    expect(sheetKey.lookup).not.toHaveBeenCalled();
    expect(dialogProps.latest?.isOpen).toBe(false);
    expect(gate.current?.lookupFailed).toBe(false);
    expect(gate.current?.lookupPending).toBe(true);

    sheetReplicas.trial = { id: 't1', showId: 's1' };
    sheetReplicas.show = { id: 's1' };
    act(() => sheetReplicas.listeners.forEach(listener => listener()));
    await waitFor(() => expect(dialogProps.latest?.isOpen).toBe(true));
    expect(dialogProps.latest).toMatchObject({ classData: { per_area_times: true } });
  });

  it('opens the one-input form for a one-area class without waiting for the show', async () => {
    seed({ areaCount: 1 });
    sheetReplicas.trial = null;
    sheetReplicas.show = null;
    const gate = setup();
    await waitFor(() => expect(dialogProps.latest?.isOpen).toBe(true));
    expect(sheetKey.lookup).not.toHaveBeenCalled();
    expect(gate.current?.lookupPending).toBe(false);
    expect(dialogProps.latest).toMatchObject({ classData: { per_area_times: false } });
  });

  it('treats a loaded class with no area count as one area, but waits for a class that has not arrived', async () => {
    seed({ areaCount: undefined });
    sheetReplicas.trial = null;
    sheetReplicas.show = null;
    const gate = setup();
    await waitFor(() => expect(dialogProps.latest?.isOpen).toBe(true));
    expect(sheetKey.lookup).not.toHaveBeenCalled();
    expect(gate.current?.lookupPending).toBe(false);
    expect(dialogProps.latest).toMatchObject({ classData: { per_area_times: false } });
  });

  it('does not ask before the class has arrived', async () => {
    const gate = setup();
    await waitFor(() => expect(replica.getClassById).toHaveBeenCalled());
    expect(gate.current?.blocking).toBe(false);
    expect(dialogProps.latest?.isOpen ?? false).toBe(false);
  });

  it('says the lookup failed and asks again from reopen', async () => {
    seed();
    sheetKey.lookup.mockRejectedValueOnce(new Error('offline'));
    const gate = setup();
    await waitFor(() => expect(gate.current?.lookupFailed).toBe(true));
    expect(dialogProps.latest?.isOpen).toBe(false);
    act(() => gate.current?.reopen());
    await waitFor(() => expect(dialogProps.latest?.isOpen).toBe(true));
    expect(gate.current?.lookupFailed).toBe(false);
  });

  it('waits for the page to finish loading before asking', async () => {
    seed();
    setup(false);
    await waitFor(() => expect(replica.getClassById).toHaveBeenCalled());
    expect(dialogProps.latest?.isOpen ?? false).toBe(false);
  });
});
