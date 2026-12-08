/**
 * MYK9-2884: the merge preview reads as plain sentences (plan, "What the admin sees", step 3).
 */
import { describe, expect, it } from 'vitest';
import { mergePreviewSentences, joinList } from './mergePreviewSentences';
import { parseMergePreview } from './personMergePreview';

const base = {
  kept: { id: 'k', name: 'Kim Kept', email: 'kept@example.test', has_sign_in: true },
  merged: { id: 'm', name: 'Kim Merged', email: 'merged@example.test', has_sign_in: true },
  kept_sign_in_email: 'kept@example.test',
  other_sign_in_email: 'merged@example.test',
  suggested_kept_id: 'k',
  moves: [
    {
      table: 'dogs',
      column: 'owner_id',
      refers_to: 'person',
      rule: 'moves',
      rows: 2,
      collisions: 0,
    },
    {
      table: 'entries',
      column: 'handler_id',
      refers_to: 'person',
      rule: 'moves',
      rows: 1,
      collisions: 0,
    },
    {
      table: 'club_members',
      column: 'person_id',
      refers_to: 'person',
      rule: 'dedupes',
      rows: 1,
      collisions: 1,
    },
    {
      table: 'user_roles',
      column: 'user_id',
      refers_to: 'person',
      rule: 'dedupes',
      rows: 2,
      collisions: 1,
    },
  ],
  roles: [
    { role: 'secretary', club: 'Valley Club', show: null, active: true, kept_already_has: false },
    { role: 'exhibitor', club: null, show: null, active: true, kept_already_has: true },
  ],
  fills: [{ field: 'zip_code', value: '12345' }],
  warnings: [],
  blocks: [],
};

describe('mergePreviewSentences', () => {
  it('says what moves, in counts, to the kept record', () => {
    const words = mergePreviewSentences(parseMergePreview(base));
    expect(words.moves).toBe('2 dogs, 1 entry and 1 club membership move to Kim Kept.');
  });

  it('names the kept sign-in and the one turned off', () => {
    const words = mergePreviewSentences(parseMergePreview(base));
    expect(words.signIn).toBe(
      'Kim Kept signs in with kept@example.test. The sign-in merged@example.test is turned off, not deleted.'
    );
  });

  it('says a contact-only kept record takes the other sign-in', () => {
    const words = mergePreviewSentences(
      parseMergePreview({
        ...base,
        kept: { ...base.kept, has_sign_in: false },
        kept_sign_in_email: 'merged@example.test',
        other_sign_in_email: null,
      })
    );
    expect(words.signIn).toBe('The sign-in merged@example.test moves to Kim Kept.');
  });

  it('lists every role that changes hands, and the ones the kept record already has', () => {
    const words = mergePreviewSentences(parseMergePreview(base));
    expect(words.roles).toEqual([
      'The Secretary role for Valley Club moves to Kim Kept.',
      'Kim Kept already has the Exhibitor role.',
    ]);
  });

  it('says when a role the kept record has switched off turns back on', () => {
    const words = mergePreviewSentences(
      parseMergePreview({
        ...base,
        roles: [
          {
            role: 'trial_secretary',
            club: 'Valley Club',
            show: null,
            active: true,
            kept_already_has: false,
            turns_on: true,
          },
        ],
      })
    );
    expect(words.roles).toEqual([
      "Kim Kept's Trial secretary role for Valley Club is not active now and turns back on.",
    ]);
  });

  it('describes duplicates set aside and blank fields filled', () => {
    const words = mergePreviewSentences(parseMergePreview(base));
    expect(words.dedupes).toEqual([
      "Up to 1 club membership is already on Kim Kept's record. The duplicate is set aside, and undo brings it back.",
    ]);
    expect(words.fills).toEqual(["Kim Kept's blank zip code is filled in: 12345."]);
  });

  it('says so when nothing moves', () => {
    const words = mergePreviewSentences(parseMergePreview({ ...base, moves: [] }));
    expect(words.moves).toBe(
      'Nothing else is attached to the other record, so nothing moves to Kim Kept.'
    );
  });
});

describe('parseMergePreview', () => {
  it('never reads an unreadable answer as a clean preview', () => {
    expect(parseMergePreview(null).blocks).toHaveLength(1);
    expect(parseMergePreview('oops').blocks[0].code).toBe('unreadable');
  });
});

describe('joinList', () => {
  it('joins with commas and a final and', () => {
    expect(joinList([])).toBe('');
    expect(joinList(['a'])).toBe('a');
    expect(joinList(['a', 'b', 'c'])).toBe('a, b and c');
  });
});
