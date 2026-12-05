// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { drainAutoEmailJobs } from './lifecycle-email-autoSend';
import { autoJob, makeAutoSendSupabase, publishedShow } from './lifecycle-email-autoSend.testUtils';
import { createSendLifecycleEmailHandler } from './lifecycle-email-handler';
import { baseTables, makeSupabase, readyJob } from './lifecycle-email-handler.testUtils';
import { renderResultsAvailableEmail } from './lifecycle-email-resultsAvailable';
import { buildLifecycleEmailDraft } from '../../../apps/myk9show/src/features/lifecycle-emails/render';
import { showRuleClient } from '../_shared/testing/showStaffRule';

const WITH_ENTRY = { liveEntryPeople: ['person-1'] };
const RESULTS_KEY = 'show-lifecycle-email:show-1:results_available:person:person-1';

function resultsJob(overrides: Record<string, unknown> = {}) {
  return autoJob({ step_type: 'results_available', idempotency_key: RESULTS_KEY, ...overrides });
}

function resultsTables(
  show: Record<string, unknown> = publishedShow,
  extra: Record<string, Array<Record<string, unknown>>> = {}
) {
  return { shows: [show], show_lifecycle_email_jobs: [resultsJob()], ...extra };
}

function drain(fixture: ReturnType<typeof makeAutoSendSupabase>) {
  const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ id: 'resend-1' }) }));
  const promise = drainAutoEmailJobs({
    deps: { fetch: fetch as unknown as typeof globalThis.fetch, resendApiKey: 'resend-key' },
    supabase: fixture.supabase,
    now: () => fixture.clock.at,
  });
  return { fetch, promise };
}

function sent(fetch: ReturnType<typeof vi.fn>) {
  const [, init] = fetch.mock.calls[0] as unknown as [string, RequestInit];
  return {
    key: (init.headers as Record<string, string>)['Idempotency-Key'],
    ...(JSON.parse(String(init.body)) as { to: string; subject: string; html: string }),
  };
}

describe('results available email wording', () => {
  const email = renderResultsAvailableEmail({
    showId: 'show-1',
    showName: 'Spring Scent Trial',
    recipientName: 'Jamie Handler',
  });

  it('says the results are ready and links to the show on My Shows', () => {
    expect(email.subject).toBe('Results from Spring Scent Trial are ready');
    expect(email.body).toContain('Hi Jamie,');
    expect(email.body).toContain('Results from Spring Scent Trial are ready.');
    expect(email.body).toContain(
      'View your results: https://myk9show.com/exhibitor/entries?show=show-1'
    );
  });

  it('is the same text the app previews: one formatter for both', () => {
    const preview = buildLifecycleEmailDraft({
      stepType: 'results_available',
      show: { name: 'Spring Scent Trial' },
      recipient: { name: 'Jamie Handler' },
      resultsUrl: 'https://myk9show.com/exhibitor/entries?show=show-1',
    });
    expect(preview).toEqual(email);
  });

  it("lists no one's results and carries no date, venue or dash", () => {
    expect(email.body).not.toMatch(/date or venue|qualif|placement|score|—/i);
    expect(email.body.replace(/https:\/\/\S+/g, '')).not.toMatch(/\d/);
  });
});

describe('results available drain', () => {
  it('sends once with the results subject and link, never the show-changed text', async () => {
    const fixture = makeAutoSendSupabase(resultsTables(), WITH_ENTRY);
    const first = drain(fixture);
    await expect(first.promise).resolves.toMatchObject({ claimed: 1, sent: 1, skipped: 0 });

    expect(first.fetch).toHaveBeenCalledTimes(1);
    const email = sent(first.fetch);
    expect(email.key).toBe(RESULTS_KEY);
    expect(email.to).toBe('jamie@example.com');
    expect(email.subject).toBe('Results from Spring Scent Trial are ready');
    expect(email.html).toContain('https://myk9show.com/exhibitor/entries?show=show-1');
    expect(email.html).not.toContain('date or venue');
    expect(email.html).not.toContain('Update to');
    expect(fixture.tables.show_lifecycle_email_jobs[0]).toMatchObject({
      status: 'sent',
      rendered_subject: 'Results from Spring Scent Trial are ready',
    });
    // Delivery history lists it.
    expect(fixture.tables.email_log).toEqual([
      expect.objectContaining({ status: 'sent', show_id: 'show-1', related_id: 'job-1' }),
    ]);

    // The next drain finds nothing to send.
    fixture.clock.at = new Date(fixture.clock.at.getTime() + 5 * 60_000);
    const second = drain(fixture);
    await expect(second.promise).resolves.toMatchObject({ claimed: 0, sent: 0 });
    expect(second.fetch).not.toHaveBeenCalled();
  });

  it('still sends when the show was marked completed during the quiet minutes', async () => {
    const fixture = makeAutoSendSupabase(
      resultsTables({ ...publishedShow, status: 'completed' }),
      WITH_ENTRY
    );
    const { fetch, promise } = drain(fixture);
    await expect(promise).resolves.toMatchObject({ claimed: 1, sent: 1 });
    expect(sent(fetch).subject).toBe('Results from Spring Scent Trial are ready');
  });

  it.each([
    ['cancelled', { ...publishedShow, status: 'cancelled' }],
    ['deleted', { ...publishedShow, status: 'completed', deleted_at: '2026-11-17T11:58:00Z' }],
    ['back in draft', { ...publishedShow, status: 'draft' }],
  ])('skips the job, sending nothing, when the show is %s', async (_label, show) => {
    const fixture = makeAutoSendSupabase(resultsTables(show), WITH_ENTRY);
    const { fetch, promise } = drain(fixture);
    await expect(promise).resolves.toMatchObject({ claimed: 1, skipped: 1, sent: 0 });
    expect(fetch).not.toHaveBeenCalled();
    expect(fixture.tables.show_lifecycle_email_jobs[0].status).toBe('skipped');
  });

  it('skips the job when the secretary switched the step off', async () => {
    const fixture = makeAutoSendSupabase(
      resultsTables(publishedShow, {
        show_lifecycle_email_steps: [
          { show_id: 'show-1', step_type: 'results_available', is_enabled: false },
        ],
      }),
      WITH_ENTRY
    );
    const { fetch, promise } = drain(fixture);
    await expect(promise).resolves.toMatchObject({ claimed: 1, skipped: 1, sent: 0 });
    expect(fetch).not.toHaveBeenCalled();
  });

  it('skips a person with no live entry left', async () => {
    const fixture = makeAutoSendSupabase(resultsTables(), { liveEntryPeople: [] });
    const { fetch, promise } = drain(fixture);
    await expect(promise).resolves.toMatchObject({ claimed: 1, skipped: 1, sent: 0 });
    expect(fetch).not.toHaveBeenCalled();
    expect(fixture.tables.show_lifecycle_email_jobs[0].status).toBe('skipped');
  });
});

