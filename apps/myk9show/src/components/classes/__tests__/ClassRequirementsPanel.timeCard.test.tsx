/**
 * MYK9-2429: Class details' Requirements panel shows the class's one time card (the saved time,
 * else the rule's fixed time, else "Not set" with the judge's range), as Ringside and Show Desk
 * do, and keeps the rule's time for a class not on this device.
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import type { ClassRequirements } from '@/hooks/queries/useClassRequirements';

const replica = vi.hoisted(() => {
  const rows = new Map<string, Record<string, unknown>>();
  return {
    rows,
    getClassById: vi.fn(async (id: string) => rows.get(id) ?? null),
    subscribe: vi.fn(() => () => undefined),
  };
});
vi.mock('@/services/replication', () => ({
  replicatedClassesTable: { getClassById: replica.getClassById, subscribe: replica.subscribe },
}));

const rules = vi.hoisted(() => ({
  requirements: null as ClassRequirements | null,
}));
vi.mock('@/hooks/queries/useClassRequirements', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/queries/useClassRequirements')>()),
  useClassRequirements: () => ({ requirements: rules.requirements, isLoading: false, error: null }),
}));

import { ClassRequirementsPanel } from '../ClassRequirementsPanel';

function ruleRequirements(over: Partial<ClassRequirements> = {}): ClassRequirements {
  return {
    organization: 'AKC',
    element: 'Interior',
    level: 'Master',
    hides: '2-6',
    distractions: '0',
    time_limit_text: '1:00–3:00',
    time_type: 'range',
    area_count: 1,
    hides_known: false,
    has_blank: false,
    timer_mode: 'single',
    odors: [],
    ...over,
  };
}

const rangeRule = {
  min: 60,
  max: 180,
  forElement: 'Interior',
  forLevel: 'Master',
  display: { areaCount: 1, hidesKnown: false, hasBlank: false, odors: [] },
};

function seed(over: Record<string, unknown> = {}) {
  replica.rows.set('c1', {
    id: 'c1',
    element: 'Interior',
    level: 'Master',
    areaCount: 1,
    timeLimitRule: rangeRule,
    ...over,
  });
}

function renderPanel(classId: string | undefined = 'c1') {
  return render(
    <ClassRequirementsPanel
      open
      onClose={vi.fn()}
      organization="AKC"
      element="Interior"
      level="Master"
      classId={classId}
    />
  );
}

async function timeValue(): Promise<string | null | undefined> {
  const label = await screen.findByText('Time Limit');
  return label.nextElementSibling?.textContent;
}

describe('Class details Requirements time card (MYK9-2429)', () => {
  beforeEach(() => {
    replica.rows.clear();
    rules.requirements = ruleRequirements();
  });

  it('shows the time the judge set, not the rule range', async () => {
    seed({ timeLimitSeconds: 150 });
    renderPanel();
    expect(await timeValue()).toBe('2:30');
    expect(screen.queryByText(/Judge sets within/)).not.toBeInTheDocument();
    expect(screen.queryByText('1:00–3:00')).not.toBeInTheDocument();
  });

  it('says Not set with the judge range while nothing is saved', async () => {
    seed();
    renderPanel();
    expect(await timeValue()).toBe('Not set');
    expect(screen.getByText('Judge sets within 1:00–3:00')).toBeInTheDocument();
  });

  it("shows a fixed rule's time when nothing is saved", async () => {
    rules.requirements = ruleRequirements({ time_limit_text: '2:00', time_type: 'fixed' });
    seed({ timeLimitRule: { ...rangeRule, min: undefined, max: undefined, fixed: 120 } });
    renderPanel();
    expect(await timeValue()).toBe('2:00');
    expect(screen.queryByText(/Judge sets within/)).not.toBeInTheDocument();
  });

  it('shows each area of a multi-area class', async () => {
    seed({
      areaCount: 3,
      timeLimitSeconds: 90,
      timeLimitArea2Seconds: 120,
      timeLimitArea3Seconds: 150,
    });
    renderPanel();
    expect(await timeValue()).toBe('Area 1 1:30 · Area 2 2:00 · Area 3 2:30');
  });

  it('shows the time card even when the rulebook has no row for the class', async () => {
    rules.requirements = null;
    seed({ timeLimitSeconds: 150 });
    renderPanel();
    expect(await timeValue()).toBe('2:30');
    expect(
      screen.queryByText('No requirements found for this class configuration')
    ).not.toBeInTheDocument();
  });

  it("keeps the rule's time for a class not on this device", async () => {
    renderPanel();
    expect(await timeValue()).toBe('1:00–3:00');
    expect(screen.getByText('Judge sets within range')).toBeInTheDocument();
  });
});
