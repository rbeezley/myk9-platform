// @vitest-environment node
import { describe, expect, it } from 'vitest';

import { generateEntryDecisionEmail, type EntryDecisionData } from './entryDecisionEmail';

const data = (status: EntryDecisionData['entries'][number]['status']): EntryDecisionData => ({
  type: 'entry_decision',
  to: 'owen@example.com',
  exhibitorName: 'Owen Owner',
  showName: 'Fall Trial',
  showDate: '2026-12-05',
  entries: [{ entryId: 'entry-1', dogName: 'Ditto', className: 'Novice A', status }],
});

const badge = (html: string) => html.match(/border-radius: 9999px[^>]*>([^<]*)</)?.[1];

describe('generateEntryDecisionEmail status labels', () => {
  // MYK9-2506: a scratched entry said "Pending" in the email.
  it('labels a scratched entry Scratched, not Pending', () => {
    expect(badge(generateEntryDecisionEmail(data('scratched')))).toBe('Scratched');
  });

  it.each([
    ['accepted', 'Accepted'],
    ['withdrawn', 'Withdrawn'],
    ['pending', 'Pending'],
  ] as const)('labels %s as %s', (status, label) => {
    expect(badge(generateEntryDecisionEmail(data(status)))).toBe(label);
  });
});
