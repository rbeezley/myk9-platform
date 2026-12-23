import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import { useTitleProgress } from '@/hooks/useTitleProgress';
import { useExhibitorResults } from './useExhibitorResults';

const mocks = vi.hoisted(() => ({
  filter: vi.fn(),
  isFilter: vi.fn(),
  range: vi.fn(),
  trialDates: vi.fn(),
  classInitials: vi.fn(),
  dogsQuery: vi.fn(),
  profile: vi.fn(),
  retryDogs: vi.fn(),
  dogs: [{ id: 'dog-a' }, { id: 'dog-b' }],
}));
vi.mock('@/hooks/useExhibitorProfile', () => ({ useExhibitorProfile: mocks.profile }));
vi.mock('./useDogsDatabase', () => ({ useDogsQuery: mocks.dogsQuery }));
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'trials') return { select: () => ({ in: mocks.trialDates }) };
      if (table === 'classes') return { select: () => ({ in: mocks.classInitials }) };
      const query = {
        select: () => query,
        in: (column: string, ids: string[]) => {
          mocks.filter(column, ids);
          return query;
        },
        eq: () => query,
        is: (column: string, value: unknown) => {
          mocks.isFilter(column, value);
          return query;
        },
        order: () => query,
        range: mocks.range,
      };
      return query;
    },
  },
}));
vi.mock('./useManualResultsDatabase', () => ({
  useQualifyingManualResultsQuery: () => ({ data: [], isLoading: false }),
}));
vi.mock('./useSportTemplates', () => ({
  useSportTemplatesQuery: () => ({ data: [], isLoading: false }),
  useAllSportTitlesQuery: () => ({ data: [], isLoading: false }),
}));

function Titles({ dogId = 'dog-a' }: { dogId?: string }) {
  const { isLoading } = useTitleProgress(dogId);
  return <p>{isLoading ? 'loading' : 'ready'}</p>;
}
function Results() {
  const { data, isError } = useExhibitorResults();
  return <p>{isError ? 'error' : data ? `results: ${data.length}` : 'loading'}</p>;
}
function ResultDate() {
  const { data, isError } = useExhibitorResults('dog-a');
  return <p>{isError ? 'error' : data ? data[0]?.showDate || 'no-date' : 'loading'}</p>;
}

function ResultInitials() {
  const { data } = useExhibitorResults('dog-a');
  return (
    <p>{data ? `initials: ${data.map(r => r.judgeSignedOffAt ?? 'none').join(',')}` : 'loading'}</p>
  );
}

function ResultOrder() {
  const { data } = useExhibitorResults('dog-a');
  return <p>{data ? `order: ${data.map(r => r.id).join(',')}` : 'loading'}</p>;
}

function ResultRegistries() {
  const { data } = useExhibitorResults('dog-a');
  const registries = data?.map(r => `${r.id}=${r.registryId ?? 'none'}`).sort();
  return <p>{registries ? `registries: ${registries.join(',')}` : 'loading'}</p>;
}

function ResultsState() {
  const { isLoading, isError, retry } = useExhibitorResults('dog-a');
  return (
    <>
      <p>{isError ? 'error' : isLoading ? 'loading' : 'ready'}</p>
      <button onClick={() => void retry()}>Retry</button>
    </>
  );
}

beforeEach(() => {
  mocks.profile.mockReturnValue({ isLoading: false });
  mocks.retryDogs.mockReset().mockResolvedValue(undefined);
  mocks.dogsQuery.mockReturnValue({
    data: mocks.dogs,
    isLoading: false,
    isError: false,
    refetch: mocks.retryDogs,
  });
  mocks.filter.mockClear();
  mocks.isFilter.mockClear();
  mocks.range.mockReset().mockResolvedValue({ data: [], error: null });
  mocks.trialDates.mockReset().mockResolvedValue({ data: [], error: null });
  mocks.classInitials.mockReset().mockResolvedValue({ data: [], error: null });
});

