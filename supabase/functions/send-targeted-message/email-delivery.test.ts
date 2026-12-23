// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { createShowMessageEmailSender, writeEmailLog } from './emailDelivery';
import { createSendTargetedMessageHandler } from './targeted-message-handler';
import { resolveEmailAudience, type EntryRecipientSource } from './targeting';
import { showRuleClient } from '../_shared/testing/showStaffRule';

type SettledResult = { data: unknown; error: unknown };

function chain(result: { data?: unknown; error?: unknown }) {
  const settled: SettledResult = { data: result.data ?? null, error: result.error ?? null };
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    is: vi.fn(() => query),
    or: vi.fn(() => query),
    in: vi.fn(() => query),
    // The entries reader pages by id; any continuation page is past the fixture.
    gt: vi.fn(() => chain({ data: [] })),
    order: vi.fn(() => query),
    limit: vi.fn(() => query),
    upsert: vi.fn(() => query),
    insert: vi.fn((_rows: unknown) => query),
    single: vi.fn(async () => settled),
    then: <TResult1 = SettledResult, TResult2 = never>(
      resolve?: ((value: SettledResult) => TResult1 | PromiseLike<TResult1>) | null,
      reject?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null
    ): Promise<TResult1 | TResult2> => Promise.resolve(settled).then(resolve, reject),
  };
  return query;
}

const person = (id: string, first: string, email: string | null, authUserId: string | null) => ({
  id,
  auth_user_id: authUserId,
  first_name: first,
  last_name: 'Smith',
  email,
});

const ENTRIES = [
  {
    id: 'e-101',
    armband: '101',
    dog: { owner: person('p1', 'Ann', 'ann@example.com', 'u1'), co_owner: null },
    handler: person('p2', 'Bob', null, 'u2'),
  },
  {
    // Ann again on a second dog: must not get a second email.
    id: 'e-102',
    armband: '102',
    dog: { owner: person('p1', 'Ann', 'ann@example.com', 'u1'), co_owner: null },
    handler: person('sender-person', 'Sam', 'sam@example.com', 'sender-1'),
  },
];

function makeSupabase(
  entries: unknown[] = ENTRIES,
  secretaryEmail: string | null = 'sec@club.org',
  officials: unknown[] = []
) {
  const insertedEmailLog: unknown[][] = [];
  const supabase = {
    from: vi.fn((table: string) => {
      if (table === 'shows')
        return chain({
          data: {
            id: 'show-1',
            club_id: 'c',
            clubs: { authorized_at: '2026-01-01T00:00:00Z' },
            name: 'Fall Trial',
            secretary_email: secretaryEmail,
          },
        });
      if (table === 'show_officials') return chain({ data: officials });
      if (table === 'entries') return chain({ data: entries });
      if (table === 'show_message_threads') {
        return chain({
          data: [
            { id: 't1', participant_id: 'u1' },
            { id: 't2', participant_id: 'u2' },
          ],
        });
      }
      if (table === 'show_messages') return chain({ data: [{ id: 'msg-1' }] });
      if (table === 'email_log') {
        const query = chain({});
        query.insert.mockImplementation(rows => {
          insertedEmailLog.push(rows as unknown[]);
          return query;
        });
        return query;
      }
      throw new Error(`Unexpected table: ${table}`);
    }),
  };
  return { supabase, insertedEmailLog };
}

const noPush = vi.fn(async () => ({ attempted: 0, sent: 0, suppressed: 0, failed: 0, dead: 0 }));

function emailSenderStub() {
  return vi.fn(async (args: { recipients: Array<{ email: string }> }) => ({
    sent: args.recipients.length,
    failed: 0,
    logRows: args.recipients.map(r => ({
      recipient_email: r.email,
      email_type: 'show_message',
      related_id: 'msg-1',
      resend_message_id: 'r-1',
      status: 'sent' as const,
      error_message: null,
      show_id: 'show-1',
    })),
  }));
}

