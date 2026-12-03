import { describe, expect, it } from 'vitest';

import { judgeRecordNotArrived } from './judgeRecordDelivery';

const attempt = (status: string, to: string | null = 'pat@example.com') => ({
  email: 'pat@example.com',
  latestAttempt: { at: '2026-12-07T19:05:00Z', to, status, error: null },
});

describe('judgeRecordNotArrived', () => {
  it.each(['suppressed', 'bounced', 'failed'])('says a %s send did not arrive', status => {
    expect(judgeRecordNotArrived(attempt(status))).toMatchObject({
      to: 'pat@example.com',
      spam: false,
    });
  });

  it('uses the entry form wording for the reason, said about the judge', () => {
    expect(judgeRecordNotArrived(attempt('bounced'))?.reason).toBe(
      'The address may be wrong: check it with the judge.'
    );
    expect(judgeRecordNotArrived(attempt('suppressed'))?.reason).toBe(
      'The email provider is blocking this address after earlier bounces, so sending it again will not reach the judge. Correct the address, or pass it on another way.'
    );
    expect(judgeRecordNotArrived(attempt('failed'))?.reason).toBe(
      'Check the address with the judge, then send it again.'
    );
  });

  it('marks a spam complaint so no resend is offered', () => {
    expect(judgeRecordNotArrived(attempt('complained'))).toMatchObject({
      spam: true,
      reason: 'The judge marked this as spam. Reach them another way before sending more.',
    });
  });

  it.each(['sent', 'delivered'])('says nothing for a %s send', status => {
    expect(judgeRecordNotArrived(attempt(status))).toBeNull();
  });

  it('says nothing when never sent or when the server does not report an attempt', () => {
    expect(judgeRecordNotArrived({ email: 'a@b.c', latestAttempt: null })).toBeNull();
    expect(judgeRecordNotArrived(undefined)).toBeNull();
  });
});
