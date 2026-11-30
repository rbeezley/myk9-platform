import { describe, expect, it } from 'vitest';
import type { AnsweredClubAccessRequest } from '@/services/database/club-access-requests';
import { buildAnsweredClubRows } from '../answeredClubRows';

const base: AnsweredClubAccessRequest = {
  id: 'r1',
  requesterName: 'Pat Lee',
  requesterEmail: 'pat@example.com',
  requestedClubName: 'Heartland Dog Club',
  status: 'approved',
  createdAt: '2026-11-20T12:00:00Z',
  reviewedAt: '2026-11-21T12:00:00Z',
  reviewerName: 'Sam Ng',
  reviewNote: 'Welcome',
};

describe('buildAnsweredClubRows', () => {
  it('says Approved and carries all five facts', () => {
    const [row] = buildAnsweredClubRows([base]);
    expect(row).toEqual({
      key: 'r1',
      clubName: 'Heartland Dog Club',
      requestedBy: 'Pat Lee · pat@example.com',
      requestedOn: 'Nov 20, 2026',
      answer: 'Approved',
      answeredBy: 'Sam Ng',
      answeredOn: 'Nov 21, 2026',
      note: 'Welcome',
    });
  });

  it('says Declined, never the stored value, and keeps a missing note null', () => {
    const [row] = buildAnsweredClubRows([{ ...base, status: 'denied', reviewNote: null }]);
    expect(row?.answer).toBe('Declined');
    expect(row?.note).toBeNull();
  });

  it('leaves the answered date empty when none was recorded', () => {
    const [row] = buildAnsweredClubRows([{ ...base, reviewedAt: null }]);
    expect(row?.answeredOn).toBe('');
  });
});