describe('resolveEmailAudience', () => {
  const source = (ENTRIES as unknown as Array<Record<string, unknown>>).map(entry => ({
    armband: null,
    authUserIds: [],
    contacts: [
      (entry.dog as { owner: Record<string, unknown> }).owner,
      entry.handler as Record<string, unknown>,
    ].map(p => ({
      personId: p.id as string,
      authUserId: p.auth_user_id as string,
      name: `${p.first_name} ${p.last_name}`,
      email: p.email as string | null,
    })),
  })) satisfies EntryRecipientSource[];

  it('names people whose address is malformed instead of sending to it', () => {
    const audience = resolveEmailAudience(
      [
        {
          armband: null,
          authUserIds: [],
          contacts: [
            { personId: 'p1', authUserId: null, name: 'Typo', email: 'n/a' },
            { personId: 'p2', authUserId: null, name: 'Space', email: 'a b@example.com' },
            { personId: 'p3', authUserId: null, name: 'NoDot', email: 'a@localhost' },
            { personId: 'p4', authUserId: null, name: 'Good', email: 'good@example.com' },
          ],
        },
      ],
      'sender-1'
    );
    expect(audience.recipients).toEqual([{ email: 'good@example.com', name: 'Good' }]);
    expect(audience.missing).toEqual(['Typo', 'Space', 'NoDot']);
  });

  it('dedupes people, names people with no address, and skips the sender', () => {
    expect(resolveEmailAudience(source, 'sender-1')).toEqual({
      recipients: [{ email: 'ann@example.com', name: 'Ann Smith' }],
      missing: ['Bob Smith'],
    });
  });
});

