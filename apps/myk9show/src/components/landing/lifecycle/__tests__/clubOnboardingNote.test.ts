import { describe, expect, it } from 'vitest';
import { accountContactName } from '../clubOnboardingNote';

describe('accountContactName', () => {
  it('prefers a real profile name', () => {
    expect(
      accountContactName({
        profilePerson: { first_name: 'Jane', last_name: 'Doe' },
        metadata: { full_name: 'J. Doe' },
        email: 'jane@example.com',
      })
    ).toBe('Jane Doe');
  });

  // MYK9-2547: handle_new_user writes 'Unknown' / 'User' for a Google or Apple sign-up.
  it('skips the sign-up placeholder and uses the provider name', () => {
    expect(
      accountContactName({
        profilePerson: { first_name: 'Unknown', last_name: 'User' },
        metadata: { full_name: 'Jane Doe' },
        email: 'jane@example.com',
      })
    ).toBe('Jane Doe');
  });

  it('falls back to the email when no name is known', () => {
    expect(
      accountContactName({
        profilePerson: { first_name: 'Unknown', last_name: 'User' },
        metadata: {},
        email: 'jane@example.com',
      })
    ).toBe('jane@example.com');
  });
});
