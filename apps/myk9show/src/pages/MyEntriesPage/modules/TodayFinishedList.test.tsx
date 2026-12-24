import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@/test/utils/testUtils';
import type { ResultCardModel } from '@/features/result-card';
import type { MyShowClass } from './groupEntriesByShow';
import type { TodayFinishedRun, TodayShow } from './myShowsToday';
import { classResultState } from './recentResults';
import { TodayFinishedList } from './TodayFinishedList';

vi.mock('./recentResults', () => ({ classResultState: vi.fn() }));

const reveal = { releaseKey: 'k1' } as unknown as ResultCardModel;
const onResultRevealClick = vi.fn();

function finished(dogName: string, className: string): TodayFinishedRun {
  return {
    key: `${dogName}-${className}`,
    dogId: `dog-${dogName}`,
    dogName,
    className,
    cls: { id: `${dogName}-${className}` } as MyShowClass,
    order: undefined,
  };
}

function show(showName: string, runs: TodayFinishedRun[]): TodayShow {
  return {
    showId: showName,
    showName,
    place: undefined,
    directionsUrl: null,
    finished: runs,
    dogs: [],
    laterDays: [],
  };
}

describe('Finished today (MYK9-3433 step 2b)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('keeps an unopened result behind New result, and opens the reveal', () => {
    vi.mocked(classResultState).mockReturnValue({ kind: 'unseen', model: reveal });
    render(
      <TodayFinishedList
        shows={[show('Heartland', [finished('Juni', 'Interior Novice A')])]}
        multi={false}
        seenResultReleaseKeys={new Set()}
        onResultRevealClick={onResultRevealClick}
      />
    );

    expect(screen.queryByText(/Qualified/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New result: Juni, Interior Novice A' }));
    expect(onResultRevealClick).toHaveBeenCalledWith(reveal);
  });

  it('shows the result sentence once seen, tagged when preliminary, and Run complete before one is posted', () => {
    vi.mocked(classResultState)
      .mockReturnValueOnce({ kind: 'result', text: 'Qualified, 0:52.40', official: true })
      .mockReturnValueOnce({ kind: 'result', text: 'Qualified, 1:10.00', official: false })
      .mockReturnValueOnce({ kind: 'not-posted' });
    render(
      <TodayFinishedList
        shows={[
          show('Heartland', [finished('Juni', 'Interior Novice A')]),
          show('Redbud', [
            finished('Bear', 'Container Novice A'),
            finished('Bear', 'Interior Novice A'),
          ]),
        ]}
        multi
        seenResultReleaseKeys={new Set(['k1'])}
        onResultRevealClick={onResultRevealClick}
      />
    );

    const items = within(screen.getByRole('list')).getAllByRole('listitem');
    expect(items.map(item => item.textContent)).toEqual([
      'Juni, Interior Novice AHeartlandQualified, 0:52.40Official',
      'Bear, Container Novice ARedbudQualified, 1:10.00Preliminary',
      'Bear, Interior Novice ARedbudRun complete',
    ]);
    expect(screen.queryByRole('button', { name: /New result/ })).not.toBeInTheDocument();
  });

  it('renders nothing when no class has finished', () => {
    const { container } = render(
      <TodayFinishedList
        shows={[show('Heartland', [])]}
        multi={false}
        seenResultReleaseKeys={new Set()}
        onResultRevealClick={onResultRevealClick}
      />
    );
    expect(container).toBeEmptyDOMElement();
  });
});