describe('send-targeted-message email delivery', () => {
  it('emails the server-resolved audience and logs it with the message id', async () => {
    const { supabase, insertedEmailLog } = makeSupabase();
    const sendShowMessageEmails = emailSenderStub();
    const handler = createSendTargetedMessageHandler({
      sendPasscodePushes: noPush,
      sendShowMessageEmails,
    });

    const result = await handler({
      body: { show_id: 'show-1', target_type: 'all_show', body: 'Venue changed', send_email: true },
      user: { id: 'sender-1' },
      callerClient: showRuleClient(true),
      supabase,
    });

    expect(sendShowMessageEmails).toHaveBeenCalledWith({
      showId: 'show-1',
      showName: 'Fall Trial',
      secretaryEmail: 'sec@club.org',
      body: 'Venue changed',
      messageId: 'msg-1',
      recipients: [{ email: 'ann@example.com', name: 'Ann Smith' }],
    });
    expect(insertedEmailLog[0]).toEqual([
      expect.objectContaining({ email_type: 'show_message', show_id: 'show-1' }),
    ]);
    expect(result).toMatchObject({
      email_recipients: 1,
      email_sent: 1,
      email_failed: 0,
      email_missing: ['Bob Smith'],
    });
  });

  it('counts unlinked exhibitors reached only by email, so the audience is not reported empty', async () => {
    const { supabase } = makeSupabase([
      {
        id: 'e-201',
        armband: '201',
        dog: { owner: person('p9', 'Una', 'una@example.com', null), co_owner: null },
        handler: person('p9', 'Una', 'una@example.com', null),
      },
    ]);
    const handler = createSendTargetedMessageHandler({
      sendPasscodePushes: noPush,
      sendShowMessageEmails: emailSenderStub(),
    });

    const result = await handler({
      body: { show_id: 'show-1', target_type: 'all_show', body: 'Hi', send_email: true },
      user: { id: 'sender-1' },
      callerClient: showRuleClient(true),
      supabase,
    });

    expect(result).toMatchObject({
      inbox_sent: 0,
      people_reached: 1,
      email_recipients: 1,
      email_sent: 1,
    });
  });

  it('does not count failed email attempts as people reached', async () => {
    const { supabase } = makeSupabase([
      {
        id: 'e-201',
        armband: '201',
        dog: { owner: person('p9', 'Una', 'una@example.com', null), co_owner: null },
        handler: person('p9', 'Una', 'una@example.com', null),
      },
    ]);
    const failingSender = vi.fn(async () => ({
      sent: 0,
      failed: 1,
      logRows: [
        {
          recipient_email: 'una@example.com',
          email_type: 'show_message',
          related_id: null,
          resend_message_id: null,
          status: 'failed' as const,
          error_message: 'provider_http_422',
          show_id: 'show-1',
        },
      ],
    }));
    const handler = createSendTargetedMessageHandler({
      sendPasscodePushes: noPush,
      sendShowMessageEmails: failingSender,
    });

    const result = await handler({
      body: { show_id: 'show-1', target_type: 'all_show', body: 'Hi', send_email: true },
      user: { id: 'sender-1' },
      callerClient: showRuleClient(true),
      supabase,
    });

    expect(result).toMatchObject({
      inbox_sent: 0,
      people_reached: 0,
      email_sent: 0,
      email_failed: 1,
    });
  });

  it('does not email when the option is off', async () => {
    const { supabase } = makeSupabase();
    const sendShowMessageEmails = emailSenderStub();
    const handler = createSendTargetedMessageHandler({
      sendPasscodePushes: noPush,
      sendShowMessageEmails,
    });

    const result = await handler({
      body: { show_id: 'show-1', target_type: 'all_show', body: 'Hi' },
      user: { id: 'sender-1' },
      callerClient: showRuleClient(true),
      supabase,
    });

    expect(sendShowMessageEmails).not.toHaveBeenCalled();
    expect(result).not.toHaveProperty('email_recipients');
  });

  it('rejects a missing body unless it is a dry run', async () => {
    const { supabase } = makeSupabase();
    const sendShowMessageEmails = emailSenderStub();
    const handler = createSendTargetedMessageHandler({
      sendPasscodePushes: noPush,
      sendShowMessageEmails,
    });

    await expect(
      handler({
        body: { show_id: 'show-1', target_type: 'all_show', send_email: true },
        user: { id: 'sender-1' },
        callerClient: showRuleClient(true),
        supabase,
      })
    ).rejects.toMatchObject({ status: 400 });
    expect(sendShowMessageEmails).not.toHaveBeenCalled();
    expect(supabase.from).not.toHaveBeenCalledWith('show_messages');
  });

  it('dry run without a body counts the audience and writes nothing', async () => {
    const { supabase } = makeSupabase();
    const sendShowMessageEmails = emailSenderStub();
    const handler = createSendTargetedMessageHandler({
      sendPasscodePushes: noPush,
      sendShowMessageEmails,
    });

    const result = await handler({
      body: { show_id: 'show-1', target_type: 'all_show', send_email: true, dry_run: true },
      user: { id: 'sender-1' },
      callerClient: showRuleClient(true),
      supabase,
    });

    expect(result).toMatchObject({ dry_run: true, email_recipients: 1 });
    expect(sendShowMessageEmails).not.toHaveBeenCalled();
    expect(supabase.from).not.toHaveBeenCalledWith('show_messages');
    expect(supabase.from).not.toHaveBeenCalledWith('email_log');
  });

  it('dry run counts the audience and writes nothing', async () => {
    const { supabase } = makeSupabase();
    const sendShowMessageEmails = emailSenderStub();
    const handler = createSendTargetedMessageHandler({
      sendPasscodePushes: noPush,
      sendShowMessageEmails,
    });

    const result = await handler({
      body: {
        show_id: 'show-1',
        target_type: 'all_show',
        body: 'x',
        send_email: true,
        dry_run: true,
      },
      user: { id: 'sender-1' },
      callerClient: showRuleClient(true),
      supabase,
    });

    expect(result).toMatchObject({
      dry_run: true,
      email_recipients: 1,
      email_missing: ['Bob Smith'],
    });
    expect(sendShowMessageEmails).not.toHaveBeenCalled();
    expect(supabase.from).not.toHaveBeenCalledWith('show_messages');
  });

  it('email_only skips inbox threads and push', async () => {
    const { supabase } = makeSupabase();
    const handler = createSendTargetedMessageHandler({
      sendPasscodePushes: noPush,
      sendShowMessageEmails: emailSenderStub(),
    });

    await handler({
      body: {
        show_id: 'show-1',
        target_type: 'all_show',
        body: 'x',
        email_only: true,
      },
      user: { id: 'sender-1' },
      callerClient: showRuleClient(true),
      supabase,
    });

    expect(supabase.from).not.toHaveBeenCalledWith('show_message_threads');
    expect(noPush).not.toHaveBeenCalledWith(
      expect.objectContaining({ targets: expect.anything() })
    );
  });
});

