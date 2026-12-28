import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { supabase } from '@/services/database/supabaseClient';

import { validatePasscode } from './validatePasscode';

describe('validatePasscode preview (MYK9-3705)', () => {
  const invoke = vi.fn();

  beforeEach(() => {
    invoke.mockReset();
    invoke.mockResolvedValue({ data: null, error: {} });
    vi.spyOn(supabase, 'functions', 'get').mockReturnValue({ invoke } as never);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("sends the public key instead of the session, so the server can't stamp the code", async () => {
    await validatePasscode('j4x8p', { preview: true });
    expect(invoke).toHaveBeenCalledWith(
      'validate-passcode',
      expect.objectContaining({
        headers: { Authorization: `Bearer ${import.meta.env.VITE_SUPABASE_ANON_KEY}` },
      })
    );
  });

  it('leaves the session on a real join', async () => {
    await validatePasscode('j4x8p');
    expect(invoke.mock.calls[0]![1]).not.toHaveProperty('headers');
  });
});
