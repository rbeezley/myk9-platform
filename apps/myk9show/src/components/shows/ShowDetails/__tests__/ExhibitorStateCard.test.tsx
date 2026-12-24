import { render, screen } from '@/test/utils/testUtils';
import { ExhibitorStateCard } from '../ExhibitorStateCard';
import type { Show } from '@/types/show-types';

const { results, online } = vi.hoisted(() => ({ results: vi.fn(), online: vi.fn() }));

vi.mock('@/features/at-show/useMyShowResults', () => ({ useMyShowResultsRead: results }));
vi.mock('@/lib/networkUtils', () => ({ useOnlineStatus: online }));

const show = {
  id: 'show-1',
  startDate: '2026-11-21',
  endDate: '2026-11-22',
  status: 'published',
  location: 'Fairgrounds, Topeka, KS',
  entryCloseDate: '2026-11-14',
} as Show;

const row = (id: string) => ({
  id,
  show_id: 'show-1',
  class_id: 'c1',
  dog_id: 'dog-1',
  entry_status: 'accepted',
});

function renderCard({
  rows = [row('e1'), row('e2')],
  state = 'ready' as const,
  onShowEntry = vi.fn(),
  hasRingsideAccess = false,
} = {}) {
  return render(
    <ExhibitorStateCard
      show={show}
      trials={[{ id: 't1', trialDate: '2026-11-21', timezone: 'America/Chicago' }] as never}
      classes={[{ id: 'c1', trialId: 't1', time: '9:00 AM' }] as never}
      canEnter
      hasRingsideAccess={hasRingsideAccess}
      entryRows={rows}
      entryDataState={state}
      onShowEntry={onShowEntry}
    />
  );
}

describe('ExhibitorStateCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    online.mockReturnValue(true);
    results.mockReturnValue({ results: new Map(), isLoading: false, isConfirmed: true });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('before the show counts the runs and offers directions, not Ringside', () => {
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    renderCard();
    expect(screen.getByText(/2 runs · Entries close/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /directions/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /ringside/i })).toBeNull();
  });

  it.each(['loading', 'error'] as const)('shows no count while the entries are %s', state => {
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    renderCard({ state: state as 'ready' });
    expect(screen.queryByText(/\d+ runs?\b/)).toBeNull();
  });

  const ringside = () => screen.queryByRole('link', { name: /ringside/i });

  it('on a show day links to your dogs and jumps to the first run not checked in', async () => {
    vi.setSystemTime(new Date('2026-11-21T15:00:00Z'));
    const onShowEntry = vi.fn();
    const { user } = renderCard({ onShowEntry });
    expect(ringside()).toHaveAttribute('href', '/at-show/show-1?view=mine');
    await user.click(screen.getByRole('button', { name: '2 classes not checked in' }));
    expect(onShowEntry).toHaveBeenCalledWith('e1');
  });

  it('on a show day sends staff with no dog in to the class list', () => {
    vi.setSystemTime(new Date('2026-11-21T15:00:00Z'));
    renderCard({ rows: [], hasRingsideAccess: true });
    expect(ringside()).toHaveAttribute('href', '/at-show/show-1?view=all');
  });

  it('keeps Ringside for a dog already in the ring, with nothing left to check in', () => {
    vi.setSystemTime(new Date('2026-11-21T15:00:00Z'));
    renderCard({ rows: [{ ...row('e1'), entry_status: 'in-ring' }] });
    expect(ringside()).toHaveAttribute('href', '/at-show/show-1?view=mine');
    expect(screen.queryByRole('button', { name: /not checked in/ })).toBeNull();
  });

  it('leaves the view to Ringside while the entries have not loaded', () => {
    vi.setSystemTime(new Date('2026-11-21T15:00:00Z'));
    renderCard({ state: 'error' as 'ready', hasRingsideAccess: true });
    expect(ringside()).toHaveAttribute('href', '/at-show/show-1');
  });

  it('offers no Ringside link to an exhibitor with no run today', () => {
    vi.setSystemTime(new Date('2026-11-21T15:00:00Z'));
    renderCard({ rows: [] });
    expect(ringside()).toBeNull();
  });

  const released = {
    isScored: true,
    resultStatus: 'qualified',
    resultsReleasedAt: '2026-11-22T22:00:00Z',
    serverConfirmed: true,
  };

  it('afterwards counts released results', () => {
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    results.mockReturnValue({
      results: new Map([['e1', released]]),
      isLoading: false,
      isConfirmed: true,
    });
    renderCard();
    expect(screen.getByText('1 of 1 run qualified')).toBeInTheDocument();
  });

  it.each([
    ['offline', () => online.mockReturnValue(false), true],
    ['unconfirmed', () => undefined, false],
  ])('afterwards says nothing while %s', (_, arrange, isConfirmed) => {
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    results.mockReturnValue({
      results: new Map([['e1', released]]),
      isLoading: false,
      isConfirmed,
    });
    arrange();
    renderCard();
    expect(screen.queryByTestId('show-state-card')).toBeNull();
  });
});
