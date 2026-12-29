import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The publish scripts strip the internal QA-draft note from a guide. A wider
 * pattern once removed the next "Note" instead, which was the warning that a
 * club secretary can manage every one of the club's shows (MYK9-27).
 */
const root = resolve(__dirname, '../../../../..');
const read = (file: string) => readFileSync(resolve(root, file), 'utf8');

describe('customer guide notes', () => {
  it('keeps the club-wide access warning in the text AskQ answers from', () => {
    expect(read('supabase/functions/_shared/askq/documentAssets.ts')).toContain(
      'Show access is club-wide'
    );
  });

  it.each(['apps/docs/scripts/prepare-content.mjs', 'scripts/prepare-askq-documents.mjs'])(
    '%s strips only the QA-draft note',
    file => {
      expect(read(file)).toContain(String.raw`\*\*Note:\*\*\s*This is a QA-draft`);
    }
  );
});
