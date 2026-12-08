// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  buildDigestHtml,
  buildDigestSubject,
  buildSupportDigest,
  DIGEST_MAX_ROWS,
  NEW_ARTIFACT_LABEL,
  normalizeQuestion,
} from './digest.ts';

describe('normalizeQuestion', () => {
  it('treats case, spacing and trailing punctuation as one question', () => {
    expect(normalizeQuestion('  How do I add a dog?? ')).toBe(
      normalizeQuestion('how do I  add a dog')
    );
  });
});

describe('buildSupportDigest', () => {
  it('counts tickets under their bank entry with the entry target artifact', () => {
    const digest = buildSupportDigest(
      [
        { subject: 'a', questionTag: 'S-06' },
        { subject: 'b', questionTag: 'S-06' },
        { subject: 'c', questionTag: 'S-07' },
      ],
      []
    );
    expect(digest.rows[0]).toMatchObject({
      question: 'S-06: How do I print scoresheets before the show?',
      count: 2,
      artifact: 'KB: `print-scoresheets.md`, Secretary Guide § Reports',
      sources: ['ticket'],
    });
    expect(digest.rows[1]?.count).toBe(1);
    expect(digest.ticketCount).toBe(3);
  });

  it('groups new-question tickets and AskQ misses that read the same, and keeps the top route', () => {
    const digest = buildSupportDigest(
      [{ subject: 'Where is the QR code?', questionTag: 'new' }],
      [
        { question: 'where is the qr code', route: '/shows/:id' },
        { question: 'Where is the QR code?', route: '/shows/:id' },
        { question: 'Where is the QR code?', route: '/home' },
      ]
    );
    expect(digest.rows).toHaveLength(1);
    expect(digest.rows[0]).toMatchObject({
      count: 4,
      artifact: NEW_ARTIFACT_LABEL,
      sources: ['askq', 'ticket'],
      route: '/shows/:id',
    });
  });

  it('ignores a tag that is not in the bank and a ticket with no tag', () => {
    const digest = buildSupportDigest(
      [
        { subject: 'x', questionTag: 'Z-99' },
        { subject: 'y', questionTag: '' },
      ],
      []
    );
    expect(digest.rows).toEqual([]);
    expect(digest.ticketCount).toBe(0);
  });

  it('sorts by count, then caps the list and says how many were cut', () => {
    const misses = Array.from({ length: DIGEST_MAX_ROWS + 3 }, (_, i) => ({
      question: `question ${String(i).padStart(2, '0')}`,
      route: null,
    }));
    misses.push({ question: 'question 17', route: null });
    const digest = buildSupportDigest([], misses);
    expect(digest.rows[0]).toMatchObject({ question: 'question 17', count: 2 });
    expect(digest.rows).toHaveLength(DIGEST_MAX_ROWS);
    expect(digest.omitted).toBe(3);
  });
});

describe('digest email', () => {
  it('says an empty week is empty in one line', () => {
    const digest = buildSupportDigest([], []);
    expect(buildDigestSubject(digest, '2026-12-01')).toBe(
      'Support digest, week of 2026-12-01: no unanswered questions'
    );
    expect(buildDigestHtml(digest, '2026-12-01', 'https://x/admin/support')).toBe(
      '<p>Support digest, week of 2026-12-01: no unanswered questions this week.</p>'
    );
  });

  it('lists question, count and artifact, and escapes customer text', () => {
    const digest = buildSupportDigest([], [{ question: '<b>Hi</b> & bye', route: '/a' }]);
    const html = buildDigestHtml(digest, '2026-12-01', 'https://x/admin/support');
    expect(html).toContain('&lt;b&gt;Hi&lt;/b&gt; &amp; bye');
    expect(html).toContain(NEW_ARTIFACT_LABEL);
    expect(html).toContain('Most often on /a');
    expect(html).not.toContain('<b>Hi</b>');
    expect(buildDigestSubject(digest, '2026-12-01')).toContain('1 unanswered question');
  });
});
