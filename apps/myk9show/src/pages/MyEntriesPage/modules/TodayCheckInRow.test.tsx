/**
 * The Today panel's check-in row (MYK9-3433, Version D): one "Check in <dog>" button per dog
 * with classes open, "<dog> checked in" for a dog that is done, and greyed buttons offline.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@/test/utils/testUtils';
import type { MyShowClass, MyShowDog } from './groupEntriesByShow';
import type { TodayDog, TodayShow } from './myShowsToday';
import { useIsOnline } from '@/hooks/useNetworkStatus';
import { DayCheckInActions } from './TodayCheckInControls';
import type { TodayCheckInState } from './useTodayCheckIn';

vi.mock('@/hooks/useNetworkStatus', () => ({ useIsOnline: vi.fn(() => true) }));

function cls(id: string): MyShowClass {
  return { id, name: `Class ${id}` } as unknown as MyShowClass;
}

function dog(name: string, targets: MyShowClass[], extra: Partial<TodayDog> = {}): TodayDog {
  return {
    key: `dog-${name}`,
    dogName: name,
    dog: { id: `dog-${name}`, dogName: name, classes: targets } as MyShowDog,
    targets,
    label: `Check in ${name} for ${targets.length} classes today`,
    confirmation: null,
    allCheckedIn: false,
    ...extra,
  };
}

function show(dogs: TodayDog[]): TodayShow {
  return {
    showId: 'show-1',
    showName: 'Heartland Classic',
    place: 'Topeka, KS',
    directionsUrl: null,
    finished: [],
    dogs,
    laterDays: [],
  };
}

function state(overrides: Partial<TodayCheckInState> = {}): TodayCheckInState {
  return { busy: new Set(), failed: new Map(), run: vi.fn(async () => {}), ...overrides };
}

const ranger = dog('Ranger', [cls('r1'), cls('r2')]);
const willow = dog('Willow', [], {
  confirmation: 'Checked in for 2 of 2 today',
  allCheckedIn: true,
});

describe('Today check-in row (MYK9-3433)', () => {
  beforeEach(() => {
    vi.mocked(useIsOnline).mockReturnValue(true);
  });

  it('names each dog on its button and says which dogs are done', () => {
    render(<DayCheckInActions show={show([ranger, willow])} multi={false} state={state()} />);

    const row = screen.getByRole('group', { name: 'Check in at Heartland Classic' });
    const button = within(row).getByRole('button', {
      name: 'Check in Ranger for 2 classes today',
    });
    expect(button).toHaveTextContent(/^Check in Ranger$/);
    expect(within(row).getByText('Willow checked in')).toBeInTheDocument();
    // Done needs no second sentence: the row already says it.
    expect(within(row).queryByText(/Checked in for 2 of 2/)).not.toBeInTheDocument();
  });

  it('still names partial progress above the row', () => {
    const partial = dog('Juni', [cls('j2')], { confirmation: 'Checked in for 1 of 2 today' });
    render(<DayCheckInActions show={show([partial])} multi={false} state={state()} />);

    expect(screen.getByRole('status')).toHaveTextContent('Juni: Checked in for 1 of 2 today');
    expect(screen.getByRole('button', { name: /Check in Juni/ })).toBeEnabled();
  });

  it('sends the dog’s own open classes and nothing else', async () => {
    const checkIn = state();
    const { user } = render(
      <DayCheckInActions show={show([ranger, willow])} multi={false} state={checkIn} />
    );

    await user.click(screen.getByRole('button', { name: /Check in Ranger/ }));
    expect(checkIn.run).toHaveBeenCalledWith([{ dog: ranger, classes: ranger.targets }]);
  });

  it('greys every button offline and says nothing has been sent', () => {
    vi.mocked(useIsOnline).mockReturnValue(false);
    const juni = dog('Juni', [cls('j1')]);
    render(<DayCheckInActions show={show([ranger, juni, willow])} multi={false} state={state()} />);

    expect(screen.getByRole('button', { name: /Check in Ranger/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Check in Juni/ })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Check in all dogs/ })).toBeDisabled();
    expect(
      screen.getByText(
        "Ranger's and Juni's check-in needs a signal. Nothing has been sent. Try again when you're connected, or check in at the desk."
      )
    ).toBeInTheDocument();
    expect(screen.getByText('Willow checked in')).toBeInTheDocument();
  });

  it('says nothing about a signal when every dog is already checked in', () => {
    vi.mocked(useIsOnline).mockReturnValue(false);
    render(<DayCheckInActions show={show([willow])} multi={false} state={state()} />);

    expect(screen.queryByText(/needs a signal/)).not.toBeInTheDocument();
  });
});
