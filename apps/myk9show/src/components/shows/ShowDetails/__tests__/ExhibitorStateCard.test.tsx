import { render, screen } from '@/test/utils/testUtils';
import { ExhibitorStateCard } from '../ExhibitorStateCard';
import type { Show } from '@/types/show-types';
import { formatEntryDate } from '@/lib/format/dates';

const show = {
  id: 'show-1',
  startDate: '2026-11-21',
  endDate: '2026-11-22',
  status: 'published',
  location: 'Fairgrounds, Topeka, KS',
  entryCloseDate: '2026-11-14',
} as Show;

const trials = [{ id: 't1', trialDate: '2026-11-21', timezone: 'America/Chicago' }] as never;

const renderCard = (overrides: Partial<Show> = {}, loaded = trials) =>
  render(<ExhibitorStateCard show={{ ...show, ...overrides }} trials={loaded} canEnter />);

describe('ExhibitorStateCard', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('before the show says how long, when entries close and the way there', () => {
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    renderCard();
    expect(screen.getByText('In 20 days')).toBeInTheDocument();
    expect(screen.getByText(`Entries close ${formatEntryDate('2026-11-14')}`)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /directions/i })).toBeInTheDocument();
  });

  it('offers directions to a venue held only in its separate columns', () => {
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    renderCard({ location: '', venueName: 'Fairgrounds', city: 'Topeka', state: 'KS' });
    expect(screen.getByRole('link', { name: /directions/i }).getAttribute('href')).toContain(
      'Fairgrounds'
    );
  });

  it('is absent until the trials say which zone to count in', () => {
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    renderCard({}, [] as never);
    expect(screen.queryByTestId('show-state-card')).toBeNull();
  });

  it.each([
    ['on a show day', '2026-11-21T15:00:00Z'],
    ['after the show', '2026-12-01T12:00:00Z'],
  ])('is absent %s', (_, now) => {
    vi.setSystemTime(new Date(now));
    renderCard();
    expect(screen.queryByTestId('show-state-card')).toBeNull();
  });
});
