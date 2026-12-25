/**
 * MYK9-3496: the public blank carries only trials that still have a class to enter. A trial
 * whose classes are all cancelled must not print (the blank shows a classless trial as fully
 * open), and with nothing to enter there is no "Entry blank" section at all.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import type { Trial } from '@/components/trials/types/trial.types';
import type { Show } from '@/types/show-types';
import { PublicEntryBlank } from '../PublicEntryBlank';

const reads = vi.hoisted(() => ({ classes: vi.fn(), blank: vi.fn() }));

vi.mock('@/services/database/classes/publicReads', () => ({
  getPublicEntryBlankClasses: reads.classes,
}));
vi.mock('../publicJudges', () => ({ usePublicShowJudges: () => ({ data: [] }) }));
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

function renderBlank(trials: Trial[]) {
  return render(
    <PublicEntryBlank
      show={{ id: 'show-1', name: 'Fall Trial' } as Show}
      style="monogram"
      trials={trials}
      secretary={undefined}
      methods={{ mail: false, email: true }}
    />
  );
}

describe('PublicEntryBlank (MYK9-3496)', () => {
  beforeEach(() => {
    reads.classes.mockReset();
    reads.blank.mockReset();
  });

  it('leaves out a trial whose classes are all cancelled, and its registry', async () => {
    reads.classes.mockResolvedValue([klass('t1'), klass('t2', 'cancelled')]);
    renderBlank([trial('t1'), trial('t2', 'UKC')]);

    expect(
      await screen.findByRole('button', { name: 'Download entry blank (PDF)' })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(1);
    const { trials } = reads.blank.mock.lastCall![0] as { trials: { id: string }[] };
    expect(trials.map(t => t.id)).toEqual(['t1']);
  });

  it('renders no section when there is nothing to enter', async () => {
    reads.classes.mockResolvedValue([klass('t1', 'cancelled')]);
    renderBlank([trial('t1')]);

    await waitFor(() => expect(reads.classes).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Entry blank' })).not.toBeInTheDocument()
    );
  });

  it('wraps the download in its own section', async () => {
    reads.classes.mockResolvedValue([klass('t1')]);
    renderBlank([trial('t1')]);

    expect(await screen.findByRole('region', { name: 'Entry blank' })).toBeInTheDocument();
  });
});
