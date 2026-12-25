// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { buildFollowAlertHtml, formatClose } from './email.ts';
import { runClubFollowAlerts, withPlaces, type ClaimedAlert, type RunDeps } from './run.ts';
import { formatShowDates, showPlace } from './when.ts';

const alert = (over: Partial<ClaimedAlert> = {}): ClaimedAlert => ({
  showId: 'show-1',
  showName: 'Spring <Trial>',
  clubName: 'Heartland Scent Work Club',
  authUserId: 'user-1',
  unsubscribeToken: 'tok-1',
  closesAt: '2027-02-10T23:01:00Z',
  timeZone: 'America/Chicago',
  startDate: '2027-01-30',
  endDate: '2027-01-30',
  place: 'Wichita, KS',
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

describe('when and where (MYK9-3566)', () => {
  const line = (over: Partial<ClaimedAlert>) => buildFollowAlertHtml(alert(over), 'https://x.test');

  it('prints one day with its weekday, then the town', () => {
    expect(line({})).toContain('<strong>Saturday, January 30, 2027 · Wichita, KS</strong>');
  });

  it('prints a range over several days, across two months and across two years', () => {
    expect(formatShowDates('2027-01-30', '2027-01-31')).toBe(
      'Saturday, January 30 to Sunday, January 31, 2027'
    );
    expect(formatShowDates('2027-01-30', '2027-02-01')).toBe(
      'Saturday, January 30 to Monday, February 1, 2027'
    );
    expect(formatShowDates('2027-12-31', '2028-01-01')).toBe(
      'Friday, December 31, 2027 to Saturday, January 1, 2028'
    );
  });

  it('keeps the stored calendar day whatever the time part says', () => {
    expect(formatShowDates('2027-01-30T00:00:00+00:00', null)).toBe('Saturday, January 30, 2027');
  });

  it('leaves no stray separator with no town, and no line with neither', () => {
    expect(line({ place: null })).toContain('<strong>Saturday, January 30, 2027</strong>');
    expect(line({ place: null, startDate: null, endDate: null })).not.toContain('<strong>');
  });

  it('reads the town from the typed address, which is all the show wizard saves', () => {
    expect(showPlace({ location: 'Holton, Kansas' })).toBe('Holton, KS');
    expect(showPlace({ location: 'Expo Hall\n100 Main St\nWichita, KS 67202, USA' })).toBe(
      'Wichita, KS'
    );
    // The typed address wins over separate columns, which the wizard never updates.
    expect(showPlace({ location: 'Holton, KS', city: 'Tulsa', state: 'OK' })).toBe('Holton, KS');
  });

  it('prints no place rather than a guess', () => {
    expect(showPlace({ location: '4352 north winkle lane' })).toBeNull();
    expect(showPlace({ location: 'Expo Center, Hall B' })).toBeNull();
    expect(showPlace({ location: '100 Main St, KS' })).toBeNull();
    expect(showPlace({})).toBeNull();
  });

  it('falls back to the city and state columns when no address is typed', () => {
    expect(showPlace({ location: ' ', city: 'Tulsa', state: 'Oklahoma' })).toBe('Tulsa, OK');
    expect(showPlace({ city: 'Tulsa' })).toBe('Tulsa');
  });

  const client = (result: { data: unknown; error: unknown }) =>
    ({
      from: () => ({ select: () => ({ in: async () => result }) }),
    }) as unknown as Parameters<typeof withPlaces>[0];

  it('adds the town to each claimed alert', async () => {
    const data = [{ id: 'show-1', location: 'Holton, Kansas', city: null, state: null }];
    const [got] = await withPlaces(client({ data, error: null }), [alert({ place: null })]);
    expect(got?.place).toBe('Holton, KS');
  });

  it('still sends, without the town, when the show read fails', async () => {
    const [got] = await withPlaces(client({ data: null, error: { code: 'X' } }), [
      alert({ place: null }),
    ]);
    expect(got).toMatchObject({ showId: 'show-1', place: null });
  });
});
