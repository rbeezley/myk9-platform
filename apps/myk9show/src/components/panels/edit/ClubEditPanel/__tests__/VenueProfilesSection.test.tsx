import { fireEvent, render, screen, waitFor } from '@/test/utils/testUtils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClubVenueProfile } from '@/types/premium-types';
import { VenueProfilesSection } from '../VenueProfilesSection';

const createMock = vi.hoisted(() => vi.fn());
const updateMock = vi.hoisted(() => vi.fn());
const profilesRef = vi.hoisted(() => ({ current: [] as unknown[] }));

vi.mock('@/hooks/queries/useClubVenueProfiles', () => ({
  useClubVenueProfiles: () => ({ data: profilesRef.current, isLoading: false }),
  useCreateVenueProfile: () => ({
    mutateAsync: createMock,
    reset: vi.fn(),
    isPending: false,
    isError: false,
  }),
  useUpdateVenueProfile: () => ({
    mutateAsync: updateMock,
    reset: vi.fn(),
    isPending: false,
    isError: false,
  }),
  useDeleteVenueProfile: () => ({ mutate: vi.fn(), isPending: false }),
}));

const stored: ClubVenueProfile = {
  id: 'v1',
  clubId: 'club-1',
  venueName: 'Heartland Park',
  vetClinicName: 'Town Vet',
  vetClinicAddress: null,
  vetClinicPhone: null,
  emergencyLine: null,
  hospitals: [],
  accommodations: [{ name: 'Lakeside Inn', address: '1 Lake Rd', phone: '555-0100' }],
  campgrounds: [],
  restaurants: [],
  directions: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

function type(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

describe('VenueProfilesSection (MYK9-3128)', () => {
  afterEach(() => {
    createMock.mockReset();
    updateMock.mockReset();
    profilesRef.current = [];
  });

  it('creates a venue with a hospital and trimmed, blank-free lists', async () => {
    createMock.mockResolvedValue(undefined);
    render(<VenueProfilesSection clubId="club-1" />);
    fireEvent.click(screen.getByRole('button', { name: /New Venue/ }));
    expect(screen.getByRole('button', { name: 'Save venue' })).toBeDisabled();

    type('Venue name', '  Heartland Park ');
    type('Emergency line', '555-0199');
    fireEvent.click(screen.getByRole('button', { name: /Add hospital/ }));
    type('Hospital 1 name', ' After Hours ');
    fireEvent.click(screen.getByRole('button', { name: /Add campground/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Add place to eat' }));
    type('Place to eat 1 name', ' Corner Diner ');
    type('Place to eat 1 phone', '555-0142');
    fireEvent.click(screen.getByRole('button', { name: 'Save venue' }));

    await waitFor(() =>
      expect(createMock).toHaveBeenCalledWith(
        expect.objectContaining({
          clubId: 'club-1',
          venueName: 'Heartland Park',
          emergencyLine: '555-0199',
          hospitals: [{ name: 'After Hours', address: '', phone: '' }],
          campgrounds: [],
          restaurants: [{ name: 'Corner Diner', address: '', phone: '555-0142' }],
        })
      )
    );
  });

  it('edits a stored venue and saves only what it changed', async () => {
    profilesRef.current = [stored];
    updateMock.mockResolvedValue(undefined);
    render(<VenueProfilesSection clubId="club-1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Edit venue Heartland Park' }));
    expect(screen.getByLabelText('Hotel 1 name')).toHaveValue('Lakeside Inn');
    type('Vet clinic phone', '555-0123');
    fireEvent.click(screen.getByRole('button', { name: 'Save venue' }));

    await waitFor(() =>
      expect(updateMock).toHaveBeenCalledWith({
        id: 'v1',
        updates: expect.objectContaining({
          vetClinicName: 'Town Vet',
          vetClinicPhone: '555-0123',
          accommodations: [{ name: 'Lakeside Inn', address: '1 Lake Rd', phone: '555-0100' }],
        }),
      })
    );
  });
});
