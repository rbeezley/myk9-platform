import { describe, expect, it } from 'vitest';
import { parseOperatorAlert } from './operatorAlertsSelectors';
import {
  MAX_PAGE_ATTEMPTS,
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

  it('names a partial delivery and the reminder', () => {
    expect(
      pageStatusLine(
        page({ accepted: 1, failed: 1, devices: 2, remindedAt: '2026-11-29T11:58:00Z' }),
        NOW
      ).text
    ).toBe('Phone alert accepted by 1 of 2 devices 5 min ago. Reminder sent 2 min ago');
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
