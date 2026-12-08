import { describe, it, expect } from 'vitest';
import { parseOnboardRequest } from './onboardRequest';

describe('parseOnboardRequest', () => {
  it('accepts a well-formed body', () => {
    expect(
      parseOnboardRequest(JSON.stringify({ club_id: 'c1', return_path: '/club-admin/payments' }))
    ).toEqual({ ok: true, value: { club_id: 'c1', return_path: '/club-admin/payments' } });
  });

  it.each(['', '{not json', 'null', '[]', '"club"', '42'])('rejects %j as invalid JSON', raw => {
    expect(parseOnboardRequest(raw)).toEqual({ ok: false, error: 'Invalid JSON body' });
  });

  it.each([{}, { club_id: 'c1' }, { return_path: '/x' }, { club_id: 1, return_path: '/x' }])(
    'rejects %j as missing parameters',
    body => {
      expect(parseOnboardRequest(JSON.stringify(body))).toEqual({
        ok: false,
        error: 'Missing required parameters: club_id, return_path',
      });
    }
  );
});

describe('parseOnboardRequest has_ein (MYK9-1954)', () => {
  const base = { club_id: 'c1', return_path: '/club-admin/payments' };

  it.each([true, false])('carries has_ein=%s through', hasEin => {
    expect(parseOnboardRequest(JSON.stringify({ ...base, has_ein: hasEin }))).toEqual({
      ok: true,
      value: { ...base, has_ein: hasEin },
    });
  });

  it('treats null like a missing answer', () => {
    expect(parseOnboardRequest(JSON.stringify({ ...base, has_ein: null }))).toEqual({
      ok: true,
      value: base,
    });
  });

  it.each(['yes', 1, 0, 'true', {}])('rejects has_ein=%j', hasEin => {
    expect(parseOnboardRequest(JSON.stringify({ ...base, has_ein: hasEin }))).toEqual({
      ok: false,
      error: 'has_ein must be true or false',
    });
  });
});