describe('createShowMessageEmailSender', () => {
  const args = {
    showId: 'show-1',
    showName: 'Fall <Trial>',
    secretaryEmail: null as string | null,
    body: 'Venue changed',
    messageId: 'msg-1',
    recipients: [
      { email: 'a@example.com', name: 'A' },
      { email: 'b@example.com', name: 'B' },
    ],
  };

  const batchOk = (n: number, prefix: string) =>
    new Response(
      JSON.stringify({ data: Array.from({ length: n }, (_, i) => ({ id: `${prefix}-${i}` })) }),
      { status: 200 }
    );

  it('hands the sender the show secretary email read server-side (MYK9-2802)', async () => {
    const { supabase } = makeSupabase(ENTRIES, 'sec@club.org');
    const sendShowMessageEmails = emailSenderStub();
    const handler = createSendTargetedMessageHandler({
      sendPasscodePushes: noPush,
      sendShowMessageEmails,
    });

    await handler({
      body: {
        show_id: 'show-1',
        target_type: 'all_show',
        body: 'Venue changed',
        send_email: true,
      },
      user: { id: 'sender-1' },
      callerClient: showRuleClient(true),
      supabase,
    });

    expect(sendShowMessageEmails).toHaveBeenCalledWith(
      expect.objectContaining({ secretaryEmail: 'sec@club.org' })
    );
  });

  it('falls back to the named secretary when the show column is empty (MYK9-2802)', async () => {
    const named = [
      { show_id: 'show-1', created_at: '2026-01-02', people: { email: 'late@club.org' } },
      { show_id: 'show-1', created_at: '2026-01-01', people: { email: 'first@club.org' } },
    ];
    const { supabase } = makeSupabase(ENTRIES, null, named);
    const sendShowMessageEmails = emailSenderStub();
    const handler = createSendTargetedMessageHandler({
      sendPasscodePushes: noPush,
      sendShowMessageEmails,
    });

    await handler({
      body: { show_id: 'show-1', target_type: 'all_show', body: 'Hi', send_email: true },
      user: { id: 'sender-1' },
      callerClient: showRuleClient(true),
      supabase,
    });

    expect(sendShowMessageEmails).toHaveBeenCalledWith(
      expect.objectContaining({ secretaryEmail: 'first@club.org' })
    );
  });

  it('sets reply_to to the show secretary on every email, and nothing without one (MYK9-2802)', async () => {
    const withSecretary = vi.fn().mockResolvedValueOnce(batchOk(2, 'resend'));
    await createShowMessageEmailSender({ apiKey: 'key', fetchImpl: withSecretary })({
      ...args,
      secretaryEmail: 'sec@club.org',
    });
    const sent = JSON.parse(withSecretary.mock.calls[0][1].body);
    expect(sent.map((email: { reply_to?: string }) => email.reply_to)).toEqual([
      'sec@club.org',
      'sec@club.org',
    ]);

    const without = vi.fn().mockResolvedValueOnce(batchOk(2, 'resend'));
    await createShowMessageEmailSender({ apiKey: 'key', fetchImpl: without })({
      ...args,
      secretaryEmail: null,
    });
    for (const email of JSON.parse(without.mock.calls[0][1].body)) {
      expect(email).not.toHaveProperty('reply_to');
    }
  });

  it('posts one escaped batch and maps returned ids to recipients', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(batchOk(2, 'resend'));
    const sender = createShowMessageEmailSender({ apiKey: 'key', fetchImpl });

    const result = await sender(args);

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0][0]).toBe('https://api.resend.com/emails/batch');
    const payload = JSON.parse(fetchImpl.mock.calls[0][1].body);
    expect(payload).toHaveLength(2);
    expect(payload[0].to).toBe('a@example.com');
    expect(payload[0].html).toContain('Fall &lt;Trial&gt;');
    expect(result.sent).toBe(2);
    expect(result.failed).toBe(0);
    expect(result.logRows).toEqual([
      expect.objectContaining({
        recipient_email: 'a@example.com',
        status: 'sent',
        resend_message_id: 'resend-0',
        show_id: 'show-1',
        related_id: 'msg-1',
      }),
      expect.objectContaining({
        recipient_email: 'b@example.com',
        status: 'sent',
        resend_message_id: 'resend-1',
      }),
    ]);
  });

  it('splits 250 recipients into sequential batches of at most 100', async () => {
    const recipients = Array.from({ length: 250 }, (_, i) => ({
      email: `p${i}@example.com`,
      name: `P${i}`,
    }));
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchImpl = vi.fn(async (_url: string, init: { body: string }) => {
      inFlight++;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await Promise.resolve();
      inFlight--;
      const size = JSON.parse(init.body).length;
      return batchOk(size, `id${fetchImpl.mock.calls.length}`);
    });
    const sender = createShowMessageEmailSender({
      apiKey: 'key',
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const result = await sender({ ...args, recipients });

    expect(fetchImpl.mock.calls.map(c => JSON.parse(c[1].body).length)).toEqual([100, 100, 50]);
    expect(maxInFlight).toBe(1);
    expect(result.sent).toBe(250);
    expect(result.logRows).toHaveLength(250);
    expect(result.logRows[0]).toEqual(
      expect.objectContaining({ recipient_email: 'p0@example.com', resend_message_id: 'id1-0' })
    );
    expect(result.logRows[100]).toEqual(
      expect.objectContaining({ recipient_email: 'p100@example.com', resend_message_id: 'id2-0' })
    );
    expect(result.logRows[249]).toEqual(
      expect.objectContaining({ recipient_email: 'p249@example.com', resend_message_id: 'id3-49' })
    );
  });

  it('retries a rejected batch one recipient at a time so one bad address cannot sink the rest', async () => {
    const recipients = [
      { email: 'a@example.com', name: 'A' },
      { email: 'bad@example.com', name: 'Bad' },
      { email: 'c@example.com', name: 'C' },
    ];
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('bad', { status: 422 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'one-a' }), { status: 200 }))
      .mockResolvedValueOnce(new Response('bad', { status: 422 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ id: 'one-c' }), { status: 200 }));
    const result = await createShowMessageEmailSender({ apiKey: 'key', fetchImpl })({
      ...args,
      recipients,
    });

    expect(fetchImpl.mock.calls.map(c => c[0])).toEqual([
      'https://api.resend.com/emails/batch',
      'https://api.resend.com/emails',
      'https://api.resend.com/emails',
      'https://api.resend.com/emails',
    ]);
    expect(JSON.parse(fetchImpl.mock.calls[2][1].body).to).toBe('bad@example.com');
    expect(result.sent).toBe(2);
    expect(result.failed).toBe(1);
    expect(result.logRows).toEqual([
      expect.objectContaining({
        recipient_email: 'a@example.com',
        status: 'sent',
        resend_message_id: 'one-a',
      }),
      expect.objectContaining({
        recipient_email: 'bad@example.com',
        status: 'failed',
        error_message: 'provider_http_422',
      }),
      expect.objectContaining({
        recipient_email: 'c@example.com',
        status: 'sent',
        resend_message_id: 'one-c',
      }),
    ]);
  });

  it('logs each recipient of a failing batch as failed with the provider status on a 5xx', async () => {
    const recipients = Array.from({ length: 150 }, (_, i) => ({
      email: `p${i}@example.com`,
      name: `P${i}`,
    }));
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response('x', { status: 500 }))
      .mockResolvedValueOnce(new Response('x', { status: 500 }))
      .mockResolvedValueOnce(new Response('x', { status: 500 }))
      .mockResolvedValueOnce(batchOk(50, 'ok'));
    const result = await createShowMessageEmailSender({ apiKey: 'key', fetchImpl })({
      ...args,
      recipients,
    });

    expect(result.failed).toBe(100);
    expect(result.sent).toBe(50);
    expect(
      result.logRows
        .slice(0, 100)
        .every(r => r.status === 'failed' && r.error_message === 'provider_http_500')
    ).toBe(true);
    expect(result.logRows.slice(100).every(r => r.status === 'sent')).toBe(true);
  });

  it('fails the batch rather than guessing when the id count does not match', async () => {
    const fetchImpl = vi.fn().mockResolvedValueOnce(batchOk(1, 'x'));
    const result = await createShowMessageEmailSender({ apiKey: 'key', fetchImpl })(args);
    expect(result.failed).toBe(2);
    expect(result.logRows.every(r => r.error_message === 'provider_response_mismatch')).toBe(true);
  });

  it('logs every recipient as failed when Resend is not configured', async () => {
    const result = await createShowMessageEmailSender({ apiKey: undefined })(args);
    expect(result.failed).toBe(2);
    expect(result.logRows.every(r => r.error_message === 'email_not_configured')).toBe(true);
  });
});

