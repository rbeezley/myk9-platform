import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { stripDraftNote } from '../../../../../scripts/lib/stripDraftNote.mjs';
import { ASKQ_GUIDES } from '../../../../../supabase/functions/_shared/askq/documentAssets';

/**
 * The publish scripts strip the internal QA-draft note from a guide. A wider
 * pattern once removed the next "Note" instead, which was the warning that a
 * club secretary can manage every one of the club's shows (MYK9-27).
 */
const root = resolve(__dirname, '../../../../..');

describe('customer guide notes', () => {
  it('removes the QA-draft note and leaves the note after it', () => {
    const guide = [
      '> **Note:** This is a QA-draft guide. Do not publish.',
      '',
      '> **Note:** Show access is club-wide.',
      '',
      'Body.',
    ].join('\n');

    expect(stripDraftNote(guide)).toBe('> **Note:** Show access is club-wide.\n\nBody.');
    expect(stripDraftNote(stripDraftNote(guide))).toContain('Show access is club-wide');
  });

  // One guide file can be published as more than one AskQ entry (the no-internet guide splits
  // off its secretary sections), so the notes of a file are checked across all of its entries.
  const publishedByFile = new Map<string, string>();
  for (const { id, content } of ASKQ_GUIDES) {
    const file = id === 'no-internet-secretary-guide' ? 'no-internet-guide' : id;
    publishedByFile.set(file, `${publishedByFile.get(file) ?? ''}\n${content}`);
  }

  it.each([...publishedByFile])(
    '%s keeps every customer note in the published text',
    (file, published) => {
      const source = readFileSync(resolve(root, 'docs/user-guides', `${file}.md`), 'utf8');
      const notes = (source.match(/^> \*\*Note:\*\*.*$/gm) ?? []).filter(
        note => !note.includes('This is a QA-draft')
      );

      for (const note of notes) expect(published).toContain(note);
      expect(published).not.toContain('This is a QA-draft');
    }
  );
});
