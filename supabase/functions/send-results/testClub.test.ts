import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';

import { HttpError } from '../_shared/http/responses';
import { refuseTestClubSend, TEST_CLUB_NOT_SENT, type TestClubLogClient } from './testClub';

function makeClient(error: unknown = null) {
  const insert = vi.fn(async () => ({ error }));
  const client: TestClubLogClient = { from: vi.fn(() => ({ insert })) };
  return { client, insert };
}

describe('send-results handler order', () => {
  // The handler runs under Deno and has no harness here, so this pins the one
  // line that keeps a test club away from Resend: it must stay after
  // authorization and before the address lookup and the send.
  it('refuses a test club after authorization and before any address lookup or Resend call', () => {
    const source = readFileSync(join(__dirname, 'index.ts'), 'utf8');
    const authz = source.indexOf('await assertSendResultsAuthorization(');
    const refusal = source.indexOf('await refuseTestClubSend(');
    const lookup = source.indexOf('SUBMISSION_EMAILS[');
    const send = source.indexOf('sendResendEmailWithRetry(');

    expect(authz).toBeGreaterThan(-1);
    expect(refusal).toBeGreaterThan(authz);
    expect(lookup).toBeGreaterThan(refusal);
    expect(send).toBeGreaterThan(lookup);
  });
});

describe('refuseTestClubSend', () => {
  it('refuses a test club with a 409, logs one failed row naming the reason, and sends nothing', async () => {
    const resend = vi.fn();
    const { client, insert } = makeClient();

    const attempt = async () => {
      await refuseTestClubSend(client, { id: 'show-1', clubs: { is_demo: true } });
      resend();
    };

    await expect(attempt()).rejects.toMatchObject({
      status: 409,
      code: TEST_CLUB_NOT_SENT,
    });
    await expect(attempt()).rejects.toBeInstanceOf(HttpError);
    expect(resend).not.toHaveBeenCalled();
    expect(client.from).toHaveBeenCalledWith('email_log');
    expect(insert).toHaveBeenCalledWith(
      expect.objectContaining({
        recipient_email: null,
        email_type: 'registry_results_submission',
        status: 'failed',
        error_message: 'test_club_not_sent',
        show_id: 'show-1',
      })
    );
    expect(insert).toHaveBeenCalledTimes(2);
  });

  it('logs nothing and does not throw for an ordinary club', async () => {
    const { client, insert } = makeClient();
    await expect(
      refuseTestClubSend(client, { id: 'show-1', clubs: { is_demo: false } })
    ).resolves.toBeUndefined();
    await expect(
      refuseTestClubSend(client, { id: 'show-1', clubs: null })
    ).resolves.toBeUndefined();
    expect(insert).not.toHaveBeenCalled();
  });

  it('fails the request when the refusal row cannot be written', async () => {
    const { client } = makeClient({ code: '42501' });
    await expect(
      refuseTestClubSend(client, { id: 'show-1', clubs: { is_demo: true } })
    ).rejects.toMatchObject({ status: 500 });
  });
});
