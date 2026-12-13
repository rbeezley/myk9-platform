// Plain, large-type email copy for access-request notifications. Written for
// people who may not revisit the site on their own: every message says what
// happened, whether they need to do anything, and where to go.

import { brandedEmail, brandedEmailButton, brandedEmailCallout } from '../_shared/brandedEmail.ts';
import { reviewerAudience, type AccessRequestRecord, type Person } from './records.ts';

export interface EmailMessage {
  emailType: string;
  subject: string;
  html: string;
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function paragraph(text: string): string {
  return `<p style="margin: 0 0 16px; font-size: 16px; line-height: 24px;">${text}</p>`;
}

function quote(label: string, text: string): string {
  return brandedEmailCallout(`<p style="margin: 0 0 4px; font-weight: 600; font-size: 14px;">${escapeHtml(label)}</p>
    <p style="margin: 0; font-size: 16px; line-height: 24px; white-space: pre-line;">${escapeHtml(text)}</p>`);
}

function layout(heading: string, body: string, action: { label: string; url: string }): string {
  return brandedEmail({
    title: escapeHtml(heading),
    body: `${body}${brandedEmailButton(escapeHtml(action.url), escapeHtml(action.label))}`,
    footerNote: 'This email was sent by myK9Show because of an access request on your account.',
  });
}

/** What was asked for, in words a requester would use. */
function askedFor(record: AccessRequestRecord): string {
  if (record.kind === 'new_club') return 'club setup';
  if (record.kind === 'membership') return 'club membership';
  return record.requestedRole === 'club_admin' ? 'club-admin access' : 'show-secretary access';
}

/** "at <b>Club</b>" when the request names a club, else nothing. */
function atClub(record: AccessRequestRecord): string {
  return record.clubName ? ` at <strong>${escapeHtml(record.clubName)}</strong>` : '';
}

/** True when the club's own admins decide this request. */
function byClub(record: AccessRequestRecord): boolean {
  return reviewerAudience(record).role === 'club_admin';
}

function hello(person: Person): string {
  return paragraph(`Hi ${escapeHtml(person.name)},`);
}

function openSite(siteUrl: string) {
  return { label: 'Open myK9Show', url: siteUrl };
}

/** Confirmation to the person who made the request. */
export function requesterReceivedEmail(record: AccessRequestRecord, siteUrl: string): EmailMessage {
  const isNewClub = record.kind === 'new_club';
  const what = isNewClub
    ? `your request to set up <strong>${escapeHtml(record.clubName)}</strong> on myK9Show`
    : `your request for ${askedFor(record)}${atClub(record)}`;
  const reviewer = byClub(record) ? 'The club&rsquo;s admins' : 'A myK9Show administrator';
  return {
    emailType: `access_request_${record.kind}_received`,
    subject: isNewClub
      ? `We received your club request: ${record.clubName}`
      : `We received your request for ${askedFor(record)}`,
    html: layout(
      'Your request is waiting for review',
      hello(record.requester) +
        paragraph(`Thank you. We received ${what}.`) +
        paragraph(
          isNewClub && record.clubCreatedOnRequest
            ? 'You can start setting up your club and its first show now. A myK9Show administrator will review the club, and once it is approved you can publish shows. We will email you as soon as it has been reviewed.'
            : `${reviewer} will review it. You do not need to do anything else right now. We will email you as soon as it has been reviewed.`
        ) +
        paragraph('Your account keeps working as usual while you wait.'),
      openSite(siteUrl)
    ),
  };
}

function reviewPlace(record: AccessRequestRecord, siteUrl: string) {
  if (record.kind === 'new_club') {
    return { where: 'Admin &rarr; Onboarding', url: `${siteUrl}/admin/onboarding` };
  }
  if (!byClub(record)) {
    return { where: 'Admin &rarr; Role Requests', url: `${siteUrl}/admin/role-requests` };
  }
  // MYK9-3006: name the club so a reviewer with several clubs lands on this one's Members tab,
  // where the pending-requests card sits above the list. The route is club-admin guarded, so a
  // signed-out reviewer signs in and returns to that club. The link only opens a page; the
  // reviewer's own grant still decides what it shows, and nothing is approved on open.
  // Without a club id (should not happen for a club-scoped request) keep the generic page.
  const url = record.clubId
    ? `${siteUrl}/club-admin/members/${encodeURIComponent(record.clubId)}`
    : `${siteUrl}/club-admin/members`;
  return { where: 'your club&rsquo;s Members page', url };
}

/** Notice to a reviewer (site admin or club admin) that a request is waiting. */
export function reviewerNoticeEmail(record: AccessRequestRecord, siteUrl: string): EmailMessage {
  const who = escapeHtml(record.requester.name);
  const email = record.requester.email ? ` (${escapeHtml(record.requester.email)})` : '';
  const club = escapeHtml(record.clubName);
  const detail =
    record.kind === 'new_club'
      ? `${who}${email} asked to set up a new club: <strong>${club}</strong>.`
      : record.kind === 'membership'
        ? `${who}${email} asked to join <strong>${club}</strong> as a member.`
        : `${who}${email} asked for ${askedFor(record)}${atClub(record)}.`;
  const place = reviewPlace(record, siteUrl);
  return {
    emailType: `access_request_${record.kind}_submitted`,
    subject:
      record.kind === 'new_club'
        ? `New club request: ${record.clubName}`
        : `${record.requester.name} is waiting for ${askedFor(record)}${record.clubName ? ` at ${record.clubName}` : ''}`,
    html: layout(
      'A request is waiting for your review',
      paragraph(detail) +
        (record.requesterNote?.trim() ? quote('Their reason', record.requesterNote.trim()) : '') +
        paragraph(
          `You can approve or deny it in myK9Show under ${place.where}. Nothing changes until you do.`
        ),
      { label: 'Review the request', url: place.url }
    ),
  };
}

function approvedCopy(record: AccessRequestRecord): { subject: string; body: string } {
  const club = escapeHtml(record.clubName);
  if (record.kind === 'new_club' && record.clubCreatedOnRequest) {
    // MYK9-2046: she has built in the club since asking, so approval is the news.
    return {
      subject: `Your club is ready: ${record.clubName}`,
      body:
        paragraph(
          `Your request was approved. <strong>${club}</strong> is now approved in myK9Show.`
        ) +
        paragraph(
          'You can now publish your shows so exhibitors can enter. Sign in to get started.'
        ),
    };
  }
  if (record.kind === 'new_club') {
    // An older request made no club until approval, so approval sets it up.
    return {
      subject: `Your club is ready: ${record.clubName}`,
      body:
        paragraph(
          `Your request was approved. <strong>${club}</strong> is now set up in myK9Show.`
        ) +
        paragraph(
          'Club-admin access is now available on your account, so you can manage the club and set up its shows. Sign in to get started.'
        ),
    };
  }
  if (record.kind === 'membership') {
    return {
      subject: `Welcome to ${record.clubName}`,
      body:
        paragraph(
          `<strong>${club}</strong> approved your membership request. You are now on the club&rsquo;s member list.`
        ) +
        paragraph(
          'Membership does not include permission to set up or run shows. If you help run shows, ask the club for secretary access separately.'
        ),
    };
  }
  if (record.requestedRole === 'club_admin') {
    return {
      subject: 'Club-admin access approved',
      body:
        paragraph(`Your request for club-admin access${atClub(record)} was approved.`) +
        paragraph('Club-admin access is now available on your account. Sign in to get started.'),
    };
  }
  return {
    subject: `Show access approved${record.clubName ? ` at ${record.clubName}` : ''}`,
    body:
      paragraph(`Your request for show-secretary access${atClub(record)} was approved.`) +
      paragraph(
        'Show-secretary access is now available on your account, so you can set up and run the club&rsquo;s shows.'
      ),
  };
}

/** What the decline did to the requester's account, so the email never contradicts it. */
function deniedOutcome(record: AccessRequestRecord): string {
  if (record.kind === 'new_club' && record.clubDeleted) {
    return paragraph(
      `<strong>${escapeHtml(record.clubName)}</strong> has been removed from myK9Show, and your access to it has ended. Anything you started building for it is no longer available.`
    );
  }
  if (record.kind === 'new_club' && record.clubCreatedOnRequest) {
    return paragraph(
      `The club is still on your account, but you cannot publish shows for <strong>${escapeHtml(record.clubName)}</strong> until it is approved.`
    );
  }
  return paragraph('Nothing else on your account has changed.');
}

/** The decision, sent to the requester. The reviewer's note is included when one exists. */
export function decisionEmail(
  record: AccessRequestRecord,
  decision: 'approved' | 'denied',
  siteUrl: string
): EmailMessage {
  const note = record.reviewerNote?.trim() || null;
  const emailType = `access_request_${record.kind}_${decision}`;

  if (decision === 'approved') {
    const copy = approvedCopy(record);
    return {
      emailType,
      subject: copy.subject,
      html: layout(
        'Your request was approved',
        hello(record.requester) + copy.body + (note ? quote('Their note', note) : ''),
        openSite(siteUrl)
      ),
    };
  }

  const clubReviewed = byClub(record);
  const reviewer = clubReviewed ? escapeHtml(record.clubName) : 'The myK9Show team';
  const target =
    record.kind === 'new_club'
      ? ` for <strong>${escapeHtml(record.clubName)}</strong>`
      : clubReviewed
        ? ''
        : atClub(record);
  const explanation = note
    ? quote('Their note', note)
    : paragraph(
        clubReviewed
          ? 'The club did not include a reason. If you have questions, please contact the club directly.'
          : 'We could not approve it as submitted. If you think this is a mistake, contact myK9Show support from the Help menu.'
      );
  return {
    emailType,
    subject: `Update on your ${askedFor(record)} request`,
    html: layout(
      'Your request was not approved',
      hello(record.requester) +
        paragraph(
          `${reviewer} reviewed your request for ${askedFor(record)}${target} and did not approve it.`
        ) +
        explanation +
        deniedOutcome(record),
      openSite(siteUrl)
    ),
  };
}
