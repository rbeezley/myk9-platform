import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ order: vi.fn() }));

vi.mock('../supabaseClient', () => ({
  supabase: {
    from: () => ({
      select: () => ({ eq: () => ({ order: mocks.order }) }),
    }),
  },
}));

import { getPendingClubAccessRequests } from '../club-access-requests';

const baseRow = {
  id: 'request-1',
  requester_person_id: 'person-1',
  requested_club_name: 'Heartland Dog Club',
  requested_club_website: null,
  request_note: null,
  club_numbers: { AKC: '4521' },
  status: 'pending',
  approved_club_id: null,
  created_club_id: 'club-1',
  created_at: '2026-11-20T00:00:00Z',
  review_note: null,
  requester: { first_name: 'Pat', last_name: 'Lee', email: 'pat@example.com' },
};

// MYK9-2551: the card prints the club's own numbers and hides Approve for a deleted club, so the
// embed's field names must land on `createdClub` exactly.
describe('getPendingClubAccessRequests: the embedded club', () => {
  beforeEach(() => {
    mocks.order.mockReset();
  });

  it('maps the embedded club name-for-name into createdClub', async () => {
    mocks.order.mockResolvedValue({
      data: [
        {
          ...baseRow,
          created_club: {
            deleted_at: '2026-11-01T00:00:00Z',
            club_registry_numbers: [
              { organization: 'AKC', number: '9999' },
              { organization: 'UKC', number: null },
            ],
          },
        },
      ],
      error: null,
    });

    const [request] = await getPendingClubAccessRequests();

    expect(request?.createdClub).toEqual({
      deletedAt: '2026-11-01T00:00:00Z',
      numbers: { AKC: '9999' },
    });
    expect(request?.clubNumbers).toEqual({ AKC: '4521' });
  });

  it('maps a club with no number rows to empty numbers, not to the request copy', async () => {
    mocks.order.mockResolvedValue({
      data: [{ ...baseRow, created_club: { deleted_at: null, club_registry_numbers: null } }],
      error: null,
    });

    const [request] = await getPendingClubAccessRequests();

    expect(request?.createdClub).toEqual({ deletedAt: null, numbers: {} });
  });

  it('maps a null club to null', async () => {
    mocks.order.mockResolvedValue({
      data: [{ ...baseRow, created_club_id: null, created_club: null }],
      error: null,
    });

    const [request] = await getPendingClubAccessRequests();

    expect(request?.createdClub).toBeNull();
  });
});