describe('results available jobs converted from the manual Review', () => {
  it('leaves the job for the next drain, sending nothing, when delivery history cannot be read', async () => {
    const fixture = makeAutoSendSupabase(resultsTables(), WITH_ENTRY);
    const from = fixture.supabase.from.getMockImplementation()!;
    fixture.supabase.from.mockImplementation((table: string) => {
      const query = from(table);
      if (table !== 'email_log') return query;
      return {
        ...query,
        select: () => ({
          eq: () => ({
            in: () => ({
              order: async () => ({ data: null, error: { message: 'read failed' } }),
            }),
          }),
        }),
      } as unknown as ReturnType<typeof from>;
    });
    const { fetch, promise } = drain(fixture);
    await expect(promise).resolves.toMatchObject({ claimed: 1, errors: 1, sent: 0 });
    expect(fetch).not.toHaveBeenCalled();
    expect(fixture.tables.show_lifecycle_email_jobs[0].status).toBe('ready');
  });

  it('sends exactly once to a recipient whose manual send failed before the cutover', async () => {
    // The cutover set the failed row back to ready, automatic, due after the old attempt.
    const fixture = makeAutoSendSupabase(
      resultsTables(publishedShow, {
        show_lifecycle_email_attempts: [
          {
            job_id: 'job-1',
            status: 'failed',
            attempted_at: '2026-11-17T09:00:00.000Z',
            resend_message_id: null,
            email_log_id: 'log-failed',
          },
        ],
        email_log: [{ id: 'log-failed', related_id: 'job-1', status: 'failed' }],
      }),
      WITH_ENTRY
    );
    const first = drain(fixture);
    await expect(first.promise).resolves.toMatchObject({ claimed: 1, sent: 1 });
    expect(first.fetch).toHaveBeenCalledTimes(1);

    fixture.clock.at = new Date(fixture.clock.at.getTime() + 60 * 60_000);
    const second = drain(fixture);
    await expect(second.promise).resolves.toMatchObject({ claimed: 0 });
    expect(second.fetch).not.toHaveBeenCalled();
    expect(
      fixture.tables.email_log.filter(row => row.related_id === 'job-1' && row.status === 'sent')
    ).toHaveLength(1);
  });

  it('marks a job sent without sending again when the manual send already went out', async () => {
    const fixture = makeAutoSendSupabase(
      resultsTables(publishedShow, {
        email_log: [
          { id: 'log-sent', related_id: 'job-1', status: 'sent', resend_message_id: 'resend-0' },
        ],
      }),
      WITH_ENTRY
    );
    const { fetch, promise } = drain(fixture);
    await expect(promise).resolves.toMatchObject({ claimed: 1, reconciled: 1, sent: 0 });
    expect(fetch).not.toHaveBeenCalled();
    expect(fixture.tables.show_lifecycle_email_jobs[0]).toMatchObject({
      status: 'sent',
      email_log_id: 'log-sent',
    });
  });
});

describe('a manual send of an automatic results job (a panel on an older bundle)', () => {
  it('is refused with a plain message and changes nothing', async () => {
    const fetch = vi.fn(async () => ({ ok: true, json: async () => ({ id: 'resend-1' }) }));
    const job = {
      ...readyJob,
      id: 'job-results',
      step_type: 'results_available',
      auto_send: true,
      idempotency_key: RESULTS_KEY,
    };
    const { supabase, calls } = makeSupabase(
      baseTables({ show_lifecycle_email_jobs: [readyJob, job] })
    );
    const handler = createSendLifecycleEmailHandler({
      fetch: fetch as unknown as typeof globalThis.fetch,
      resendApiKey: 'resend-key',
    });

    await expect(
      handler({
        body: { action: 'send', show_id: 'show-1', job_ids: ['job-1', 'job-results'] },
        user: { id: 'secretary-1' },
        callerClient: showRuleClient(true),
        supabase: supabase as Parameters<typeof handler>[0]['supabase'],
      })
    ).rejects.toMatchObject({ status: 409, message: 'This email now sends by itself' });
    expect(fetch).not.toHaveBeenCalled();
    expect(calls.filter(call => call.action === 'update' || call.action === 'insert')).toEqual([]);
  });
});
