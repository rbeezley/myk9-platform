import { render, screen } from '@/test/utils/testUtils';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import SecretaryVaccinations from '../SecretaryVaccinations';

const useVaccinationsQueryMock = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/queries/useHealthDatabase', () => ({
  useVaccinationsQuery: useVaccinationsQueryMock,
}));

const read = (value: Record<string, unknown>) =>
  useVaccinationsQueryMock.mockReturnValue({
    isPending: false,
    fetchStatus: 'idle',
    refetch: vi.fn(),
    ...value,
  });

describe('SecretaryVaccinations', () => {
  beforeEach(() => {
    useVaccinationsQueryMock.mockReset();
  });

  it('names the state in words beside the expiry date', () => {
    read({
      data: [
        {
          id: 'a',
          vaccine_name: 'Rabies',
          date_given: '2020-01-01',
          expiration_date: '2099-03-04',
        },
        { id: 'b', vaccine_name: 'DHPP', date_given: '2019-01-01', expiration_date: '2020-01-09' },
      ],
    });
    render(<SecretaryVaccinations dogId="dog-1" />);
    expect(screen.getByText('Current, expires 3/4/2099')).toBeInTheDocument();
    expect(screen.getByText('Expired, expires 1/9/2020')).toBeInTheDocument();
    expect(screen.queryByRole('button')).toBeNull();
  });

  it('never says a dog has none when the read comes back empty', () => {
    read({ data: [] });
    render(<SecretaryVaccinations dogId="dog-1" />);
    expect(screen.getByText(/No vaccination records are visible to you/)).toBeInTheDocument();
  });

  it.each([
    ['failed', { data: undefined, isPending: false }],
    ['paused offline', { data: undefined, isPending: true, fetchStatus: 'paused' }],
  ])('treats a %s read as unknown, with a retry', (_label, value) => {
    read(value);
    render(<SecretaryVaccinations dogId="dog-1" />);
    expect(screen.getByText(/could not be loaded/)).toBeInTheDocument();
    expect(screen.queryByText(/No vaccination records/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});
