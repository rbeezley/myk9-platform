import { render, screen, within } from '@/test/utils/testUtils';
import { ShowActivityReport } from '../ShowActivityReport';
import type { ReportProps } from '@/lib/reports/types';
import type { ShowActivityRow } from '@/features/show-activity/types';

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

const baseProps: ReportProps = {
  showId: 's1',
  showName: 'Winter Scent Trial',
  sortOrder: 'all',
  entries: [],
  showActivity: { data: rows, isLoading: false, isError: false, timeZone: 'America/Chicago' },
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

  it('applies the kind filter from sortOrder', () => {
    render(<ShowActivityReport {...baseProps} sortOrder="money" />);
    expect(screen.getByText(/Nothing has been recorded/)).toBeInTheDocument();
  });

  it('prints a warning, never an empty list, when the read failed', () => {
    render(
      <ShowActivityReport
        {...baseProps}
        showActivity={{ data: [], isLoading: false, isError: true, timeZone: 'UTC' }}
      />
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/couldn.t load/);
  });
});