describe('exhibitor scored-result query scope', () => {
  // MYK9-2709: the result view has no judge's initials; they come from the class rows.
  it('reads the initials per class, and an unreadable class stays uninitialled', async () => {
    mocks.range.mockResolvedValueOnce({
      data: [
        {
          id: 'r1',
          dog_id: 'dog-a',
          class_id: 'c-signed',
          scoring_completed_at: '2026-09-26T15:00:00Z',
        },
        {
          id: 'r2',
          dog_id: 'dog-a',
          class_id: 'c-hidden',
          scoring_completed_at: '2026-09-26T09:00:00Z',
        },
      ],
      error: null,
    });
    mocks.classInitials.mockResolvedValueOnce({
      data: [{ id: 'c-signed', judge_signed_off_at: '2026-09-26T20:00:00Z' }],
      error: null,
    });
    render(<ResultInitials />);
    await screen.findByText('initials: 2026-09-26T20:00:00Z,none');
  });

  it('never reads soft-deleted entries (MYK9-1177)', async () => {
    render(<Results />);
    await screen.findByText('results: 0');
    expect(mocks.isFilter).toHaveBeenCalledWith('deleted_at', null);
  });

  it('breaks equal trial dates by scoring time, newest first, and sorts undated rows last', async () => {
    mocks.range.mockResolvedValueOnce({
      data: [
        {
          id: 'undated',
          dog_id: 'dog-a',
          trial_id: null,
          scoring_completed_at: '2026-10-09T00:00:00Z',
        },
        {
          id: 'early',
          dog_id: 'dog-a',
          trial_id: 't1',
          scoring_completed_at: '2026-09-26T09:00:00Z',
        },
        {
          id: 'late',
          dog_id: 'dog-a',
          trial_id: 't1',
          scoring_completed_at: '2026-09-26T15:00:00Z',
        },
      ],
      error: null,
    });
    mocks.trialDates.mockResolvedValueOnce({
      data: [{ id: 't1', date: '2026-09-26' }],
      error: null,
    });
    render(<ResultOrder />);
    await screen.findByText('order: late,early,undated');
  });

  it('lists the newest trial date first, not scoring order (MYK9-1177)', async () => {
    mocks.range.mockResolvedValueOnce({
      data: [
        {
          id: 'a',
          dog_id: 'dog-a',
          trial_id: 't-sep25',
          scoring_completed_at: '2026-09-27T00:00:00Z',
        },
        {
          id: 'b',
          dog_id: 'dog-a',
          trial_id: 't-sep26',
          scoring_completed_at: '2026-09-26T00:00:00Z',
        },
      ],
      error: null,
    });
    mocks.trialDates.mockResolvedValueOnce({
      data: [
        { id: 't-sep25', date: '2026-09-25' },
        { id: 't-sep26', date: '2026-09-26' },
      ],
      error: null,
    });
    render(<ResultDate />);
    await screen.findByText('2026-09-26');
  });

  it("carries each trial's registry, null when the trial cannot be read (MYK9-3360)", async () => {
    mocks.range.mockResolvedValueOnce({
      data: [
        { id: 'a', dog_id: 'dog-a', trial_id: 't-ukc' },
        { id: 'b', dog_id: 'dog-a', trial_id: 't-hidden' },
      ],
      error: null,
    });
    mocks.trialDates.mockResolvedValueOnce({
      data: [{ id: 't-ukc', date: '2026-09-25', registry_id: 'UKC' }],
      error: null,
    });
    render(<ResultRegistries />);
    await screen.findByText('registries: a=UKC,b=none');
  });

  it('stays loading until the owned-dog roster resolves', () => {
    mocks.dogsQuery.mockReturnValue({ data: undefined, isLoading: true, isError: false });
    render(<ResultsState />);
    expect(screen.getByText('loading')).toBeInTheDocument();
    expect(mocks.filter).not.toHaveBeenCalled();
  });

  it('offers retry while the roster query is disabled pending the owner profile', () => {
    mocks.dogsQuery.mockReturnValue({
      data: undefined,
      isPending: true,
      isLoading: false,
      isError: false,
    });
    render(<ResultsState />);
    expect(screen.getByText('error')).toBeInTheDocument();
    expect(mocks.filter).not.toHaveBeenCalled();
  });

  it('reads loading, not error, while the roster waits on the owner profile', () => {
    mocks.profile.mockReturnValue({ isLoading: true });
    mocks.dogsQuery.mockReturnValue({
      data: undefined,
      isPending: true,
      isLoading: false,
      isError: false,
      fetchStatus: 'idle',
    });
    render(<ResultsState />);
    expect(screen.getByText('loading')).toBeInTheDocument();
    expect(mocks.filter).not.toHaveBeenCalled();
  });

  it('offers retry instead of loading forever when the roster query is paused', () => {
    mocks.dogsQuery.mockReturnValue({
      data: undefined,
      isPending: true,
      isLoading: false,
      isError: false,
      fetchStatus: 'paused',
      refetch: mocks.retryDogs,
    });
    render(<ResultsState />);
    expect(screen.getByText('error')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mocks.retryDogs).toHaveBeenCalledOnce();
  });

  it('reports a roster failure instead of a confirmed empty result', () => {
    mocks.dogsQuery.mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: true,
      refetch: mocks.retryDogs,
    });
    render(<ResultsState />);
    expect(screen.getByText('error')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
    expect(mocks.retryDogs).toHaveBeenCalledOnce();
  });
  it('requests only the title card dog instead of every owned dog (MYK9-289)', async () => {
    render(<Titles />);
    await screen.findByText('ready');
    expect(mocks.filter).toHaveBeenCalledWith('dog_id', ['dog-a']);
  });

  it('preserves all-dog results for the results page and fetches every page', async () => {
    mocks.range
      .mockResolvedValueOnce({
        data: Array.from({ length: 1000 }, (_, i) => ({ id: `entry-${i}`, dog_id: 'dog-a' })),
        error: null,
      })
      .mockResolvedValueOnce({ data: [{ id: 'last', dog_id: 'dog-b' }], error: null });
    render(<Results />);
    await screen.findByText('results: 1001');
    expect(mocks.filter).toHaveBeenCalledWith('dog_id', ['dog-a', 'dog-b']);
    expect(mocks.range.mock.calls).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
  });

  it('keeps separate cache entries for different dogs', async () => {
    render(
      <>
        <Titles />
        <Titles dogId="dog-b" />
      </>
    );
    await waitFor(() => expect(screen.getAllByText('ready')).toHaveLength(2));
    expect(mocks.filter.mock.calls).toEqual([
      ['dog_id', ['dog-a']],
      ['dog_id', ['dog-b']],
    ]);
  });

  it('does not widen result access to a dog outside the existing dog list', async () => {
    render(<Titles dogId="other-dog" />);
    await screen.findByText('ready');
    expect(mocks.filter).not.toHaveBeenCalled();
  });

  it('loads the full history for a selected dog with more than 1000 results', async () => {
    mocks.range.mockResolvedValueOnce({
      data: Array.from({ length: 1000 }, (_, i) => ({ id: `entry-${i}`, dog_id: 'dog-a' })),
      error: null,
    });
    render(<Titles />);
    await screen.findByText('ready');
    expect(mocks.range.mock.calls).toEqual([
      [0, 999],
      [1000, 1999],
    ]);
    expect(mocks.filter.mock.calls).toEqual([
      ['dog_id', ['dog-a']],
      ['dog_id', ['dog-a']],
    ]);
  });

  it('surfaces failures instead of returning a partial history', async () => {
    mocks.range.mockResolvedValue({ data: null, error: new Error('unavailable') });
    render(<Results />);
    await waitFor(() => expect(screen.getByText('error')).toBeInTheDocument());
  });

  it('uses the trial day for a result from the last day of a multi-day show', async () => {
    mocks.range.mockResolvedValueOnce({
      data: [
        { id: 'entry-1', dog_id: 'dog-a', trial_id: 'trial-1', show_start_date: '2026-09-25' },
      ],
      error: null,
    });
    mocks.trialDates.mockResolvedValueOnce({
      data: [{ id: 'trial-1', date: '2026-09-28' }],
      error: null,
    });
    render(<ResultDate />);
    expect(await screen.findByText('2026-09-28')).toBeInTheDocument();
    expect(mocks.trialDates).toHaveBeenCalledWith('id', ['trial-1']);
  });

  it('falls back to the show start date when the trial row is not returned', async () => {
    mocks.range.mockResolvedValueOnce({
      data: [
        { id: 'entry-1', dog_id: 'dog-a', trial_id: 'trial-1', show_start_date: '2026-09-25' },
      ],
      error: null,
    });
    render(<ResultDate />);
    expect(await screen.findByText('2026-09-25')).toBeInTheDocument();
  });

  it('reports an empty date, never a malformed one, when no date is known', async () => {
    mocks.range.mockResolvedValueOnce({
      data: [{ id: 'entry-1', dog_id: 'dog-a', trial_id: 'trial-1' }],
      error: null,
    });
    render(<ResultDate />);
    expect(await screen.findByText('no-date')).toBeInTheDocument();
  });
});
