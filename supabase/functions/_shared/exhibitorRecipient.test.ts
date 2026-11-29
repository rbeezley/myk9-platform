// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  entryOwnerId,
  groupEntriesByOwner,
  ownerEmail,
  resolveNamedEntriesOwner,
  resolveOwnerRecipient,
} from './exhibitorRecipient';

// MYK9-2506. Client twin: apps/myk9show/src/features/lifecycle-emails/exhibitorEmailRecipient.test.ts.
const owen = { id: 'p-owen', email: ' owen@example.com ' };
const olive = { id: 'p-olive', email: 'olive@example.com' };
const entry = (id: string, owner: { id: string; email: string | null } | null, extra = {}) => ({
  id,
  dog: { owner_id: owner?.id ?? null, owner },
  ...extra,
});

describe('exhibitor recipient (server)', () => {
  it('reads the owner id from owner_id or the joined owner, arrays included', () => {
    expect(entryOwnerId(entry('e1', owen))).toBe('p-owen');
    expect(entryOwnerId({ id: 'e1', dog: [{ owner: [owen] }] })).toBe('p-owen');
    expect(entryOwnerId({ id: 'e1', dog: null })).toBeNull();
  });

  it('trims the owner address and reports a blank one as null', () => {
    expect(ownerEmail(owen)).toBe('owen@example.com');
    expect(ownerEmail({ email: '  ' })).toBeNull();
    expect(ownerEmail(null)).toBeNull();
  });

  it('groups entries by owner, keeping each owner to their own dogs', () => {
    const groups = groupEntriesByOwner([entry('e1', owen), entry('e2', olive), entry('e3', owen)]);
    expect(groups.map(g => [g.ownerId, g.entries.map(e => e.id)])).toEqual([
      ['p-owen', ['e1', 'e3']],
      ['p-olive', ['e2']],
    ]);
  });

  describe('resolveNamedEntriesOwner', () => {
    const form = [
      entry('e1', owen),
      entry('e2', olive),
      entry('e3', owen),
      entry('gone', owen, { deleted_at: '2026-01-01' }),
      entry('e4', { id: 'p-none', email: null }),
      entry('e5', null),
    ];

    it("addresses the named entries' one owner", () => {
      expect(resolveNamedEntriesOwner(form, ['e1', 'e3'])).toEqual({
        kind: 'owner',
        email: 'owen@example.com',
      });
    });

    it('refuses entries of two owners in one email', () => {
      expect(resolveNamedEntriesOwner(form, ['e1', 'e2'])).toEqual({ kind: 'several_owners' });
    });

    it('refuses an entry not live on the form, or none named', () => {
      expect(resolveNamedEntriesOwner(form, ['e1', 'other'])).toEqual({ kind: 'not_on_form' });
      expect(resolveNamedEntriesOwner(form, ['gone'])).toEqual({ kind: 'not_on_form' });
      expect(resolveNamedEntriesOwner(form, [])).toEqual({ kind: 'not_on_form' });
    });

    it('leaves the address unknown when the owner has none or there is no owner', () => {
      expect(resolveNamedEntriesOwner(form, ['e4'])).toEqual({ kind: 'owner', email: null });
      expect(resolveNamedEntriesOwner(form, ['e5'])).toEqual({ kind: 'owner', email: null });
    });
  });

  it('resolves a batch recipient by owner, never guessing past a failed read', () => {
    const byOwner = new Map([['p-owen', 'Owen']]);
    expect(resolveOwnerRecipient('p-owen', { byOwner, ownersRead: true })).toBe('Owen');
    expect(resolveOwnerRecipient('p-olive', { byOwner, ownersRead: true })).toBeNull();
    expect(resolveOwnerRecipient(null, { byOwner, ownersRead: true })).toBeNull();
    expect(resolveOwnerRecipient('p-owen', { byOwner, ownersRead: false })).toBe('unknown');
  });
});
