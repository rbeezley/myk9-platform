import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ order: vi.fn(), inFn: vi.fn(), select: vi.fn() }));

vi.mock('../supabaseClient', () => ({
  supabase: {
    from: () => ({
      select: (columns: string) => {
        mocks.select(columns);
        return { in: (...args: unknown[]) => (mocks.inFn(...args), { order: mocks.order }) };
      },
    }),
  },
}));

import { getAnsweredClubAccessRequests } from '../club-access-requests';

const baseRow = {
  id: 'request-1',
  requested_club_name: 'Heartland Dog Club',
  status: 'approved',
  created_at: '2026-11-20T00:00:00Z',
  reviewed_at: '2026-11-21T00:00:00Z',
  review_note: 'Welcome aboard',
  requester: { first_name: 'Pat', last_name: 'Lee', email: 'pat@example.com' },
  reviewer: { first_name: 'Sam', last_name: 'Ng', email: 'sam@example.com' },
};

describe('getAnsweredClubAccessRequests', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('reads only approved and denied requests, newest answer first, through the reviewer key', async () => {
    mocks.order.mockResolvedValue({ data: [], error: null });

    await getAnsweredClubAccessRequests();

    expect(mocks.inFn).toHaveBeenCalledWith('status', ['approved', 'denied']);
    expect(mocks.order).toHaveBeenCalledWith('reviewed_at', {
      ascending: false,
      nullsFirst: false,
    });
    const columns = mocks.select.mock.calls[0]?.[0];
    expect(columns).toContain('requester:people!club_access_requests_requester_person_id_fkey(');
    expect(columns).toContain('reviewer:people!club_access_requests_reviewed_by_fkey(');
  });

  it('falls back to plain words for a requester with no name or email', async () => {
    mocks.order.mockResolvedValue({
      data: [{ ...baseRow, requester: { first_name: null, last_name: null, email: null } }],
      error: null,
    });

    const [request] = await getAnsweredClubAccessRequests();

    expect(request?.requesterName).toBe('Unknown requester');
    expect(request?.requesterEmail).toBe('No email on file');
  });

  it('falls back the same way when the requester is gone', async () => {
    mocks.order.mockResolvedValue({ data: [{ ...baseRow, requester: null }], error: null });

    const [request] = await getAnsweredClubAccessRequests();

    expect(request?.requesterName).toBe('Unknown requester');
    expect(request?.requesterEmail).toBe('No email on file');
  });

  it('reads an embed that arrives as an array', async () => {
    mocks.order.mockResolvedValue({
      data: [
        {
          ...baseRow,
          requester: [{ first_name: 'Ada', last_name: 'Fox', email: 'ada@example.com' }],
          reviewer: [{ first_name: 'Lou', last_name: 'Reed', email: null }],
        },
      ],
      error: null,
    });

    const [request] = await getAnsweredClubAccessRequests();

    expect(request?.requesterName).toBe('Ada Fox');
    expect(request?.requesterEmail).toBe('ada@example.com');
    expect(request?.reviewerName).toBe('Lou Reed');
  });

  it('maps an approved row with the reviewer and note', async () => {
    mocks.order.mockResolvedValue({ data: [baseRow], error: null });

    const [request] = await getAnsweredClubAccessRequests();

    expect(request).toEqual({
      id: 'request-1',
      requesterName: 'Pat Lee',
      requesterEmail: 'pat@example.com',
      requestedClubName: 'Heartland Dog Club',
      status: 'approved',
      createdAt: '2026-11-20T00:00:00Z',
      reviewedAt: '2026-11-21T00:00:00Z',
      reviewerName: 'Sam Ng',
      reviewNote: 'Welcome aboard',
    });
  });

  it('maps a denied row with no note and a deleted reviewer to plain fallbacks', async () => {
    mocks.order.mockResolvedValue({
      data: [{ ...baseRow, status: 'denied', review_note: null, reviewer: null }],
      error: null,
    });

    const [request] = await getAnsweredClubAccessRequests();

    expect(request?.status).toBe('denied');
    expect(request?.reviewNote).toBeNull();
    expect(request?.reviewerName).toBe('Unknown reviewer');
  });

  it('throws the database error', async () => {
    mocks.order.mockResolvedValue({ data: null, error: new Error('boom') });

    await expect(getAnsweredClubAccessRequests()).rejects.toThrow('boom');
  });
});
