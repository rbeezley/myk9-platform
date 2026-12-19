import { describe, expect, it } from 'vitest';

import { opensStripByDefault } from './attentionKinds';

describe('opensStripByDefault (MYK9-3074)', () => {
  it('opens for non-blocker work of the same kind as a Prepare item', () => {
    expect(opensStripByDefault({ id: 'entries-waiting-review', kind: 'preparation' })).toBe(true);
    expect(opensStripByDefault({ id: 'entries-payment-due', kind: 'preparation' })).toBe(true);
    expect(opensStripByDefault({ id: 'refunds-to-decide', kind: 'administrative' })).toBe(true);
  });

  it('never opens for a blocker, which a folded strip already names', () => {
    expect(opensStripByDefault({ id: 'entries-held', kind: 'blocker' })).toBe(false);
  });

  it('never opens for a Prepare sheet item, which loads as a placeholder', () => {
    // The id format is pinned against the model in secretaryCockpitModel.test.ts.
    expect(
      opensStripByDefault({ id: 'prepare:upcoming:check-in-sheet', kind: 'preparation' })
    ).toBe(false);
  });
});
