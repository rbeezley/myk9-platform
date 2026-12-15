// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { buildFollowAlertHtml, formatClose } from './email.ts';
import { runClubFollowAlerts, type ClaimedAlert, type RunDeps } from './run.ts';

const alert = (over: Partial<ClaimedAlert> = {}): ClaimedAlert => ({
  showId: 'show-1',
  showName: 'Spring <Trial>',
  clubName: 'Heartland Scent Work Club',
  authUserId: 'user-1',
  unsubscribeToken: 'tok-1',
  closesAt: '2027-02-10T23:01:00Z',
  timeZone: 'America/Chicago',
  ...over,
});

function deps(over: Partial<RunDeps> = {}): RunDeps {
  return {
    claim: async () => [alert()],
    addressFor: async () => 'pat@example.test',
    sendEmail: vi.fn(async () => 'msg-1'),
    finish: vi.fn(async () => undefined),
    logAttempt: vi.fn(async () => undefined),
    apiKey: 'key',
    appOrigin: 'https://myk9show.com',
    ...over,
  };
}

describe('runClubFollowAlerts', () => {
  it('sends one email per claimed follower and marks it sent', async () => {
    const d = deps();
    const summary = await runClubFollowAlerts(d);
    expect(summary).toEqual({ sent: 1, noAddress: 0, failed: 0 });
    expect(d.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient: 'pat@example.test',
        subject: 'Entries are open: Spring <Trial>',
        idempotencyKey: 'club-follow-alert-show-1-user-1',
      })
    );
    expect(d.finish).toHaveBeenCalledWith('show-1', 'user-1');
  });

  it('does not mark an alert sent when the provider gives no message id, or throws', async () => {
    const noId = deps({ sendEmail: vi.fn(async () => null) });
    expect((await runClubFollowAlerts(noId)).failed).toBe(1);
    expect(noId.finish).not.toHaveBeenCalled();
    const boom = deps({
      sendEmail: vi.fn(async () => {
        throw new Error('network');
      }),
    });
    expect((await runClubFollowAlerts(boom)).failed).toBe(1);
    expect(boom.finish).not.toHaveBeenCalled();
  });

  it('closes an alert with no address without sending', async () => {
    const d = deps({ addressFor: async () => null });
    expect(await runClubFollowAlerts(d)).toEqual({ sent: 0, noAddress: 1, failed: 0 });
    expect(d.sendEmail).not.toHaveBeenCalled();
    expect(d.finish).toHaveBeenCalledOnce();
  });

  it('leaves the claim open when the address lookup fails, and carries on with the next follower', async () => {
    let calls = 0;
    const d = deps({
      claim: async () => [alert(), alert({ authUserId: 'user-2' })],
      addressFor: async () => {
        calls += 1;
        if (calls === 1) throw new Error('db down');
        return 'lee@example.test';
      },
    });
    expect(await runClubFollowAlerts(d)).toEqual({ sent: 1, noAddress: 0, failed: 1 });
    expect(d.finish).toHaveBeenCalledTimes(1);
    expect(d.finish).toHaveBeenCalledWith('show-1', 'user-2');
  });
});

describe('follower privacy', () => {
  it('logs the attempt against no show, so the show activity report never lists the follower', async () => {
    const source = await import('node:fs').then(fs =>
      fs.readFileSync(new URL('./run.ts', import.meta.url), 'utf8')
    );
    expect(source).toMatch(/showId: null,\s+relatedId: showId/);
  });
});

describe('follow alert email', () => {
  it('escapes names, links the one-tap stop page, and reads the close time in the show zone', () => {
    const html = buildFollowAlertHtml(alert(), 'https://myk9show.com');
    expect(html).toContain('Spring &lt;Trial&gt;');
    expect(html).not.toContain('Spring <Trial>');
    expect(html).toContain('https://myk9show.com/unfollow?t=tok-1');
    expect(html).toContain('https://myk9show.com/shows/show-1');
    expect(html).toContain('Entries close Feb 10 at 5:00 PM CST.');
  });

  it('omits the close line when the window has no close', () => {
    expect(buildFollowAlertHtml(alert({ closesAt: null }), 'https://x.test')).not.toContain(
      'Entries close'
    );
  });

  it('falls back to UTC for an unknown zone', () => {
    expect(formatClose('2027-02-10T23:01:00Z', 'Not/AZone')).toBe('Feb 10 at 11:00 PM UTC');
  });
});
