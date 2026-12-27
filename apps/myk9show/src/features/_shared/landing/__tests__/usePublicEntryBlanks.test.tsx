/**
 * MYK9-3496: the public blank carries only trials that still have a class to enter. A trial
 * whose classes are all cancelled must not print (the blank shows a classless trial as fully
 * open), and with nothing to enter there is no "Entry blank" section at all.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { Trial } from '@/components/trials/types/trial.types';
import type { Show } from '@/types/show-types';
import { usePublicEntryBlanks } from '../usePublicEntryBlanks';

const reads = vi.hoisted(() => ({
  classes: vi.fn(),
  blank: vi.fn(),
  judges: [] as object[],
}));

vi.mock('@/services/database/classes/publicReads', () => ({
  getPublicEntryBlankClasses: reads.classes,
}));
vi.mock('../publicJudges', () => ({ usePublicShowJudges: () => ({ data: reads.judges }) }));
vi.mock('@/features/_shared/styledEntryBlankRegistry', () => ({
  STYLED_ENTRY_BLANK_BY_STYLE: {
    monogram: (props: { label: string }) => {
      reads.blank(props);
      return <button type="button">{props.label}</button>;
    },
  },
}));

const trial = (id: string, registryId = 'AKC') =>
  ({ id, showId: 'show-1', trialDate: '2099-02-01', trialNumber: '1', registryId }) as Trial;

const klass = (trialId: string, status: string | null = null) => ({
  id: `c-${trialId}`,
  trial_id: trialId,
  element: 'Container',
  level: 'Novice',
  entry_fee: 25,
  status,
});

function Harness({ trials }: { trials: Trial[] }) {
  const blanks = usePublicEntryBlanks({
    show: { id: 'show-1', name: 'Fall Trial' } as Show,
    style: 'monogram',
    trials,
    secretary: undefined,
    methods: { mail: false, email: true },
    timeZone: 'America/Chicago',
    enabled: true,
  });
  return (
    <>
      <output data-testid="count">{blanks.length}</output>
      {blanks}
    </>
  );
}

/** Lets the class read resolve and React Query deliver it. */
async function settleRead() {
  await act(async () => {
    await reads.classes.mock.results[0]!.value;
    await new Promise(resolve => setTimeout(resolve, 0));
  });
}

describe('usePublicEntryBlanks (MYK9-3496)', () => {
  beforeEach(() => {
    reads.classes.mockReset();
    reads.blank.mockReset();
    reads.judges = [];
  });

  it('leaves out cancelled trials and trials with every class cancelled', async () => {
    reads.classes.mockResolvedValue([klass('t1'), klass('t2', 'cancelled'), klass('t3')]);
    render(
      <Harness
        trials={[trial('t1'), trial('t2', 'UKC'), { ...trial('t3', 'UKC'), status: 'Cancelled' }]}
      />
    );

    expect(
      await screen.findByRole('button', { name: 'Download entry blank (PDF)' })
    ).toBeInTheDocument();
    expect(screen.getByTestId('count')).toHaveTextContent('1');
    const { trials, show } = reads.blank.mock.lastCall![0] as {
      trials: { id: string }[];
      show: { entry_window_time_zone: string };
    };
    expect(trials.map(t => t.id)).toEqual(['t1']);
    expect(show.entry_window_time_zone).toBe('America/Chicago');
  });

  it('leaves off a judge whose only class is cancelled', async () => {
    const judge = (firstName: string, classId: string) => ({
      firstName,
      lastName: 'Lee',
      trialId: 't1',
      classId,
    });
    reads.judges = [judge('Ann', 'c-gone'), judge('Bo', 'c-t1')];
    reads.classes.mockResolvedValue([klass('t1'), { ...klass('t1', 'cancelled'), id: 'c-gone' }]);
    render(<Harness trials={[trial('t1')]} />);

    await screen.findByRole('button', { name: 'Download entry blank (PDF)' });
    const { judges } = reads.blank.mock.lastCall![0] as { judges: object[] };
    expect(judges).toEqual([{ trial_id: 't1', judgeName: 'Bo Lee' }]);
  });

  it('says which trials still have a judge to be announced (MYK9-3644)', async () => {
    reads.judges = [{ firstName: 'Pat', lastName: 'Donovan', trialId: null, classId: 'c-t1' }];
    reads.classes.mockResolvedValue([klass('t1'), { ...klass('t1'), id: 'c-more' }, klass('t2')]);
    render(<Harness trials={[trial('t1'), trial('t2')]} />);

    await screen.findByRole('button', { name: 'Download entry blank (PDF)' });
    const { judges } = reads.blank.mock.lastCall![0] as { judges: object[] };
    expect(judges).toEqual([
      { trial_id: 't1', judgeName: 'Pat Donovan, some to be announced' },
      { trial_id: 't2', judgeName: 'Judge to be announced' },
    ]);
  });

  it('names each registry\u2019s file apart', async () => {
    reads.classes.mockResolvedValue([klass('t1'), klass('t2')]);
    render(<Harness trials={[trial('t1'), trial('t2', 'UKC')]} />);

    await screen.findByRole('button', { name: 'Download UKC entry blank (PDF)' });
    const names = reads.blank.mock.calls.map(([props]) => (props as { filename: string }).filename);
    expect(new Set(names)).toEqual(
      new Set(['fall-trial-akc-entry-blank.pdf', 'fall-trial-ukc-entry-blank.pdf'])
    );
  });

  it('offers nothing when there is nothing to enter', async () => {
    reads.classes.mockResolvedValue([klass('t1', 'cancelled')]);
    render(<Harness trials={[trial('t1')]} />);

    await settleRead();
    expect(screen.getByTestId('count')).toHaveTextContent('0');
  });
});
