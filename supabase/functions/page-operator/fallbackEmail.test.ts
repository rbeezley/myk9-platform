// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { handlePageOperator, type PageMode } from './pageOperator.ts';
import {
  MAX_PAGE_ATTEMPTS,
  NOW,
  SERVER_AUTH,
  fakeDeps,
  sub,
  urgentAlert,
  world,
  type FakeWorld,
} from './pageOperatorTestDeps.ts';

async function call(w: FakeWorld, mode: PageMode) {
  const { deps, record } = fakeDeps(w);
  const result = await handlePageOperator(
    { authorization: SERVER_AUTH, body: { alert_id: 'alert-1', mode } },
    deps
  );
  return { result, record };
}

describe('page-operator email mode (MYK9-3816)', () => {
  it('emails an alert with no device once: kind, show name and the health link only', async () => {
    const w = world({
      subscriptions: [],
      shows: { 'show-1': 'Fall <Trial>' },
      alert: urgentAlert({ page_kind: 'score_stuck', page_show_id: 'show-1' }),
    });
    await call(w, 'page');

    const first = await call(w, 'email');

    expect(first.record.emails).toEqual([
      {
        subject: '[myK9Show alert] A score is not saving at Fall <Trial>',
        html: [
          '<p>A score is not saving at Fall &lt;Trial&gt;</p>',
          '<p>No phone received this alert, so it was emailed instead.</p>',
          '<p><a href="https://myk9show.com/admin/health">Open System Health</a></p>',
        ].join('\n'),
        idempotencyKey: 'operator-alert-alert-1',
      },
    ]);
    expect(w.alert?.emailed_at).toBe(NOW.toISOString());
    w.clock += 60 * 60_000;
    expect((await call(w, 'email')).result).toEqual({ mode: 'email', skipped: 'not_due' });
  });

  it('emails when every send failed, only after the last attempt', async () => {
    const w = world({ failures: { 'https://fcm.googleapis.com/fcm/send/admin-a/phone': 503 } });
    await call(w, 'page');
    expect((await call(w, 'email')).record.emails).toEqual([]);

    for (let i = 1; i < MAX_PAGE_ATTEMPTS; i += 1) await call(w, 'page');

    expect((await call(w, 'email')).record.emails).toHaveLength(1);
  });

  it('sends no email when the writer already emailed it', async () => {
    const w = world({
      alert: urgentAlert({ page_state: 'no_device', emailed_at: NOW.toISOString() }),
    });

    expect((await call(w, 'email')).record.emails).toEqual([]);
  });

  it('sends no email when a device took the page', async () => {
    const w = world();
    await call(w, 'page');

    expect((await call(w, 'email')).record.emails).toEqual([]);
  });

  it('leaves the alert unmarked when the send fails, and retries 10 minutes later', async () => {
    const w = world({ alert: urgentAlert({ page_state: 'no_device' }), emailSend: 'refused' });

    await expect(call(w, 'email')).rejects.toThrow('Alert fallback email failed');
    expect(w.alert).toMatchObject({ emailed_at: null, lease_token: null });

    w.emailSend = 'ok';
    w.clock += 10 * 60_000;
    expect((await call(w, 'email')).record.emails).toHaveLength(1);
  });

  it('records nothing as emailed when there is no email key', async () => {
    const w = world({ alert: urgentAlert({ page_state: 'no_device' }), emailSend: 'no_key' });

    expect((await call(w, 'email')).result).toEqual({ mode: 'email', emailed: false });
    expect(w.alert?.emailed_at).toBeNull();
  });

  it('pages an open no_device alert once a device is set up', async () => {
    const w = world({ subscriptions: [] });
    await call(w, 'page');
    expect((await call(w, 'page')).result).toEqual({ mode: 'page', skipped: 'not_due' });

    w.subscriptions = [sub('admin-a', 'phone')];

    expect((await call(w, 'page')).result).toMatchObject({ state: 'paged' });
  });
});
