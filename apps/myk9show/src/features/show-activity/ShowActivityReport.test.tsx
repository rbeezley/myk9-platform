import { render, screen, within } from '@/test/utils/testUtils';
import { ShowActivityReport, type ShowActivityReportProps } from './ShowActivityReport';
import type { ShowActivityRow } from './types';

const rows: ShowActivityRow[] = [
  {
    occurredAt: '2026-12-07T01:30:00Z',
    kind: 'registry_sent',
    actorName: 'Richard Beezley',
    dogName: null,
    className: null,
    entryId: null,
    classId: null,
    trialId: null,
    detail: { organization: 'AKC' },
  },
  {
    occurredAt: '2026-12-06T20:05:00Z',
    kind: 'results_released',
    actorName: 'Richard Beezley',
    dogName: null,
    className: 'Container Novice A',
    entryId: null,
    classId: 'c1',
    trialId: 't1',
    detail: {},
  },
];

const baseProps: ShowActivityReportProps = {
  showId: 's1',
  showName: 'Winter Scent Trial',
  filter: 'all',
  showActivity: { data: rows, isError: false, timeZone: 'America/Chicago' },
};

describe('ShowActivityReport (MYK9-1948)', () => {
  it('lists lines under show-local day headings with who and a link to the class', () => {
    render(<ShowActivityReport {...baseProps} />);
    expect(screen.getByRole('heading', { name: /Sunday, December 6, 2026/ })).toBeInTheDocument();
    expect(screen.getByText('7:30 PM')).toBeInTheDocument();
    expect(screen.getByText('Results file sent to AKC')).toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Container Novice A results released' });
    expect(link).toHaveAttribute('href', '/shows/s1/trials/t1/classes/c1/secretary');
    expect(within(screen.getAllByRole('row')[1]!).getByText('Richard Beezley')).toBeInTheDocument();
  });

  it('applies the kind filter', () => {
    render(<ShowActivityReport {...baseProps} filter="money" />);
    expect(screen.getByText(/No loaded activity matches/)).toBeInTheDocument();
    expect(screen.queryByText(/Nothing has been recorded/)).not.toBeInTheDocument();
  });

  it('lists only the lines matching the search, and says what was searched (MYK9-3253)', () => {
    render(<ShowActivityReport {...baseProps} search="  novice " />);
    expect(screen.getByText(/matching "novice"/)).toBeInTheDocument();
    expect(screen.getByText('Container Novice A results released')).toBeInTheDocument();
    expect(screen.queryByText('Results file sent to AKC')).not.toBeInTheDocument();
  });

  it('says nothing matched when the search finds no line', () => {
    render(<ShowActivityReport {...baseProps} search="agility" />);
    expect(
      screen.getByText('No loaded activity matches this search or filter.')
    ).toBeInTheDocument();
  });

  it('keeps the show-level empty copy when there is no activity at all', () => {
    render(
      <ShowActivityReport
        {...baseProps}
        showActivity={{ data: [], isError: false, timeZone: 'UTC' }}
      />
    );
    expect(screen.getByText(/Nothing has been recorded/)).toBeInTheDocument();
  });

  it('prints a warning, never an empty list, when the read failed', () => {
    render(
      <ShowActivityReport
        {...baseProps}
        showActivity={{ data: [], isError: true, timeZone: 'UTC' }}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn.t load/);
  });
});
