import { registeredPageExports, resetPageExports } from '@/test/utils/csvDownload';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { ClassResultsTable } from '../index';
import type { ClassResultsTableProps } from '../types';
import { makeRawRow, makeScentEntry } from './rowFixture';

// Signed out, as an exhibitor, by default; a test sets a user or a staff role.
let mockUser: { id: string } | null = null;
let mockRole = { isExhibitor: true, isSecretary: false, isJudge: false };
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ ...mockRole, isAdmin: false, user: mockUser }),
}));

vi.mock('@/hooks/useVisibleResultFields', () => ({
  useVisibleResultFields: () => ({
    showPlacement: true,
    showQualification: true,
    showTime: true,
    showFaults: true,
    selfCheckinEnabled: false,
    isLoading: false,
  }),
  deriveClassState: () => 'results-released',
}));

const readOnlyProps: ClassResultsTableProps = {
  entries: [
    makeScentEntry('e1', '101', 'Rex', 'Alice Smith'),
    makeScentEntry('e2', '202', 'Buddy', 'Bob Jones'),
  ],
  rawEntries: [
    makeRawRow('e1'),
    makeRawRow('e2', {
      is_scored: true,
      result_status: 'qualified',
      final_placement: 1,
      search_time_seconds: 90,
      total_faults: 0,
    }),
  ],
  classId: 'cls-1',
  showId: 'show-1',
  trialId: 'trial-1',
};

const RELEASED = '2026-06-16T00:00:00Z';

beforeEach(() => {
  vi.clearAllMocks();
  resetPageExports();
  mockUser = null;
  mockRole = { isExhibitor: true, isSecretary: false, isJudge: false };
});

// MYK9-2697: Export CSV is for signed-in staff only. A signed-out visitor or an exhibitor reads
// the page; the old in-line guest export is gone.
describe('ClassResultsTable Export CSV visibility', () => {
  it('is not offered to a signed-out visitor, in the page or the header Actions', () => {
    render(<ClassResultsTable {...readOnlyProps} resultsReleasedAt={RELEASED} />);
    expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
    expect(registeredPageExports()).toEqual([]);
  });

  it('is not offered to a signed-in exhibitor', () => {
    mockUser = { id: 'u1' };
    render(<ClassResultsTable {...readOnlyProps} resultsReleasedAt={RELEASED} />);
    expect(screen.queryByRole('button', { name: 'Export CSV' })).not.toBeInTheDocument();
    expect(registeredPageExports()).toEqual([]);
  });

  it('is unchanged for staff: the header Actions export is registered', () => {
    mockUser = { id: 'u2' };
    mockRole = { isExhibitor: false, isSecretary: true, isJudge: false };
    render(<ClassResultsTable {...readOnlyProps} resultsReleasedAt={RELEASED} />);
    expect(registeredPageExports().map(item => item.id)).toEqual(['class-results']);
  });
});

// MYK9-2697: a row the public view anonymises shows no dog, handler, armband or time, and no
// "Unknown Handler" placeholder either.
describe('ClassResultsTable private rows', () => {
  it('renders no handler line, armband or time for a private entry', () => {
    render(
      <ClassResultsTable
        {...readOnlyProps}
        entries={[makeScentEntry('p1', '', 'Private entry', 'Unknown Handler')]}
        rawEntries={[
          makeRawRow('p1', {
            dog_id: '',
            handler: null,
            armband: '',
            results_private: true,
            is_scored: true,
            result_status: 'qualified',
            final_placement: 1,
            search_time_seconds: null,
          }),
        ]}
        resultsReleasedAt={RELEASED}
      />
    );
    expect(screen.getByText('Private entry')).toBeInTheDocument();
    expect(screen.queryByText('Unknown Handler')).not.toBeInTheDocument();
    expect(screen.queryByText('Alice Smith')).not.toBeInTheDocument();
    expect(screen.queryByText('101')).not.toBeInTheDocument();
    expect(screen.queryByText(/\d{2}:\d{2}/)).not.toBeInTheDocument();
  });
});
