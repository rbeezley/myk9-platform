import { describe, expect, it } from 'vitest';
import { overrideConsequence } from './deleteOverrideCopy';
import { EMPTY_PREVIEW } from './deletePreview';
import type { DeletePreview } from './deleteTypes';

const preview = (over: Partial<DeletePreview>): DeletePreview => ({ ...EMPTY_PREVIEW, ...over });

describe('overrideConsequence', () => {
  it('names the paid and scored entries the override removes', () => {
    expect(overrideConsequence(preview({ paid: 2, paid_amount: 50, scored: 1 }))).toBe(
      'Deleting anyway removes 2 paid entries, $50.00 recorded and 1 scored entry. No refund is issued.'
    );
  });

  // MYK9-3114: a show blocked only by money records that are not paid entries.
  it('says how many payment or checkout records stay on file', () => {
    expect(overrideConsequence(preview({ money: 1 }))).toBe(
      'Deleting anyway removes it. 1 payment or checkout record stays on file. No refund is issued.'
    );
    expect(overrideConsequence(preview({ paid: 1, paid_amount: 30, money: 3 }))).toBe(
      'Deleting anyway removes 1 paid entry, $30.00 recorded. 3 payment or checkout records stay on file. No refund is issued.'
    );
  });
});
