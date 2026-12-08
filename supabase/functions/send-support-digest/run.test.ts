// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import {
  isSendTime,
  MISS_RETENTION_DAYS,
  previousDigestStart,
  runSupportDigest,
  type RunDeps,
} from './run.ts';

// 2026-12-07 is a Monday. Central is UTC-6 in December, so 14:00Z is 8 AM.
const MONDAY_8AM = new Date('2026-12-07T14:00:00Z');

function deps(overrides: Partial<RunDeps> = {}): RunDeps {
  return {
    loadTickets: vi.fn().mockResolvedValue([{ subject: 's', questionTag: 'S-06' }]),
    loadMisses: vi.fn().mockResolvedValue([{ question: 'Where is x?', route: '/a' }]),
    purgeMisses: vi.fn().mockResolvedValue(undefined),
    recipients: vi.fn().mockResolvedValue(['owner@example.com']),
    sendEmail: vi.fn().mockResolvedValue('msg-1'),
    apiKey: 'key',
    appOrigin: 'https://myk9show.com',
    now: MONDAY_8AM,
    ...overrides,
  };
}

describe('isSendTime', () => {
  it('is true only at 8 AM Monday Central, in winter and summer', () => {
    expect(isSendTime(new Date('2026-12-07T14:00:00Z'))).toBe(true);
    expect(isSendTime(new Date('2026-12-07T13:00:00Z'))).toBe(false);
    expect(isSendTime(new Date('2026-07-06T13:00:00Z'))).toBe(true);
    expect(isSendTime(new Date('2026-07-06T14:00:00Z'))).toBe(false);
    expect(isSendTime(new Date('2026-12-08T14:00:00Z'))).toBe(false);
  });
});

describe('previousDigestStart', () => {
  it('is 8 AM Central the Monday before, across both daylight-saving changes', () => {
    // Plain week in standard time.
    expect(previousDigestStart(new Date('2026-12-07T14:00:00Z'))).toEqual(
      new Date('2026-11-30T14:00:00Z')
    );
    // Fall back (Nov 1 2026): last Monday was still CDT, so the window is 169 hours.
    expect(previousDigestStart(new Date('2026-11-02T14:00:00Z'))).toEqual(
      new Date('2026-10-26T13:00:00Z')
    );
    // Spring forward (Mar 8 2027): last Monday was CST, so the window is 167 hours.
    expect(previousDigestStart(new Date('2027-03-15T13:00:00Z'))).toEqual(
      new Date('2027-03-08T14:00:00Z')
    );
  });
});

describe('runSupportDigest', () => {
  it('does nothing outside the send hour', async () => {
    const d = deps({ now: new Date('2026-12-07T13:00:00Z') });
    await expect(runSupportDigest(d)).resolves.toEqual({
      status: 'skipped',
      reason: 'not_monday_8am_central',
    });
    expect(d.sendEmail).not.toHaveBeenCalled();
    expect(d.loadTickets).not.toHaveBeenCalled();
  });

  it('reads the past seven days, emails each recipient once per Monday, then purges old misses', async () => {
    const d = deps();
    await expect(runSupportDigest(d)).resolves.toEqual({
      status: 'sent',
      sent: 1,
      failed: 0,
      rows: 2,
    });

    expect(d.loadTickets).toHaveBeenCalledWith(new Date('2026-11-30T14:00:00Z'), MONDAY_8AM);
    expect(d.loadMisses).toHaveBeenCalledWith(new Date('2026-11-30T14:00:00Z'), MONDAY_8AM);
    expect(d.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: 'owner@example.com',
        idempotencyKey: 'support-digest-2026-12-07-owner@example.com',
      })
    );
    const cutoff = new Date(MONDAY_8AM.getTime() - MISS_RETENTION_DAYS * 86_400_000);
    expect(d.purgeMisses).toHaveBeenCalledWith(cutoff);
  });

  it('still sends an empty week as a one-line email', async () => {
    const d = deps({
      loadTickets: vi.fn().mockResolvedValue([]),
      loadMisses: vi.fn().mockResolvedValue([]),
    });
    await runSupportDigest(d);
    expect(d.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        subject: expect.stringContaining('no unanswered questions'),
        html: expect.stringContaining('no unanswered questions this week'),
      })
    );
  });

  it('keeps the miss data when nothing was sent', async () => {
    const d = deps({ sendEmail: vi.fn().mockRejectedValue(new Error('down')) });
    await expect(runSupportDigest(d)).resolves.toMatchObject({ sent: 0, failed: 1 });
    expect(d.purgeMisses).not.toHaveBeenCalled();
  });

  it('reports no recipients without sending', async () => {
    const d = deps({ recipients: vi.fn().mockResolvedValue([]) });
    await expect(runSupportDigest(d)).resolves.toEqual({ status: 'no_recipients' });
    expect(d.sendEmail).not.toHaveBeenCalled();
  });
});
