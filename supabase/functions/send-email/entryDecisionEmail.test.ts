// @vitest-environment node
import { describe, expect, it } from 'vitest';

import {
  buildEntryDecisionEmail,
  generateEntryDecisionEmail,
  type EntryDecisionData,
  type EntryDecisionShow,
} from './entryDecisionEmail';

const data = (status: EntryDecisionData['entries'][number]['status']): EntryDecisionData => ({
  type: 'entry_decision',
  to: 'owen@example.com',
  exhibitorName: 'Owen Owner',
  entries: [{ entryId: 'entry-1', dogName: 'Ditto', className: 'Novice A', status }],
});

const show: EntryDecisionShow = {
  name: 'Fall Trial',
  startDate: '2026-12-07T00:00:00+00:00',
  endDate: '2026-12-07T00:00:00+00:00',
  secretaryName: 'Jordan Ellis',
};

const badge = (html: string) => html.match(/border-radius: 9999px[^>]*>([^<]*)</)?.[1];

describe('generateEntryDecisionEmail status labels', () => {
  // MYK9-2506: a scratched entry said "Pending" in the email.
  it('labels a scratched entry Scratched, not Pending', () => {
    expect(badge(generateEntryDecisionEmail(data('scratched'), show))).toBe('Scratched');
  });

  it.each([
    ['accepted', 'Accepted'],
    ['withdrawn', 'Withdrawn'],
    ['pending', 'Pending'],
  ] as const)('labels %s as %s', (status, label) => {
    expect(badge(generateEntryDecisionEmail(data(status), show))).toBe(label);
  });
});

describe('generateEntryDecisionEmail preview (MYK9-2654)', () => {
  const preheader = (html: string) =>
    html.match(/<body[^>]*>\s*<div style="display: none[^"]*">(.*?)&#847;/s)?.[1];

  it('names the dog and class for one entry', () => {
    expect(preheader(generateEntryDecisionEmail(data('accepted'), show))).toBe(
      'Ditto is accepted for Novice A.'
    );
  });

  it('counts the decisions for several entries and escapes the show name', () => {
    const base = data('accepted');
    const [first] = base.entries;
    const html = generateEntryDecisionEmail(
      {
        ...base,
        entries: [
          ...base.entries,
          { ...first!, entryId: 'entry-2', dogName: 'Bee', status: 'waitlisted' },
        ],
      },
      { ...show, name: 'Fall <Trial>' }
    );
    expect(preheader(html)).toBe('Your entries at Fall &lt;Trial&gt;: 1 accepted, 1 waitlisted.');
  });
});

describe('the secretary message (MYK9-2801)', () => {
  const withNote = { ...data('accepted'), message: 'See you Sunday.\nBring a crate.' };

  it('puts her note first, signed with her name, then the entries', () => {
    const { subject, html } = buildEntryDecisionEmail(withNote, show);
    expect(subject).toBe('A message from Jordan Ellis, Fall Trial');
    expect(html.indexOf('See you Sunday.')).toBeGreaterThan(-1);
    expect(html.indexOf('See you Sunday.')).toBeLessThan(html.indexOf('Armband'));
    expect(html).toContain('— Jordan Ellis, show secretary');
  });

  it('falls back to the show when no secretary name is known', () => {
    const { subject, html } = buildEntryDecisionEmail(withNote, { ...show, secretaryName: null });
    expect(subject).toBe('A message from the Fall Trial secretary');
    expect(html).toContain('— The show secretary');
  });

  it('never says "decision" in the subject or the body', () => {
    for (const status of ['accepted', 'not_accepted', 'waitlisted', 'missing_info'] as const) {
      const { subject, html } = buildEntryDecisionEmail({ ...withNote, ...data(status) }, show);
      expect(subject).not.toMatch(/decision/i);
      expect(html).not.toMatch(/decision/i);
    }
  });

  it('prints the show date as a calendar day, and a raw timestamp never reaches the HTML', () => {
    const { html } = buildEntryDecisionEmail(withNote, show);
    expect(html).toContain('December 7, 2026');
    expect(html).not.toContain('2026-12-07');
    expect(html).not.toContain('00:00:00');
  });

  it('prints a range for a multi-day show', () => {
    const { html } = buildEntryDecisionEmail(withNote, {
      ...show,
      endDate: '2026-12-08T00:00:00+00:00',
    });
    expect(html).toContain('December 7, 2026 to December 8, 2026');
  });

  it('escapes the secretary name in the heading and the signature', () => {
    const { html } = buildEntryDecisionEmail(withNote, {
      ...show,
      secretaryName: 'Jo <i>&</i> Co',
    });
    expect(html).not.toContain('<i>');
    expect(html.match(/Jo &lt;i&gt;&amp;&lt;\/i&gt; Co/g)?.length).toBeGreaterThanOrEqual(2);
  });

  it('escapes the note', () => {
    const { html } = buildEntryDecisionEmail({ ...withNote, message: '<b>hi</b>' }, show);
    expect(html).toContain('&lt;b&gt;hi&lt;/b&gt;');
  });
});
