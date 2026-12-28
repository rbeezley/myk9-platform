// MYK9-3708: a hosted project that is not production (the practice site) emails only the
// approved testers.
import { describe, expect, it, vi } from 'vitest';

import {
  RESEND_BATCH_EMAILS_URL,
  resolveEmailAllowlist,
  sendResendEmailWithRetry,
} from './resendEmail.ts';

const PRODUCTION = 'https://sojmvhhwsjxmfistvzbe.supabase.co';
const PRACTICE = 'https://abcdefghijklmnopqrst.supabase.co';

const init = (body: unknown) => ({ method: 'POST', body: JSON.stringify(body) });
const sentBody = (fetchImpl: ReturnType<typeof vi.fn>) =>
  JSON.parse((fetchImpl.mock.calls[0][1] as { body: string }).body) as unknown;
const testers = new Set(['tester@example.com', 'second@example.com']);

describe('resolveEmailAllowlist', () => {
  it('never restricts production, even if a list is set there', () => {
    expect(resolveEmailAllowlist(PRODUCTION, undefined)).toBeNull();
    expect(resolveEmailAllowlist(PRODUCTION, 'tester@example.com')).toBeNull();
  });

  it.each(['http://kong:8000', 'http://127.0.0.1:54321', 'http://localhost:54321'])(
    'does not restrict the local stack at %s',
    url => expect(resolveEmailAllowlist(url, undefined)).toBeNull()
  );

  it.each(['https://api.dev.myk9show.com', 'not a url', '', undefined])(
    'allows nobody when the project cannot be recognised: %j',
    url => expect(resolveEmailAllowlist(url, undefined)).toEqual(new Set())
  );

  it('allows nobody on another hosted project without a list', () => {
    expect(resolveEmailAllowlist(PRACTICE, undefined)).toEqual(new Set());
    expect(resolveEmailAllowlist(PRACTICE, ' , ')).toEqual(new Set());
  });

  it('reads the list without regard to case or spaces', () => {
    expect(resolveEmailAllowlist(PRACTICE, ' Tester@Example.com,second@example.com ')).toEqual(
      testers
    );
  });
});

describe('sendResendEmailWithRetry on a restricted project', () => {
  const ok = () => vi.fn().mockResolvedValue(Response.json({ id: 'email-1' }));

  it('keeps only approved addresses in to, cc and bcc', async () => {
    const fetchImpl = ok();
    await sendResendEmailWithRetry(
      init({
        to: ['Laura <TESTER@example.com>', 'real@exhibitor.test'],
        cc: 'real@exhibitor.test',
        bcc: ['second@example.com'],
        subject: 'Hi',
      }),
      { fetchImpl, allowedRecipients: testers }
    );

    expect(sentBody(fetchImpl)).toEqual({
      to: ['Laura <TESTER@example.com>'],
      bcc: ['second@example.com'],
      subject: 'Hi',
    });
  });

  it.each([
    'real@exhibitor.test',
    ['real@exhibitor.test'],
    'real@exhibitor.test, tester@example.com',
    'real@exhibitor.test <x>, T <tester@example.com>',
    undefined,
  ])('sends nothing for %j and answers as accepted', async to => {
    const fetchImpl = ok();
    const response = await sendResendEmailWithRetry(init({ to, bcc: 'tester@example.com' }), {
      fetchImpl,
      allowedRecipients: testers,
    });

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(response.ok).toBe(true);
    expect(((await response.json()) as { id: string }).id).toMatch(/^practice-suppressed-/);
  });

  it('keeps batch ids in the order of the messages asked for', async () => {
    const fetchImpl = vi
      .fn()
      .mockResolvedValue(Response.json({ data: [{ id: 'a' }, { id: 'b' }] }));
    const response = await sendResendEmailWithRetry(
      init([
        { to: 'tester@example.com' },
        { to: 'real@exhibitor.test' },
        { to: 'second@example.com' },
      ]),
      { fetchImpl, url: RESEND_BATCH_EMAILS_URL, allowedRecipients: testers }
    );

    expect(sentBody(fetchImpl)).toEqual([
      { to: ['tester@example.com'] },
      { to: ['second@example.com'] },
    ]);
    const { data } = (await response.json()) as { data: { id: string }[] };
    expect(data.map(item => item.id.replace(/^practice-suppressed-.*/, 'held'))).toEqual([
      'a',
      'held',
      'b',
    ]);
  });

  it('does not call Resend for a batch with no approved address', async () => {
    const fetchImpl = ok();
    const response = await sendResendEmailWithRetry(
      init([{ to: 'real@exhibitor.test' }, { to: 'other@exhibitor.test' }]),
      { fetchImpl, url: RESEND_BATCH_EMAILS_URL, allowedRecipients: testers }
    );

    expect(fetchImpl).not.toHaveBeenCalled();
    expect(((await response.json()) as { data: unknown[] }).data).toHaveLength(2);
  });

  it('passes a provider rejection of a batch straight back', async () => {
    const fetchImpl = vi.fn().mockResolvedValue(new Response('bad', { status: 422 }));
    const response = await sendResendEmailWithRetry(init([{ to: 'tester@example.com' }]), {
      fetchImpl,
      url: RESEND_BATCH_EMAILS_URL,
      allowedRecipients: testers,
    });

    expect(response.status).toBe(422);
  });

  it('leaves the message alone when the project is not restricted', async () => {
    const fetchImpl = ok();
    const body = { to: 'real@exhibitor.test', cc: 'x@y.test' };
    await sendResendEmailWithRetry(init(body), { fetchImpl, allowedRecipients: null });

    expect(sentBody(fetchImpl)).toEqual(body);
  });
});
