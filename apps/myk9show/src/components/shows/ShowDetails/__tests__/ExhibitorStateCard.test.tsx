import { render, screen } from '@/test/utils/testUtils';
import { ExhibitorStateCard } from '../ExhibitorStateCard';
import type { Show } from '@/types/show-types';

const { read, results, online, openShow, navigate } = vi.hoisted(() => ({
  navigate: vi.fn(),
  read: vi.fn(),
  results: vi.fn(),
  online: vi.fn(),
  openShow: vi.fn(),
}));

vi.mock('react-router-dom', async importOriginal => ({
  ...(await importOriginal<typeof import('react-router-dom')>()),
  useNavigate: () => navigate,
}));
vi.mock('@/hooks/useShowEntriesForUser', () => ({ useShowEntriesForUser: read }));
vi.mock('@/features/at-show/useMyShowResults', () => ({ useMyShowResultsRead: results }));
vi.mock('@/lib/networkUtils', () => ({ useOnlineStatus: online }));
vi.mock('@/features/show-today/accountTodayEntries', () => ({
  usePreFavoriteAccountTodayEntries: () => [],
}));
vi.mock('@/features/show-today/useOpenShowDay', () => ({ useOpenShowDay: () => openShow }));

const show = {
  id: 'show-1',
  startDate: '2026-11-21',
  endDate: '2026-11-22',
  status: 'published',
  location: 'Fairgrounds, Topeka, KS',
  entryCloseDate: '2026-11-14',
} as Show;

const run = (over: Record<string, unknown> = {}) => ({
  entryId: 'e1',
  trialId: 't1',
  trialDate: '2026-11-21',
  entryStatus: 'confirmed',
  checkInStatus: 'no-status',
  hasResult: false,
  didNotCompete: false,
  ...over,
});

const released = (qualified: boolean) =>
  run({
    hasResult: true,
    result: { isReleased: true, qualified },
  });

function entriesAre(scheduleEntries: unknown[], over: Record<string, unknown> = {}) {
  read.mockReturnValue({ scheduleEntries, isLoading: false, isError: false, ...over });
}

function renderCard(onShowEntry = vi.fn()) {
  return render(
    <ExhibitorStateCard
      show={show}
      trials={[{ id: 't1', timezone: 'America/Chicago' }] as never}
      canEnter
      entryDataState="ready"
      onShowEntry={onShowEntry}
    />
  );
}

describe('ExhibitorStateCard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ['Date'] });
    online.mockReturnValue(true);
    results.mockReturnValue({ isLoading: false, isConfirmed: true });
    entriesAre([run(), run({ entryId: 'e2' })]);
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('before the show counts the runs and offers directions, not Ringside', () => {
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    renderCard();
    expect(screen.getByText(/2 runs · Entries close/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /directions/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /ringside/i })).toBeNull();
  });

  it.each([{ isLoading: true }, { isError: true }])('shows no count from %o', over => {
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    entriesAre([run()], over);
    renderCard();
    expect(screen.queryByText(/\d+ runs?\b/)).toBeNull();
  });

  it('on a show day opens Ringside and jumps to the first run not checked in', async () => {
    vi.setSystemTime(new Date('2026-11-21T15:00:00Z'));
    const onShowEntry = vi.fn();
    const { user } = renderCard(onShowEntry);
    await user.click(screen.getByRole('button', { name: /ringside/i }));
    expect(openShow).toHaveBeenCalledWith('show-1');
    await user.click(screen.getByRole('button', { name: '2 classes not checked in' }));
    expect(onShowEntry).toHaveBeenCalledWith('e1');
  });

  it('on a show day sends staff and guests with no dog in to the class list', async () => {
    vi.setSystemTime(new Date('2026-11-21T15:00:00Z'));
    entriesAre([]);
    const { user } = renderCard();
    await user.click(screen.getByRole('button', { name: /ringside/i }));
    expect(navigate).toHaveBeenCalledWith('/at-show/show-1');
    expect(openShow).not.toHaveBeenCalled();
  });

  it('afterwards counts released results only', () => {
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    entriesAre([released(true), released(false), run({ hasResult: true })]);
    renderCard();
    expect(screen.getByText('1 of 2 runs qualified')).toBeInTheDocument();
  });

  it.each([
    ['offline', () => online.mockReturnValue(false)],
    ['unconfirmed', () => results.mockReturnValue({ isLoading: false, isConfirmed: false })],
  ])('afterwards says nothing while %s', (_, arrange) => {
    vi.setSystemTime(new Date('2026-12-01T12:00:00Z'));
    entriesAre([released(true)]);
    arrange();
    renderCard();
    expect(screen.queryByTestId('show-state-card')).toBeNull();
  });
});
