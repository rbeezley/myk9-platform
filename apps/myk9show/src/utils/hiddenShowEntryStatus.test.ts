import { describe, it, expect } from 'vitest';
import { withHiddenShowStatus } from './hiddenShowEntryStatus';
import { isEntryWindowNotOpen, type EntryStatusInfo } from './entryStatusUtils';

const open: EntryStatusInfo = {
  status: 'accepting',
  label: 'Accepting Entries',
  description: 'Entries close soon',
  canEnter: true,
};

describe('withHiddenShowStatus (MYK9-3434)', () => {
  it('withholds entry on a draft from someone who does not manage it', () => {
    const status = withHiddenShowStatus(open, 'draft', false);
    expect(status).toMatchObject({ canEnter: false, label: 'Not published' });
    expect(isEntryWindowNotOpen(status.status)).toBe(true);
  });

  it('leaves a published show, and a manager preview of a draft, as they were', () => {
    expect(withHiddenShowStatus(open, 'published', false)).toBe(open);
    expect(withHiddenShowStatus(open, 'draft', true)).toBe(open);
  });
});
