import { afterEach, describe, expect, it } from 'vitest';
import { fireEvent, screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';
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
  ring: null,
  status: 'Scheduled',
  entryCount: 0,
  userHasEntry: false,
  ...extra,
});

const originalMatchMedia = window.matchMedia;

afterEach(() => {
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
  it('shows a base class beside its Level C class (MYK9-3685)', () => {
    render(
      <ShowAboutClasses
        trials={[trial('t1', '1')]}
        classes={[
          cls('t1', 'Container', 'Open', '', { section: 'C' }),
          cls('t1', 'Container', 'Novice', '', { section: 'C' }),
          cls('t1', 'Container', 'Open'),
          cls('t1', 'Container', 'Novice'),
        ]}
      />
    );
    expect(screen.getByText('Novice · Novice C · Open · Open C')).toBeInTheDocument();
  });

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
    const row = (element: string) => screen.getByText(element).parentElement!;
    expect(row('Container')).toHaveTextContent('Judge Pat Donovan');
    expect(row('Interior')).toHaveTextContent('Judge to be announced');
  });

  it('with nothing loaded, does not claim the show has no classes', () => {
    render(<ShowAboutClasses trials={[trial('t1', '1')]} classes={[]} />);
    expect(screen.getByText('No classes to show yet.')).toBeInTheDocument();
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

  it('does not let a folded trial read as one judge when a class has none', () => {
    mockViewportWidth(375);
    const trials = ['1', '2', '3'].map(n => trial(`t${n}`, n));
    render(
      <ShowAboutClasses
        trials={trials}
        classes={[cls('t2', 'Container', 'Novice', 'Pat Donovan'), cls('t2', 'Interior', 'Novice')]}
      />
    );
    expect(screen.getByText('Pat Donovan, some to be announced')).toBeInTheDocument();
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
