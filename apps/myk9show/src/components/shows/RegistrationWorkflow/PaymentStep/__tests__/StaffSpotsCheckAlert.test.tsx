/** MYK9-3670: a failed read of the spots left is said on Payment, with a way to try again. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, userEvent } from '@/test/utils/testUtils';
import { StaffSpotsCheckAlert } from '../StaffSpotsCheckAlert';

const mocks = vi.hoisted(() => ({
  onDevice: vi.fn(),
  staffCapacity: vi.fn(),
  availability: vi.fn(),
}));
vi.mock('@/features/registration/entrySaveTarget', () => ({
  useSavesEntryOnDevice: mocks.onDevice,
}));
vi.mock('@/hooks/queries/useStaffCapacity', () => ({ useStaffCapacity: mocks.staffCapacity }));
vi.mock('@/hooks/useClassAvailability', () => ({ useClassAvailability: mocks.availability }));

const retryCounts = vi.fn();
const retryClasses = vi.fn();

describe('StaffSpotsCheckAlert', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.onDevice.mockReturnValue(false);
    mocks.staffCapacity.mockReturnValue({ failed: false, retry: retryCounts });
    mocks.availability.mockReturnValue({ error: null, refetch: retryClasses });
  });

  it('says nothing while the spots can be read', () => {
    render(<StaffSpotsCheckAlert showId="s1" />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it.each([
    ['the spots left', true, null],
    ['the class list', false, 'nope'],
  ])('when %s cannot be read, says so and asks both again', async (_what, failed, error) => {
    mocks.staffCapacity.mockReturnValue({ failed, retry: retryCounts });
    mocks.availability.mockReturnValue({ error, refetch: retryClasses });
    render(<StaffSpotsCheckAlert showId="s1" />);

    expect(screen.getByRole('alert')).toHaveTextContent('We could not check the spots left');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Try again' }));

    expect(retryCounts).toHaveBeenCalledOnce();
    expect(retryClasses).toHaveBeenCalledOnce();
  });

  it('says nothing when the entry is kept on this device, which counts its own', () => {
    mocks.onDevice.mockReturnValue(true);
    mocks.staffCapacity.mockReturnValue({ failed: true, retry: retryCounts });
    render(<StaffSpotsCheckAlert showId="s1" />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});
