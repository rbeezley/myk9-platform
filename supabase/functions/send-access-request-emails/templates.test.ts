// @vitest-environment node
import { describe, expect, it } from 'vitest';

import type { AccessRequestRecord } from './records.ts';
import {
  decisionEmail,
  escapeHtml,
  requesterReceivedEmail,
  reviewerNoticeEmail,
} from './templates.ts';

const SITE = 'https://myk9show.test';

function record(overrides: Partial<AccessRequestRecord> = {}): AccessRequestRecord {
  return {
    kind: 'new_club',
    id: '11111111-1111-4111-8111-111111111111',
    status: 'pending',
    requester: { name: 'Rita Tester', email: 'rita@example.test' },
    clubId: null,
    clubName: 'Heartland Dog Club',
    requestedRole: null,
    requesterNote: null,
    reviewerNote: null,
    clubCreatedOnRequest: true,
    clubDeleted: false,
    ...overrides,
  };
}

describe('requesterReceivedEmail', () => {
  it('names the club and says the request is waiting for review', () => {
    const email = requesterReceivedEmail(record(), SITE);

    expect(email.emailType).toBe('access_request_new_club_received');
    expect(email.subject).toContain('Heartland Dog Club');
    expect(email.html).toContain('waiting for review');
    expect(email.html).toContain('Heartland Dog Club');
  });

  it('tells a new-club requester to build now and that approval lets her publish', () => {
    const email = requesterReceivedEmail(record(), SITE);

    expect(email.html).toContain('You can start setting up your club and its first show now.');
    expect(email.html).toContain('once it is approved you can publish shows');
    expect(email.html).not.toContain('You do not need to do anything else right now');
  });

  it('keeps the wait wording for an older new-club request that made no club yet', () => {
    const email = requesterReceivedEmail(record({ clubCreatedOnRequest: false }), SITE);

    expect(email.html).toContain('You do not need to do anything else right now');
    expect(email.html).not.toContain('You can start setting up your club');
  });

  it('keeps the wait-for-review wording for membership and role requests', () => {
    const membership = requesterReceivedEmail(record({ kind: 'membership', clubId: 'c1' }), SITE);
    const role = requesterReceivedEmail(record({ kind: 'role', requestedRole: 'secretary' }), SITE);

    expect(membership.html).toContain('You do not need to do anything else right now');
    expect(role.html).toContain('You do not need to do anything else right now');
  });

  it('describes the thing asked for on club requests', () => {
    expect(
      requesterReceivedEmail(record({ kind: 'role', requestedRole: 'secretary' }), SITE).html
    ).toContain('show-secretary access');
    expect(requesterReceivedEmail(record({ kind: 'membership' }), SITE).html).toContain(
      'club membership'
    );
  });
});

describe('reviewerNoticeEmail', () => {
  it('gives a site admin the requester name, email and club, and links to Onboarding', () => {
    const email = reviewerNoticeEmail(
      record({ requesterNote: 'We run four trials a year.' }),
      SITE
    );

    expect(email.emailType).toBe('access_request_new_club_submitted');
    expect(email.html).toContain('Rita Tester');
    expect(email.html).toContain('rita@example.test');
    expect(email.html).toContain('Heartland Dog Club');
    expect(email.html).toContain('We run four trials a year.');
    expect(email.html).toContain(`${SITE}/admin/onboarding`);
  });

  it('sends a club admin to the club Members page with the reason', () => {
    const email = reviewerNoticeEmail(
      record({
        kind: 'role',
        requestedRole: 'secretary',
        clubId: 'club-1',
        requesterNote: 'I run entries.',
      }),
      SITE
    );

    expect(email.emailType).toBe('access_request_role_submitted');
    expect(email.html).toContain('show-secretary access');
    expect(email.html).toContain('I run entries.');
    expect(email.html).toContain(`${SITE}/club-admin/members/club-1`);
    expect(email.html).not.toContain('/club-admin/members"');
  });

  it("sends a membership request to that club's Members tab", () => {
    const email = reviewerNoticeEmail(
      record({ kind: 'membership', clubId: 'club-2', clubName: 'Second Club' }),
      SITE
    );

    expect(email.emailType).toBe('access_request_membership_submitted');
    expect(email.html).toContain(`${SITE}/club-admin/members/club-2`);
  });

  it('encodes the club id in the link', () => {
    const email = reviewerNoticeEmail(
      record({ kind: 'membership', clubId: 'a/b?c', clubName: 'Odd' }),
      SITE
    );

    expect(email.html).toContain(`${SITE}/club-admin/members/a%2Fb%3Fc`);
  });

  it('sends a site admin to Role Requests for a role request with no club', () => {
    const email = reviewerNoticeEmail(
      record({ kind: 'role', requestedRole: 'club_admin', clubId: null, clubName: '' }),
      SITE
    );

    expect(email.html).toContain(`${SITE}/admin/role-requests`);
    expect(email.html).toContain('club-admin access');
  });

  it('escapes everything a requester typed', () => {
    const email = reviewerNoticeEmail(
      record({
        requester: { name: '<script>x</script>', email: 'rita@example.test' },
        clubName: 'A & B <Club>',
        requesterNote: '"quoted" <b>bold</b>',
      }),
      SITE
    );

    expect(email.html).not.toContain('<script>');
    expect(email.html).not.toContain('<b>bold</b>');
    expect(email.html).toContain('A &amp; B &lt;Club&gt;');
  });
});

