import { describe, expect, it } from 'vitest';
import { buildSendButtonLabel, parseMessageShowEmailResult } from '../messageShowEmail';

describe('parseMessageShowEmailResult', () => {
  it('carries the history-write failure flag through to the client', () => {
    expect(
      parseMessageShowEmailResult({
        email_recipients: 3,
        email_sent: 3,
        email_failed: 0,
        email_missing: [],
        email_log_failed: true,
      })
    ).toMatchObject({ recipients: 3, sent: 3, logFailed: true });
  });

  it('defaults logFailed to false', () => {
    expect(parseMessageShowEmailResult({ email_recipients: 1 })?.logFailed).toBe(false);
  });
});

describe('buildSendButtonLabel (MYK9-2963)', () => {
  const preview = (recipients: number) => ({
    recipients,
    sent: 0,
    failed: 0,
    missing: [],
    logFailed: false,
  });

  it('names the audience before the email count is known', () => {
    expect(buildSendButtonLabel({ audience: 'everyone in the show' })).toBe(
      'Send to everyone in the show'
    );
    expect(buildSendButtonLabel({ audience: 'exhibitors in Novice A' })).toBe(
      'Send to exhibitors in Novice A'
    );
  });

  it('names how many people the email reaches once known, at 1 and many', () => {
    expect(buildSendButtonLabel({ audience: 'x', emailPreview: preview(42) })).toBe(
      'Send to x, email 42 people'
    );
    expect(buildSendButtonLabel({ audience: 'x', emailPreview: preview(1) })).toBe(
      'Send to x, email 1 person'
    );
  });

  it('never promises an email when nobody can get one', () => {
    expect(
      buildSendButtonLabel({ audience: 'everyone checked in', emailPreview: preview(0) })
    ).toBe('Send to everyone checked in');
  });

  it('names the one person', () => {
    expect(buildSendButtonLabel({ audience: 'x', personName: 'Ann Lee' })).toBe('Send to Ann Lee');
    expect(
      buildSendButtonLabel({ audience: 'x', personName: 'Ann Lee', emailPreview: preview(1) })
    ).toBe('Send and email Ann Lee');
  });
});
