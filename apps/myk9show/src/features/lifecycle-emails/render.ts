import type { LifecycleEmailStepType } from './types';
import { buildMultiEntryDecisionLines } from './multiEntryDecision';
import { formatResultsAvailableEmail } from '../../../../../supabase/functions/_shared/resultsAvailableEmail.ts';
import { publicVenueLines } from '../../../../../supabase/functions/_shared/showPublicFacts.ts';

export interface LifecycleEmailShowContext {
  name: string;
  startDate?: string | null;
  endDate?: string | null;
  location?: string | null;
  venueName?: string | null;
}

export interface LifecycleEmailRecipientContext {
  name?: string | null;
  email?: string | null;
}

export interface LifecycleEmailEntryContext {
  dogName?: string | null;
  className?: string | null;
  /** The class's trial day (YYYY-MM-DD): tells apart the same class entered on two days. */
  trialDate?: string | null;
  /** The class's trial number, listed with the day when one email covers several classes. */
  trialNumber?: string | null;
  armbandNumber?: string | null;
  /** The trial registry whose number is missing (registration_number_needed). */
  registryName?: string | null;
  paymentStatus?: string | null;
  amountDue?: number | null;
  /**
   * The other entries of the same registration decided in the same action. Present only when
   * one Accept or Waitlist covered several classes: the email then lists them all.
   */
  alsoDecided?: LifecycleEmailEntryContext[];
}

export interface LifecycleEmailPreviewInput {
  stepType: LifecycleEmailStepType;
  show: LifecycleEmailShowContext;
  recipient: LifecycleEmailRecipientContext;
  entry?: LifecycleEmailEntryContext | null;
  subject?: string | null;
  body?: string | null;
  secretaryNote?: string | null;
  scheduleSummary?: string | null;
  resultsUrl?: string | null;
}

export interface LifecycleDecisionCorrectionDraftInput {
  showName: string;
  recipientName?: string | null;
  dogName?: string | null;
  previousDecision: 'accepted' | 'waitlisted';
  currentDecisionLabel: string;
}

export interface LifecycleEmailPreview {
  subject: string;
  bodyText: string;
  secretaryNote: string;
  html: string;
  warnings: string[];
}