describe('writeEmailLog keeps a copy of each email (MYK9-2115)', () => {
  const rows = [
    {
      recipient_email: 'a@example.com',
      email_type: 'show_message',
      related_id: null,
      resend_message_id: 'r1',
      status: 'sent' as const,
      error_message: null,
      show_id: 'show-1',
    },
    {
      recipient_email: 'b@example.com',
      email_type: 'show_message',
      related_id: null,
      resend_message_id: 'r2',
      status: 'sent' as const,
      error_message: null,
      show_id: 'show-1',
    },
  ];

  function makeSupabase(
    returned: Array<{ id: string; recipient_email: string }> = [
      { id: 'log-a', recipient_email: 'a@example.com' },
      { id: 'log-b', recipient_email: 'b@example.com' },
    ]
  ) {
    const contentInsert = vi.fn(() => Promise.resolve({ error: null }));
    const from = vi.fn((table: string) =>
      table === 'email_log_contents'
        ? { insert: contentInsert }
        : {
            insert: vi.fn(() => ({
              select: () => Promise.resolve({ data: returned, error: null }),
            })),
          }
    );
    return { supabase: { from } as never, contentInsert };
  }

  it("stores each recipient's own text against its email_log id", async () => {
    const { supabase, contentInsert } = makeSupabase();
    await writeEmailLog(supabase, rows, email => ({ subject: 'S', html: `<p>${email}</p>` }));
    expect(contentInsert).toHaveBeenCalledWith([
      { email_log_id: 'log-a', subject: 'S', html: '<p>a@example.com</p>' },
      { email_log_id: 'log-b', subject: 'S', html: '<p>b@example.com</p>' },
    ]);
  });

  it('pairs copies by recipient when the rows come back in reverse order', async () => {
    const { supabase, contentInsert } = makeSupabase([
      { id: 'log-b', recipient_email: 'b@example.com' },
      { id: 'log-a', recipient_email: 'a@example.com' },
    ]);
    await writeEmailLog(supabase, rows, email => ({ subject: 'S', html: `<p>${email}</p>` }));
    expect(contentInsert).toHaveBeenCalledWith([
      { email_log_id: 'log-a', subject: 'S', html: '<p>a@example.com</p>' },
      { email_log_id: 'log-b', subject: 'S', html: '<p>b@example.com</p>' },
    ]);
  });

  it('skips a duplicated or unmatched recipient instead of guessing', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { supabase, contentInsert } = makeSupabase([
      { id: 'log-a', recipient_email: 'a@example.com' },
    ]);
    await writeEmailLog(supabase, [rows[0]!, rows[0]!, rows[1]!], email => ({
      subject: 'S',
      html: email,
    }));
    expect(contentInsert).not.toHaveBeenCalled();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('stores nothing without a copy builder', async () => {
    const { supabase, contentInsert } = makeSupabase();
    await writeEmailLog(supabase, rows);
    expect(contentInsert).not.toHaveBeenCalled();
  });
});
