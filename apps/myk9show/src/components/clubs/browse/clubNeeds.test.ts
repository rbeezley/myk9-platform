import { describe, expect, it } from 'vitest';
import { clubNeeds, clubNeedsByClub, type ClubReadinessRow } from './clubNeeds';

const row = (over: Partial<ClubReadinessRow> = {}): ClubReadinessRow => ({
  club_id: 'c1',
  blockers: [],
  has_published_or_draft_show: true,
  request_status: 'approved',
  ...over,
});

const labels = (r: ClubReadinessRow) => clubNeeds(r).map(n => n.label);

describe('clubNeeds', () => {
  it('shows nothing for a ready club', () => {
    expect(clubNeeds(row())).toEqual([]);
  });

  it('says Declined, not Waiting for approval, when the request was denied', () => {
    expect(labels(row({ blockers: ['club_not_approved'], request_status: 'denied' }))).toEqual([
      'Declined',
    ]);
  });

  it('says Waiting for approval and links to Onboarding', () => {
    expect(clubNeeds(row({ blockers: ['club_not_approved'], request_status: 'pending' }))).toEqual([
      { kind: 'approval', label: 'Waiting for approval', href: '/admin/onboarding' },
    ]);
  });

  it('treats a club with no request (null status) as waiting', () => {
    expect(labels(row({ blockers: ['club_not_approved'], request_status: null }))).toEqual([
      'Waiting for approval',
    ]);
  });

  it('says No bank account and links to the club Payments tab', () => {
    expect(clubNeeds(row({ blockers: ['payouts_not_enabled'] }))).toEqual([
      { kind: 'bank', label: 'No bank account', href: '/clubs/c1?tab=payments' },
    ]);
  });

  it('says No show yet', () => {
    expect(labels(row({ has_published_or_draft_show: false }))).toEqual(['No show yet']);
  });

  it('combines the lines in order', () => {
    expect(
      labels(
        row({
          blockers: ['club_not_approved', 'payouts_not_enabled'],
          has_published_or_draft_show: false,
          request_status: 'pending',
        })
      )
    ).toEqual(['Waiting for approval', 'No bank account', 'No show yet']);
  });

  it('ignores a denied status when the club is no longer blocked on approval', () => {
    expect(labels(row({ request_status: 'denied' }))).toEqual([]);
  });
});

describe('clubNeedsByClub', () => {
  it('keeps only clubs that need something', () => {
    const map = clubNeedsByClub([row(), row({ club_id: 'c2', blockers: ['payouts_not_enabled'] })]);
    expect([...map.keys()]).toEqual(['c2']);
  });
});
