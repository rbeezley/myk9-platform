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

describe('generateEntryDecisionEmail preview (MYK9-2654)', () => {
  const preheader = (html: string) =>
    html.match(/<body[^>]*>\s*<div style="display: none[^"]*">(.*?)&#847;/s)?.[1];

  it('names the dog and class for one entry', () => {
    expect(preheader(generateEntryDecisionEmail(data('accepted')))).toBe(
      'Ditto is accepted for Novice A.'
    );
  });

  it('counts the decisions for several entries and escapes the show name', () => {
    const base = data('accepted');
    const [first] = base.entries;
    const html = generateEntryDecisionEmail({
      ...base,
      showName: 'Fall <Trial>',
      entries: [
        ...base.entries,
        { ...first!, entryId: 'entry-2', dogName: 'Bee', status: 'waitlisted' },
      ],
    });
    expect(preheader(html)).toBe(
      'Your entry decision for Fall &lt;Trial&gt;: 1 accepted, 1 waitlisted.'
    );
  });
});
