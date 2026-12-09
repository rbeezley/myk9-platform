import { beforeEach, describe, expect, it, vi } from 'vitest';

const signInWithPassword = vi.fn();
const rpc = vi.fn();

vi.mock('@supabase/supabase-js', () => ({
  createClient: () => ({ auth: { signInWithPassword }, rpc }),
}));
vi.mock('../productionFixtureGuard', () => ({ assertFixtureSignInAllowed: () => undefined }));

import { authenticateAndResolveScope } from './loadStaffCredentials';
import { isTransientSetupFailure } from './loadStartupStagger';

const credential = { email: 'a@b.c', password: 'pw', showIndex: 0 };

describe('authenticateAndResolveScope keeps the HTTP status for the retry classifier', () => {
  beforeEach(() => {
    signInWithPassword.mockReset();
    rpc.mockReset();
  });

  it('a gateway error on the password grant is classified transient', async () => {
    signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { message: 'Bad Gateway', status: 502 },
    });
    const failure = await authenticateAndResolveScope('https://x', 'k', credential).catch(e => e);
    expect(failure.message).toContain('(HTTP 502)');
    expect(isTransientSetupFailure(failure)).toBe(true);
  });

  it('a gateway error on the scope RPC is classified transient', async () => {
    signInWithPassword.mockResolvedValue({ data: { session: { access_token: 't' } }, error: null });
    rpc.mockResolvedValue({ data: null, error: { message: 'upstream timeout' }, status: 504 });
    const failure = await authenticateAndResolveScope('https://x', 'k', credential).catch(e => e);
    expect(failure.message).toContain('(HTTP 504)');
    expect(isTransientSetupFailure(failure)).toBe(true);
  });

  it('a rate limit or bad credential stays non-transient', async () => {
    signInWithPassword.mockResolvedValue({
      data: { session: null },
      error: { message: 'Request rate limit reached', status: 429 },
    });
    const failure = await authenticateAndResolveScope('https://x', 'k', credential).catch(e => e);
    expect(isTransientSetupFailure(failure)).toBe(false);
  });
});
