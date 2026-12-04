import { describe, expect, it } from 'vitest';
import { parseOperatorAlert } from './operatorAlertsSelectors';
import {
  MAX_PAGE_ATTEMPTS,
  MAX_REMINDER_ATTEMPTS,
  pageStatusLine,
  parseOperatorAlertPage,
  testPageMessage,
} from './operatorPageSelectors';
import type { OperatorAlertPage, OperatorAlertRow } from './operatorAlertsTypes';

const NOW = Date.parse('2026-11-29T12:00:00Z');

function row(overrides: Partial<OperatorAlertRow> = {}): OperatorAlertRow {
  return {
    id: 'a1',
    created_at: '2026-11-29T11:00:00Z',
    source: 'cron-process-payouts',
    severity: 'error',
    title: 'Payout failed',
    detail: null,
    dedupe_key: null,
    resolved_at: null,
    resolved_by: null,
    ...overrides,
  };
}

function page(overrides: Partial<OperatorAlertPage> = {}): OperatorAlertPage {
  return {
    state: 'paged',
    attempts: 1,
    pagedAt: '2026-11-29T11:55:00Z',
    remindedAt: null,
    reminder: null,
    accepted: 2,
    failed: 0,
    devices: 2,
    ...overrides,
  };
}

describe('parseOperatorAlertPage', () => {
  it('reads the page and its counts from an urgent row', () => {
    expect(
      parseOperatorAlertPage(
        row({
          urgent: true,
          page_state: 'paged',
          page_attempts: 2,
          paged_at: '2026-11-29T11:55:00Z',
          reminded_at: null,
          page_detail: { accepted: 1, failed: 1, devices: 2, endpoints: {} },
        })
      )
    ).toEqual({
      state: 'paged',
      attempts: 2,
      pagedAt: '2026-11-29T11:55:00Z',
      remindedAt: null,
      reminder: null,
      accepted: 1,
      failed: 1,
      devices: 2,
    });
  });

  it('gives an ordinary alert no page at all', () => {
    expect(parseOperatorAlertPage(row())).toBeNull();
    expect(parseOperatorAlert(row())).not.toHaveProperty('page');
  });

  it('reads an unknown state as still sending, never as delivered', () => {
    expect(parseOperatorAlertPage(row({ urgent: true, page_state: 'weird' }))?.state).toBe(
      'pending'
    );
  });
});

