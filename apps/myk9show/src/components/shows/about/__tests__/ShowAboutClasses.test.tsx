import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen, within } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
import { useTrialStore } from '@/store/trialStore';
import type { ClassInfo } from '@/components/shows/tabs/classInfo';
import type { Trial } from '@/components/trials/types/trial.types';
import { ShowAboutClasses } from '../ShowAboutClasses';
import { buildClassesOffered } from '../classesOffered';

const trial = (id: string, trialNumber: string, trialDate = '2027-03-13'): Trial =>
  ({ id, trialNumber, trialDate, name: '' }) as unknown as Trial;

const cls = (
  trialId: string,
  element: string,
  level: string,
  judgeName = '',
  extra: Partial<ClassInfo> = {}
): ClassInfo => ({
  id: `${trialId}-${element}-${level}-${extra.section ?? ''}`,
  name: `${element} ${level}`,
  element,
  level,
  section: '',
  judgeName,
  trialId,
  time: '',
  ring: 0,
  status: 'Scheduled',
  entryCount: 0,
  userHasEntry: false,
  ...extra,
});

const initialStatus = useTrialStore.getState().trialClassesReadStatus;
const originalMatchMedia = window.matchMedia;

afterEach(() => {
  useTrialStore.setState({ trialClassesReadStatus: initialStatus });
  Object.defineProperty(window, 'matchMedia', { writable: true, value: originalMatchMedia });
});

describe('buildClassesOffered', () => {
  it('lists elements and levels in registry order, split by who judges them', () => {
    const [offered] = buildClassesOffered(
      [trial('t1', '1')],
      [
        cls('t1', 'Interior', 'Master', 'Lee Ortiz'),
        cls('t1', 'Interior', 'Novice', 'Pat Donovan', { section: 'B' }),
        cls('t1', 'Interior', 'Novice', 'Pat Donovan', { section: 'A' }),
        cls('t1', 'Container', 'Advanced'),
        cls('t1', 'Container', 'Novice', 'Pat Donovan', { status: 'Cancelled' }),
      ]
    );
    expect(offered!.elements).toEqual([
      {
        element: 'Container',
        groups: [{ judge: null, levels: [{ level: 'Advanced', sections: [] }] }],
      },
      {
        element: 'Interior',
        groups: [
          { judge: 'Pat Donovan', levels: [{ level: 'Novice', sections: ['A', 'B'] }] },
          { judge: 'Lee Ortiz', levels: [{ level: 'Master', sections: [] }] },
        ],
      },
    ]);
  });
});

describe('ShowAboutClasses (MYK9-3429)', () => {
  it('names a judge who has the whole trial once, by day and trial', () => {
    render(
      <ShowAboutClasses
        trials={[trial('t1', '1')]}
        classes={[
          cls('t1', 'Container', 'Novice', 'Pat Donovan'),
          cls('t1', 'Interior', 'Novice', 'Pat Donovan'),
        ]}
      />
    );
    expect(screen.getByRole('heading', { level: 4 })).toHaveTextContent('Sat, Mar 13');
    expect(screen.getAllByText(/Pat Donovan/)).toHaveLength(1);
    expect(screen.getByText('Judge Pat Donovan, all classes')).toBeInTheDocument();
  });

  it('names the judge under each class when they differ, or says to be announced', () => {
    render(
      <ShowAboutClasses
        trials={[trial('t1', '1')]}
        classes={[
          cls('t1', 'Container', 'Novice', 'Pat Donovan'),
          cls('t1', 'Interior', 'Novice', 'TBD'),
        ]}
      />
    );
    expect(screen.getByText('Judge Pat Donovan')).toBeInTheDocument();
    expect(screen.getByText('Judge to be announced')).toBeInTheDocument();
  });

  it.each([
    ['loading', null],
    ['ready', 'No classes added yet.'],
    ['error', 'Classes are unavailable right now.'],
  ] as const)('with no classes and a %s read, claims only what it knows', (status, words) => {
    useTrialStore.setState({ trialClassesReadStatus: status });
    render(<ShowAboutClasses trials={[trial('t1', '1')]} classes={[]} />);
    const section = screen.getByRole('region', { name: 'Classes offered' });
    if (words) expect(within(section).getByText(words)).toBeInTheDocument();
    else expect(within(section).getByLabelText('Loading classes')).toBeInTheDocument();
  });

  it('folds a big show on a phone, the first trial open and others open on a tap', () => {
    mockViewportWidth(375);
    const trials = ['1', '2', '3'].map(n => trial(`t${n}`, n));
    render(
      <ShowAboutClasses
        trials={trials}
        classes={trials.map(t => cls(t.id, `Element of ${t.id}`, 'Novice'))}
      />
    );
    expect(screen.getByText('Element of t1')).toBeInTheDocument();
    expect(screen.queryByText('Element of t2')).toBeNull();
    fireEvent.click(screen.getAllByRole('button')[1]!);
    expect(screen.getByText('Element of t2')).toBeInTheDocument();
    expect(screen.getByText('Element of t1')).toBeInTheDocument();
  });

  it('keeps every trial open on a computer', () => {
    mockViewportWidth(1440);
    const trials = ['1', '2', '3'].map(n => trial(`t${n}`, n));
    render(
      <ShowAboutClasses
        trials={trials}
        classes={trials.map(t => cls(t.id, `Element of ${t.id}`, 'Novice'))}
      />
    );
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText('Element of t3')).toBeInTheDocument();
  });
});