export function buildLifecycleEmailPreview(
  input: LifecycleEmailPreviewInput
): LifecycleEmailPreview {
  const draft = buildLifecycleEmailDraft(input);
  const subject = cleanText(input.subject) || draft.subject;
  const bodyText = cleanText(input.body) || draft.body;
  const secretaryNote = cleanText(input.secretaryNote) ?? '';
  const warnings = buildWarnings(input);
  const noteHtml = secretaryNote
    ? `<div style="background-color:#eff6ff;border-left:4px solid #3b82f6;border-radius:6px;padding:16px;margin-top:18px;"><p style="margin:0 0 4px;font-weight:600;color:#1e40af;">From the show secretary</p>${textToHtml(secretaryNote)}</div>`
    : '';

  const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;margin:0;padding:0;background:#f3f4f6;color:#1f2937;">
  <div style="max-width:600px;margin:0 auto;padding:20px;">
    <div style="background:#fff;border-radius:8px;overflow:hidden;">
      <div style="background:#1f2937;padding:20px 24px;">
        <p style="margin:0;color:#fff;font-size:20px;font-weight:700;">myK9Show</p>
      </div>
      <div style="padding:28px 24px;">
        <h1 style="margin:0 0 16px;font-size:22px;color:#111827;">${escapeHtml(subject)}</h1>
        ${textToHtml(bodyText)}
        ${noteHtml}
      </div>
    </div>
  </div>
</body>
</html>`;

  return {
    subject,
    bodyText,
    secretaryNote,
    html,
    warnings,
  };
}

export function buildLifecycleEmailDraft(input: LifecycleEmailPreviewInput): {
  subject: string;
  body: string;
} {
  const showName = input.show.name || 'the show';
  const greeting = `Hi ${input.recipient.name?.trim() || 'there'},`;
  const showLine = buildShowLine(input.show);

  switch (input.stepType) {
    case 'accepted':
      return {
        subject: `${input.entry?.alsoDecided?.length ? 'Entries' : 'Entry'} accepted - ${showName}`,
        body: joinLines([
          greeting,
          '',
          ...(input.entry?.alsoDecided?.length
            ? buildMultiEntryDecisionLines(input.entry, showName, {
                verb: 'have been accepted for',
                withArmbands: true,
              })
            : [
                `Your entry${input.entry?.dogName ? ` for ${input.entry.dogName}` : ''} has been accepted for ${showName}.`,
                input.entry?.className ? `Class: ${input.entry.className}` : null,
                input.entry?.armbandNumber ? `Armband: ${input.entry.armbandNumber}` : null,
              ]),
          input.entry?.amountDue && input.entry.amountDue > 0
            ? `Amount due: $${input.entry.amountDue.toFixed(2)}`
            : null,
          showLine,
          '',
          'Thank you, and we will see you at the show.',
        ]),
      };
    case 'waitlisted':
      return {
        subject: `${input.entry?.alsoDecided?.length ? 'Entries' : 'Entry'} waitlisted - ${showName}`,
        body: joinLines([
          greeting,
          '',
          ...(input.entry?.alsoDecided?.length
            ? buildMultiEntryDecisionLines(input.entry, showName, {
                verb: 'are on the waitlist for',
                withArmbands: false,
              })
            : [
                `Your entry${input.entry?.dogName ? ` for ${input.entry.dogName}` : ''} is on the waitlist for ${showName}.`,
                input.entry?.className ? `Class: ${input.entry.className}` : null,
              ]),
          'We will let you know if a spot opens.',
          showLine,
        ]),
      };
    case 'two_week_reminder':
      return {
        subject: `${showName} is two weeks away`,
        body: joinLines([
          greeting,
          '',
          `${showName} is coming up in two weeks.`,
          showLine,
          input.scheduleSummary,
          'Please check your entry details and watch for any updates from the show secretary.',
        ]),
      };
    case 'day_before_reminder':
      return {
        subject: `${showName} is tomorrow`,
        body: joinLines([
          greeting,
          '',
          `${showName} is tomorrow.`,
          showLine,
          input.scheduleSummary,
          'Please bring what you need for check-in and watch for any show-day updates.',
        ]),
      };
    case 'results_available':
      // MYK9-2426: the same text the server sends (one formatter for both).
      return formatResultsAvailableEmail({
        showName,
        recipientName: input.recipient.name,
        resultsUrl: input.resultsUrl,
      });
    // MYK9-2124: the server writes and sends this one itself, from the show's data at send
    // time (send-lifecycle-email, lifecycle-email-showChanged.ts); no screen drafts it.
    case 'show_changed':
      return {
        subject: `Update to ${showName}`,
        body: joinLines([
          greeting,
          '',
          `The date or venue for ${showName} has changed. Here is what it is now.`,
          showLine,
        ]),
      };
    // MYK9-2125: written and sent by the server from the classes' judges at send time
    // (send-lifecycle-email, lifecycle-email-judgeChanged.ts); no screen drafts it.
    case 'judge_changed':
      return {
        subject: `Judge change for ${showName}`,
        body: joinLines([
          greeting,
          '',
          `The judge for a class you are entered in at ${showName} has changed.`,
          showLine,
        ]),
      };
    // MYK9-2126: written and sent by the server from the entries' current state at send time
    // (send-lifecycle-email, lifecycle-email-entryChanged.ts); no screen drafts it.
    case 'entry_changed':
      return {
        subject: `Change to your entry at ${showName}`,
        body: joinLines([
          greeting,
          '',
          `The trial secretary made a change to your entry at ${showName}.`,
          showLine,
        ]),
      };
    // MYK9-2127: written and sent by the server at send time (send-lifecycle-email,
    // lifecycle-email-showCancelled.ts); no screen drafts it. The money line is the owner's.
    case 'show_cancelled':
      return {
        subject: `${showName} has been cancelled`,
        body: joinLines([
          greeting,
          '',
          `${showName} has been cancelled.`,
          'The club will contact you about your entry fees.',
          showLine,
        ]),
      };
    // MYK9-2001: written and sent by the server from the entries' recorded state at send time
    // (send-lifecycle-email, lifecycle-email-pullOut.ts); no screen drafts it.
    case 'pulled_out':
      return {
        subject: `Entries removed at ${showName}`,
        body: joinLines([
          greeting,
          '',
          `Here is what we recorded for you at ${showName}.`,
          showLine,
        ]),
      };
    // MYK9-2249: written and sent by the server at send time (send-lifecycle-email,
    // lifecycle-email-refundDenied.ts); no screen drafts it.
    case 'refund_denied':
      return {
        subject: `Refund decision at ${showName}`,
        body: joinLines([
          greeting,
          '',
          `The trial secretary decided there is no refund.`,
          showLine,
        ]),
      };
    case 'registration_number_needed': {
      const dogName = input.entry?.dogName?.trim() || 'your dog';
      const registry = input.entry?.registryName?.trim();
      const number = registry ? `${registry} registration number` : 'registration number';
      return {
        subject: `Registration number needed for ${dogName} - ${showName}`,
        body: joinLines([
          greeting,
          '',
          `Your entry for ${dogName} at ${showName} is held, but we need ${dogName}'s ${number}.`,
          input.entry?.className ? `Class: ${input.entry.className}` : null,
          showLine,
          '',
          'To add it, either:',
          `- open ${dogName} in myK9Show and add the number under Registrations, or`,
          '- send the number to the show secretary and they will add it for you.',
          '',
          `${dogName} keeps its place in the class. Once the number is on file the entry is complete and you do not need to do anything else.`,
        ]),
      };
    }
  }
}

