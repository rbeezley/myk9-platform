import { render, screen } from '@/test/utils/testUtils';
import { ExhibitorStateCard } from '../ExhibitorStateCard';
import type { Show } from '@/types/show-types';

const show = {
  id: 'show-1',
  startDate: '2026-11-21',
  endDate: '2026-11-22',
  status: 'published',
  location: 'Fairgrounds, Topeka, KS',
  entryCloseDate: '2026-11-14',
} as Show;

const renderCard = () =>
  render(
    <ExhibitorStateCard
      show={show}
      trials={[{ id: 't1', trialDate: '2026-11-21', timezone: 'America/Chicago' }] as never}
      canEnter
    />
  );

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
    expect(screen.getByText(/Entries close/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /directions/i })).toBeInTheDocument();
  });

  it('offers directions to a venue held only in its separate columns', () => {
    vi.setSystemTime(new Date('2026-11-01T12:00:00Z'));
    render(
      <ExhibitorStateCard
        show={{ ...show, location: '', venueName: 'Fairgrounds', city: 'Topeka', state: 'KS' }}
        trials={[]}
        canEnter
      />
    );
    expect(screen.getByRole('link', { name: /directions/i }).getAttribute('href')).toContain(
      'Fairgrounds'
    );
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