describe('pageStatusLine', () => {
  it('says how many devices accepted the page and when', () => {
    expect(pageStatusLine(page(), NOW)).toEqual({
      text: 'Phone alert accepted by 2 devices 5 min ago',
      tone: 'ok',
    });
  });

  it('names a partial delivery and a reminder a device accepted', () => {
    expect(
      pageStatusLine(
        page({
          accepted: 1,
          failed: 1,
          devices: 2,
          remindedAt: '2026-11-29T11:58:00Z',
          reminder: { at: '2026-11-29T11:58:00Z', accepted: 1, attempts: 1 },
        }),
        NOW
      ).text
    ).toBe('Phone alert accepted by 1 of 2 devices 5 min ago. Reminder sent 2 min ago');
  });

  it('never calls a reminder sent from the claim alone', () => {
    // Claimed just now, no result yet: still going out.
    expect(pageStatusLine(page({ remindedAt: '2026-11-29T11:59:30Z' }), NOW)).toEqual({
      text: 'Phone alert accepted by 2 devices 5 min ago. Sending the reminder',
      tone: 'ok',
    });
    // Claimed long ago and no result was ever recorded: the send did not finish.
    expect(pageStatusLine(page({ remindedAt: '2026-11-29T11:40:00Z' }), NOW)).toEqual({
      text: 'Phone alert accepted by 2 devices 5 min ago. Reminder could not be sent',
      tone: 'warn',
    });
    // Recorded, but no device took it.
    expect(
      pageStatusLine(
        page({
          remindedAt: '2026-11-29T11:58:00Z',
          reminder: { at: '2026-11-29T11:58:00Z', accepted: 0, attempts: 0 },
        }),
        NOW
      ).text
    ).toBe('Phone alert accepted by 2 devices 5 min ago. Reminder could not be sent');
  });

  it('shows a failed reminder attempt that is still retrying, then gives up at the cap', () => {
    const failed = (attempts: number) =>
      pageStatusLine(
        page({ reminder: { at: '2026-11-29T11:58:00Z', accepted: 0, attempts } }),
        NOW
      );
    expect(failed(2)).toEqual({
      text: 'Phone alert accepted by 2 devices 5 min ago. Reminder not delivered, trying again (try 2 of 5)',
      tone: 'warn',
    });
    expect(failed(MAX_REMINDER_ATTEMPTS).text).toBe(
      'Phone alert accepted by 2 devices 5 min ago. Reminder could not be sent'
    );
  });

  it('takes the reminder try count from the database claim count, not the stored result', () => {
    // The old worker or a failed result write can leave page_detail behind the claims.
    const read = (reminderAttempts: number) =>
      parseOperatorAlertPage(
        row({
          urgent: true,
          page_state: 'paged',
          reminder_attempts: reminderAttempts,
          page_detail: { reminder: { at: '2026-11-29T11:58:01Z', accepted: 0, attempts: 1 } },
        })
      );
    expect(read(5)?.reminder?.attempts).toBe(5);
    expect(pageStatusLine(read(5)!, NOW).text).toContain('Reminder could not be sent');
  });

  it('shows an exhausted reminder even when no result was ever recorded', () => {
    const capped = parseOperatorAlertPage(
      row({
        urgent: true,
        page_state: 'paged',
        reminder_attempts: 5,
        reminded_at: null,
        page_detail: { accepted: 2, devices: 2 },
      })
    );
    expect(capped?.reminder).toEqual({ at: null, accepted: 0, attempts: 5 });
    expect(pageStatusLine(capped!, NOW).text).toContain('Reminder could not be sent');
    // Never tried: no reminder clause at all.
    expect(
      parseOperatorAlertPage(row({ urgent: true, page_state: 'paged', reminder_attempts: 0 }))
        ?.reminder
    ).toBeNull();
  });

  it('reads the recorded reminder out of page_detail', () => {
    expect(
      parseOperatorAlertPage(
        row({
          urgent: true,
          page_state: 'paged',
          reminded_at: '2026-11-29T11:58:00Z',
          page_detail: {
            reminder: { at: '2026-11-29T11:58:01Z', accepted: 0, failed: 1, attempts: 2 },
          },
        })
      )?.reminder
    ).toEqual({ at: '2026-11-29T11:58:01Z', accepted: 0, attempts: 2 });
  });

  it('calls a pending row out of tries failed, not sending', () => {
    expect(
      pageStatusLine(page({ state: 'pending', accepted: 0, attempts: MAX_PAGE_ATTEMPTS }), NOW)
    ).toEqual({ text: 'Phone alert could not be sent after 5 tries', tone: 'fail' });
    expect(pageStatusLine(page({ state: 'pending', accepted: 0, attempts: 1 }), NOW).text).toBe(
      'Phone alert: sending'
    );
  });

  it('says an attempt that broke before any device was tried is not sent yet', () => {
    expect(
      pageStatusLine(page({ state: 'failed', accepted: 0, failed: 0, attempts: 1 }), NOW).text
    ).toBe('Phone alert not sent yet, trying again (try 1 of 5)');
  });

  it('says no device is set up', () => {
    expect(pageStatusLine(page({ state: 'no_device', accepted: 0 }), NOW)).toEqual({
      text: 'Phone alert: no device set up',
      tone: 'warn',
    });
  });

  it('tells a retrying failure from one that is over', () => {
    expect(
      pageStatusLine(page({ state: 'failed', accepted: 0, failed: 1, attempts: 2 }), NOW).text
    ).toBe('Phone alert failed on 1 device, trying again (try 2 of 5)');
    expect(
      pageStatusLine(
        page({ state: 'failed', accepted: 0, failed: 1, attempts: MAX_PAGE_ATTEMPTS }),
        NOW
      )
    ).toEqual({ text: 'Phone alert could not be sent after 5 tries', tone: 'fail' });
  });
});

describe('testPageMessage', () => {
  it('reports the three outcomes', () => {
    expect(testPageMessage({ outcome: 'sent', sent: 2, devices: 2 })).toBe('Sent to 2 devices');
    expect(testPageMessage({ outcome: 'sent', sent: 1, devices: 1 })).toBe('Sent to 1 device');
    expect(testPageMessage({ outcome: 'no_device', sent: 0, devices: 0 })).toBe(
      'No device set up: turn on alerts in Account'
    );
    expect(testPageMessage({ outcome: 'failed', sent: 0, devices: 1 })).toBe('Sending failed');
  });
});
