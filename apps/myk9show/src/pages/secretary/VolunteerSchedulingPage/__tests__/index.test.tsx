import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { GENERAL_DUTY_ROLES } from '@/types/volunteer';
import VolunteerSchedulingPage from '../index';

const mutation = { mutate: vi.fn(), mutateAsync: vi.fn() };
type QueryResult = {
  data: unknown;
  isLoading: boolean;
  isError: boolean;
  refetch: () => unknown;
};
const queries = vi.hoisted(() => ({
  volunteers: undefined as unknown as QueryResult,
  generalAssignments: undefined as unknown as QueryResult,
}));
const loaded = (data: unknown): QueryResult => ({
  data,
  isLoading: false,
  isError: false,
  refetch: vi.fn(),
});
const failed = (data?: unknown): QueryResult => ({
  data,
  isLoading: false,
  isError: true,
  refetch: vi.fn(),
});

vi.mock('@/hooks/queries/volunteerQueries', () => ({
  useVolunteers: () => queries.volunteers,
  useVolunteerGeneralAssignments: () => queries.generalAssignments,
  useAddVolunteer: () => mutation,
  useUpdateVolunteer: () => mutation,
  useDeleteVolunteer: () => mutation,
  useAssignToGeneralDuty: () => mutation,
  useUnassignFromGeneralDuty: () => mutation,
}));

const showState = vi.hoisted(() => ({
  selectedShowId: 'show-1',
  shows: [] as { id: string; name: string; startDate: string; endDate: string }[],
}));
vi.mock('@/store/showStore', () => ({
  useShowStore: (selector: (s: unknown) => unknown) =>
    selector({ ...showState, selectShow: vi.fn() }),
}));
const SHOW_A = {
  id: 'show-1',
  name: 'Alpha Specialty',
  startDate: '2026-08-01',
  endDate: '2026-08-03',
};
const SHOW_B = {
  id: 'show-2',
  name: 'Alpha Specialty Two',
  startDate: '2026-09-05',
  endDate: '2026-09-05',
};
vi.mock('@/components/volunteers/VolunteerPool', () => ({ VolunteerPool: () => null }));
vi.mock('@/components/volunteers/VolunteerDialog', () => ({ VolunteerDialog: () => null }));
vi.mock('@/components/volunteers/GeneralDutyCard', () => ({
  GeneralDutyCard: ({ roleName }: { roleName: string }) => <div>{roleName}</div>,
}));

beforeEach(() => {
  showState.selectedShowId = 'show-1';
  showState.shows = [SHOW_A, SHOW_B];
  queries.volunteers = loaded([]);
  queries.generalAssignments = loaded([]);
});

describe('VolunteerSchedulingPage (MYK9-2330)', () => {
  it('shows every general duty and no per-class steward cards', () => {
    render(<VolunteerSchedulingPage />);

    for (const role of GENERAL_DUTY_ROLES) {
      expect(screen.getByText(role)).toBeInTheDocument();
    }
    expect(screen.queryByText('Table Steward')).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText(/search classes/i)).not.toBeInTheDocument();
  });

  it("links to this show's Show Desk for steward assignment", () => {
    render(<VolunteerSchedulingPage />);

    expect(screen.getByRole('link', { name: 'Show Desk' })).toHaveAttribute(
      'href',
      '/shows/show-1'
    );
  });
});

describe('VolunteerSchedulingPage show identity (MYK9-3322)', () => {
  it('names the selected show and its dates under the heading', () => {
    render(<VolunteerSchedulingPage />);

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Volunteer Scheduling');
    expect(screen.getByText('Alpha Specialty')).toBeInTheDocument();
    expect(screen.getByText(/Aug 1.3, 2026/)).toBeInTheDocument();
  });

  it('names the route show, never the show selected in the rail', () => {
    render(<VolunteerSchedulingPage />, { initialRoute: '/secretary/volunteers?showId=show-2' });

    expect(screen.getByText('Alpha Specialty Two')).toBeInTheDocument();
    expect(screen.queryByText('Alpha Specialty')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Show Desk' })).toHaveAttribute(
      'href',
      '/shows/show-2'
    );
  });

  it('names no show when the route show is unavailable', () => {
    render(<VolunteerSchedulingPage />, { initialRoute: '/secretary/volunteers?showId=gone' });

    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Volunteer Scheduling');
    expect(screen.queryByText(/Alpha Specialty/)).not.toBeInTheDocument();
  });
});

describe('VolunteerSchedulingPage load gate (MYK9-1726)', () => {
  function expectLoadError() {
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Volunteer Scheduling');
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(
      "Couldn't load this show's volunteer schedule"
    );
    expect(screen.queryByText('Hospitality')).not.toBeInTheDocument();
  }

  it('shows the load error, not "No volunteers yet", when volunteers failed with nothing cached', async () => {
    queries.volunteers = failed();
    const { user } = render(<VolunteerSchedulingPage />);

    expectLoadError();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(queries.volunteers.refetch).toHaveBeenCalledTimes(1);
    expect(queries.generalAssignments.refetch).not.toHaveBeenCalled();
  });

  it('shows the load error when duty assignments failed with nothing cached', async () => {
    queries.generalAssignments = failed();
    const { user } = render(<VolunteerSchedulingPage />);

    expectLoadError();
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(queries.generalAssignments.refetch).toHaveBeenCalledTimes(1);
    expect(queries.volunteers.refetch).not.toHaveBeenCalled();
  });

  it('keeps the working page when a background refresh fails with data cached', () => {
    queries.volunteers = failed([]);
    queries.generalAssignments = failed([]);
    render(<VolunteerSchedulingPage />);

    expect(screen.getByText('Hospitality')).toBeInTheDocument();
    expect(screen.queryByText(/Couldn't load/)).not.toBeInTheDocument();
  });
});
