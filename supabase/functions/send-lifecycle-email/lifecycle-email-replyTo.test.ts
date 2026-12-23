// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { drainAutoEmailJobs } from './lifecycle-email-autoSend';
import { makeAutoSendSupabase, autoJob, publishedShow } from './lifecycle-email-autoSend.testUtils';
import { createSendLifecycleEmailHandler } from './lifecycle-email-handler';
import { baseTables, makeSupabase } from './lifecycle-email-handler.testUtils';
import {
  deliverViaResend,
  loadSecretaryEmail,
  type LifecycleEmailJobRow,
  type LifecycleEmailSupabaseClient,
} from './lifecycle-email-shared';
import { showRuleClient } from '../_shared/testing/showStaffRule';

// MYK9-2802: a reply to a lifecycle email goes to the show's secretary_email.

const okFetch = () => vi.fn(async () => ({ ok: true, json: async () => ({ id: 'resend-1' }) }));
const sentBody = (fetch: ReturnType<typeof vi.fn>) =>
  JSON.parse(String((fetch.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as Record<
    string,
    unknown
  >;

describe('the secretary send path', () => {
  async function send(secretaryEmail: string | null) {
    const { supabase } = makeSupabase(
      baseTables({
        shows: [
          {
            id: 'show-1',
            club_id: 'club-1',
            clubs: { authorized_at: '2026-01-01T00:00:00Z' },
            secretary_email: secretaryEmail,
          },
        ],
      })
    );
    const fetch = okFetch();
    const handler = createSendLifecycleEmailHandler({
      fetch: fetch as unknown as typeof globalThis.fetch,
      resendApiKey: 'resend-key',
    });
    await handler({
      body: { action: 'send', show_id: 'show-1', job_ids: ['job-1'] },
      user: { id: 'secretary-1' },
      callerClient: showRuleClient(true),
      supabase,
    });
    return sentBody(fetch);
  }

  it('sets reply_to to the show secretary email', async () => {
    expect(await send('sec@club.org')).toMatchObject({ reply_to: 'sec@club.org' });
  });

  it('sets no reply_to when the show has none', async () => {
    expect(await send(null)).not.toHaveProperty('reply_to');
  });
});

describe('the automatic drain', () => {
  async function drain(secretaryEmail: string | null) {
    const fixture = makeAutoSendSupabase(
      {
        shows: [{ ...publishedShow, secretary_email: secretaryEmail }],
        show_lifecycle_email_jobs: [autoJob()],
      },
      { liveEntryPeople: ['person-1'] }
    );
    const fetch = okFetch();
    await drainAutoEmailJobs({
      deps: { fetch: fetch as unknown as typeof globalThis.fetch, resendApiKey: 'resend-key' },
      supabase: fixture.supabase,
      now: () => fixture.clock.at,
    });
    return sentBody(fetch);
  }

  it('sets reply_to to the show secretary email', async () => {
    expect(await drain('sec@club.org')).toMatchObject({ reply_to: 'sec@club.org' });
  });

  it('sets no reply_to when the show has none', async () => {
    expect(await drain(null)).not.toHaveProperty('reply_to');
  });
});

describe('deliverViaResend and loadSecretaryEmail', () => {
  const job = { idempotency_key: 'k', recipient_email: 'a@b.com' } as LifecycleEmailJobRow;
  const text = { subject: 's', body: 'b', secretaryNote: '' };

  it('puts the secretary address in reply_to, or leaves it out', async () => {
    const withAddress = okFetch();
    await deliverViaResend(
      { fetch: withAddress as unknown as typeof fetch, resendApiKey: 'k' },
      job,
      text,
      'sec@club.org'
    );
    expect(sentBody(withAddress)).toMatchObject({ reply_to: 'sec@club.org' });

    const without = okFetch();
    await deliverViaResend(
      { fetch: without as unknown as typeof fetch, resendApiKey: 'k' },
      job,
      text,
      null
    );
    expect(sentBody(without)).not.toHaveProperty('reply_to');
  });

  it('reads the show secretary email on the server, and sends without a reply-to when the read fails', async () => {
    const client = (result: unknown) =>
      ({
        from: () => ({ select: () => ({ eq: () => ({ single: async () => result }) }) }),
      }) as unknown as LifecycleEmailSupabaseClient;

    await expect(
      loadSecretaryEmail(client({ data: { secretary_email: 'sec@club.org' }, error: null }), 's')
    ).resolves.toBe('sec@club.org');
    await expect(
      loadSecretaryEmail(client({ data: { secretary_email: null }, error: null }), 's')
    ).resolves.toBeNull();
    await expect(
      loadSecretaryEmail(client({ data: null, error: { message: 'boom' } }), 's')
    ).resolves.toBeNull();
  });
});
