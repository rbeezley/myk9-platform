// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { resolveRegistrationOwnerEmail } from './exhibitorRecipient';

describe('resolveRegistrationOwnerEmail', () => {
  it('reads the dog owner email, trimmed', () => {
    expect(
      resolveRegistrationOwnerEmail([{ id: 'e1', dog: { owner: { email: ' o@example.com ' } } }])
    ).toBe('o@example.com');
  });

  it('accepts joined rows returned as arrays', () => {
    expect(
      resolveRegistrationOwnerEmail([{ id: 'e1', dog: [{ owner: [{ email: 'o@example.com' }] }] }])
    ).toBe('o@example.com');
  });

  it('uses the oldest live entry when owners differ', () => {
    expect(
      resolveRegistrationOwnerEmail([
        { id: 'e3', created_at: '2026-01-03', dog: { owner: { email: 'late@example.com' } } },
        {
          id: 'e0',
          created_at: '2026-01-01',
          deleted_at: '2026-01-04',
          dog: { owner: { email: 'deleted@example.com' } },
        },
        { id: 'e2', created_at: '2026-01-02', dog: { owner: { email: 'first@example.com' } } },
      ])
    ).toBe('first@example.com');
  });

  it.each([
    ['no entries', []],
    ['null entries', null],
    ['no dog', [{ id: 'e1', dog: null }]],
    ['no owner', [{ id: 'e1', dog: { owner: null } }]],
    ['null address', [{ id: 'e1', dog: { owner: { email: null } } }]],
    ['blank address', [{ id: 'e1', dog: { owner: { email: '  ' } } }]],
  ])('returns null for %s', (_label, entries) => {
    expect(resolveRegistrationOwnerEmail(entries)).toBeNull();
  });
});
