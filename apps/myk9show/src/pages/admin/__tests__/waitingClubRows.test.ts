import { describe, expect, it } from 'vitest';
import type { ClubAccessRequest } from '@/services/database/club-access-requests';
import { buildWaitingClubRows } from '../waitingClubRows';

function request(overrides: Partial<ClubAccessRequest>): ClubAccessRequest {
  return {
    id: 'req-1',
    requesterPersonId: 'person-1',
    requesterName: 'Liz Beezley',
    requesterEmail: 'liz@example.com',
    requestedClubName: 'Heartland Dog Club',
    requestedClubWebsite: null,
    requestNote: null,
    clubNumbers: {},
    status: 'pending',
    approvedClubId: null,
    createdClubId: null,
    createdAt: '2026-09-19T12:00:00Z',
    reviewNote: null,
    ...overrides,
  };
}

describe('buildWaitingClubRows', () => {
  it('shows a club with a pending request once, carrying the request', () => {
    const rows = buildWaitingClubRows(
      [{ id: 'club-1', name: 'Heartland Dog Club' }],
      [request({ createdClubId: 'club-1' })]
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ clubId: 'club-1', request: { id: 'req-1' } });
  });

  it('keeps a waiting club that has no request (made by hand)', () => {
    const rows = buildWaitingClubRows(
      [{ id: 'club-9', name: 'Hand Made Club', createdAt: '2026-09-01T00:00:00Z' }],
      []
    );
    expect(rows).toEqual([
      {
        key: 'club-9',
        clubId: 'club-9',
        name: 'Hand Made Club',
        request: null,
        createdAt: '2026-09-01T00:00:00Z',
        clubDeleted: false,
        clubNumbers: undefined,
      },
    ]);
  });

  it('ignores a request that is no longer pending', () => {
    const rows = buildWaitingClubRows(
      [{ id: 'club-1', name: 'A' }],
      [request({ createdClubId: 'club-1', status: 'approved' })]
    );
    expect(rows[0]?.request).toBeNull();
    expect(rows).toHaveLength(1);
  });

  it('keeps a pending request whose club was never created', () => {
    const rows = buildWaitingClubRows([], [request({ createdClubId: null })]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ clubId: null, name: 'Heartland Dog Club' });
  });

  it('lists the oldest waiting club first', () => {
    const rows = buildWaitingClubRows(
      [
        { id: 'new', name: 'New', createdAt: '2026-10-01T00:00:00Z' },
        { id: 'old', name: 'Old', createdAt: '2026-09-01T00:00:00Z' },
      ],
      []
    );
    expect(rows.map(row => row.clubId)).toEqual(['old', 'new']);
  });

  it('shows only the clubs the server returned when narrowed to one creator', () => {
    const rows = buildWaitingClubRows(
      [{ id: 'club-1', name: 'A' }],
      [request({ id: 'other', createdClubId: null })],
      true
    );
    expect(rows.map(row => row.clubId)).toEqual(['club-1']);
  });

  it('leaves out a declined club that was kept, unless a new request is pending for it', () => {
    const clubs = [
      { id: 'club-1', name: 'Kept after decline' },
      { id: 'club-2', name: 'Asked again' },
    ];
    const rows = buildWaitingClubRows(
      clubs,
      [request({ id: 'req-2', createdClubId: 'club-2' })],
      false,
      new Set(['club-1', 'club-2'])
    );
    expect(rows.map(row => row.name)).toEqual(['Asked again']);
  });

  it('marks a request whose club was deleted, so only a decline is left', () => {
    const rows = buildWaitingClubRows(
      [],
      [
        request({
          createdClubId: 'club-1',
          createdClub: { deletedAt: '2026-11-01T00:00:00Z', numbers: {} },
        }),
      ]
    );
    expect(rows[0]).toMatchObject({ clubId: 'club-1', clubDeleted: true });
  });

  it('does not mark a live club or a legacy request as deleted', () => {
    const rows = buildWaitingClubRows(
      [{ id: 'club-1', name: 'A' }],
      [request({ createdClubId: 'club-1' }), request({ id: 'req-2', createdClubId: null })]
    );
    expect(rows.map(row => row.clubDeleted)).toEqual([false, false]);
  });

  it("shows the club's current numbers, not the request's copy", () => {
    const rows = buildWaitingClubRows(
      [{ id: 'club-1', name: 'A' }],
      [
        request({
          createdClubId: 'club-1',
          clubNumbers: { AKC: '4521', UKC: 'U-1' },
          createdClub: { deletedAt: null, numbers: { AKC: '4999' } },
        }),
      ]
    );
    expect(rows[0]?.clubNumbers).toEqual({ AKC: '4999' });
  });

  it("shows the request's numbers for a deleted club whose record holds none", () => {
    const rows = buildWaitingClubRows(
      [],
      [
        request({
          createdClubId: 'club-1',
          clubNumbers: { AKC: '4521' },
          createdClub: { deletedAt: '2026-11-01T00:00:00Z', numbers: {} },
        }),
      ]
    );
    expect(rows[0]?.clubNumbers).toEqual({ AKC: '4521' });
  });

  it("keeps the club's numbers for a deleted club whose record still holds them", () => {
    const rows = buildWaitingClubRows(
      [],
      [
        request({
          createdClubId: 'club-1',
          clubNumbers: { AKC: '4521' },
          createdClub: { deletedAt: '2026-11-01T00:00:00Z', numbers: { AKC: '4999' } },
        }),
      ]
    );
    expect(rows[0]?.clubNumbers).toEqual({ AKC: '4999' });
  });

  it('keeps an empty record for a live club, though the request has numbers', () => {
    const rows = buildWaitingClubRows(
      [{ id: 'club-1', name: 'A' }],
      [
        request({
          createdClubId: 'club-1',
          clubNumbers: { AKC: '4521' },
          createdClub: { deletedAt: null, numbers: {} },
        }),
      ]
    );
    expect(rows[0]?.clubNumbers).toEqual({});
  });

  it("falls back to the request's numbers when no club was created, and leaves a hand-made club to the card", () => {
    const rows = buildWaitingClubRows(
      [{ id: 'club-9', name: 'Hand Made' }],
      [request({ createdClubId: null, clubNumbers: { AKC: '1' } })]
    );
    expect(rows.find(row => row.clubId === null)?.clubNumbers).toEqual({ AKC: '1' });
    expect(rows.find(row => row.clubId === 'club-9')?.clubNumbers).toBeUndefined();
  });
});