export function buildLifecycleDecisionCorrectionDraft(
  input: LifecycleDecisionCorrectionDraftInput
): {
  subject: string;
  body: string;
} {
  const showName = input.showName || 'the show';
  const dogName = input.dogName?.trim();
  const entryLabel = dogName ? `your entry for ${dogName}` : 'your entry';
  const greeting = `Hi ${input.recipientName?.trim() || 'there'},`;
  const previousLabel = input.previousDecision === 'accepted' ? 'accepted' : 'waitlisted';

  return {
    subject: `Correction for ${dogName || 'your entry'} - ${showName}`,
    body: joinLines([
      greeting,
      '',
      `Please disregard the earlier ${previousLabel} email for ${entryLabel} at ${showName}.`,
      `The current decision for ${entryLabel} is: ${input.currentDecisionLabel}.`,
      '',
      'We are sorry for the confusion. Please contact the show secretary with any questions.',
    ]),
  };
}

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function textToHtml(value: string): string {
  return value
    .split(/\n{2,}/)
    .map(paragraph => paragraph.trim())
    .filter(Boolean)
    .map(
      paragraph =>
        `<p style="margin:0 0 12px;line-height:1.6;">${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`
    )
    .join('');
}

function buildWarnings(input: LifecycleEmailPreviewInput): string[] {
  const warnings: string[] = [];
  if (!input.recipient.email) warnings.push('Recipient email is missing.');
  if (
    (input.stepType === 'accepted' || input.stepType === 'waitlisted') &&
    !input.entry?.className
  ) {
    warnings.push('Class detail is missing.');
  }
  if (input.stepType === 'accepted' && !input.entry?.armbandNumber) {
    warnings.push('Armband is not assigned yet.');
  }
  if (input.stepType === 'results_available' && !input.resultsUrl) {
    warnings.push('Results link is not available yet.');
  }
  return warnings;
}

function buildShowLine(show: LifecycleEmailShowContext): string | null {
  const parts = [
    formatDateRange(show.startDate, show.endDate),
    // MYK9-2635: the venue by the rule every public surface uses. Callers that do not load the
    // venue pass none, so nothing is said rather than "Venue to be announced".
    publicVenueLines({ location: show.location, venue_name: show.venueName }).join(', '),
  ].filter(Boolean);
  return parts.length ? parts.join(' - ') : null;
}

function formatDateRange(startDate?: string | null, endDate?: string | null): string | null {
  if (!startDate) return null;
  if (!endDate || endDate === startDate) return startDate;
  return `${startDate} to ${endDate}`;
}

function cleanText(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

function joinLines(lines: Array<string | null | undefined>): string {
  return lines.filter(line => line !== null && line !== undefined).join('\n');
}