describe('decisionEmail', () => {
  it('tells a new-club requester the club is approved and shows can be published', () => {
    const email = decisionEmail(record({ status: 'approved' }), 'approved', SITE);

    expect(email.emailType).toBe('access_request_new_club_approved');
    expect(email.html).toContain('You can now publish your shows so exhibitors can enter.');
    expect(email.html).not.toContain('Club-admin access is now available');
    // The club was set up when she asked (MYK9-2046); approval is the news, not the setup.
    expect(email.html).toContain('is now approved in myK9Show.');
    expect(email.html).not.toContain('is now set up');
    expect(email.html).toContain('Heartland Dog Club');
  });

  it('keeps the set-up wording when approval is what made the club (older request paths)', () => {
    const email = decisionEmail(
      record({ status: 'approved', clubCreatedOnRequest: false }),
      'approved',
      SITE
    );

    expect(email.html).toContain('is now set up in myK9Show.');
    expect(email.html).toContain('Club-admin access is now available on your account');
    expect(email.html).not.toContain('You can now publish your shows');
  });

  it('tells a secretary requester that show-secretary access is available', () => {
    const email = decisionEmail(
      record({ kind: 'role', requestedRole: 'secretary', status: 'approved', clubId: 'club-1' }),
      'approved',
      SITE
    );

    expect(email.emailType).toBe('access_request_role_approved');
    expect(email.html).toContain('Show-secretary access is now available');
  });

  it('includes the reviewer note on a denial when one was entered', () => {
    const email = decisionEmail(
      record({ status: 'denied', reviewerNote: 'This club is already on myK9Show.' }),
      'denied',
      SITE
    );

    expect(email.emailType).toBe('access_request_new_club_denied');
    expect(email.html).toContain('This club is already on myK9Show.');
  });

  it('uses a clear generic explanation on a denial without a note', () => {
    const newClub = decisionEmail(record({ status: 'denied' }), 'denied', SITE);
    const club = decisionEmail(
      record({ kind: 'membership', clubId: 'club-1', status: 'denied', reviewerNote: '  ' }),
      'denied',
      SITE
    );

    expect(newClub.html).toContain('contact myK9Show support');
    expect(club.html).toContain('did not include a reason');
  });

  it('says the club was removed and access ended when the decline deleted it', () => {
    const email = decisionEmail(
      record({ status: 'denied', reviewerNote: 'fake club', clubDeleted: true }),
      'denied',
      SITE
    );

    expect(email.html).toContain('has been removed from myK9Show');
    expect(email.html).toContain('your access to it has ended');
    expect(email.html).not.toContain('Nothing else on your account has changed');
  });

  it('says the club is kept but cannot publish when the decline kept it', () => {
    const email = decisionEmail(record({ status: 'denied' }), 'denied', SITE);

    expect(email.html).toContain('The club is still on your account');
    expect(email.html).toContain('cannot publish shows');
    expect(email.html).not.toContain('has been removed');
    expect(email.html).not.toContain('Nothing else on your account has changed');
  });

  it('keeps the plain line for requests that never made a club', () => {
    const legacy = decisionEmail(
      record({ status: 'denied', clubCreatedOnRequest: false }),
      'denied',
      SITE
    );
    const membership = decisionEmail(
      record({ kind: 'membership', clubId: 'club-1', status: 'denied' }),
      'denied',
      SITE
    );

    expect(legacy.html).toContain('Nothing else on your account has changed');
    expect(membership.html).toContain('Nothing else on your account has changed');
  });

  it('includes a note on an approval too', () => {
    const email = decisionEmail(
      record({
        kind: 'membership',
        clubId: 'club-1',
        status: 'approved',
        reviewerNote: 'Welcome!',
      }),
      'approved',
      SITE
    );

    expect(email.html).toContain('Welcome!');
    expect(email.html).toContain('does not include permission to set up or run shows');
  });
});

describe('escapeHtml', () => {
  it('escapes the five HTML-significant characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#039;&amp;&#039;&lt;/a&gt;'
    );
  });
});
