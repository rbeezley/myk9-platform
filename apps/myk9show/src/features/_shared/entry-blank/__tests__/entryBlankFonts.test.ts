import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * @react-pdf's CFF glyph parser crashes on Archivo Black's outlines, so no file on the entry
 * blank's PDF path may name it. The web surfaces can.
 */
const FEATURES = join(__dirname, '..', '..', '..');
const shared = join(FEATURES, '_shared', 'entry-blank');
const FILES = [
  ...readdirSync(shared)
    .filter(file => file.endsWith('.tsx'))
    .map(file => join(shared, file)),
  join(FEATURES, 'poster', 'entry-blank', 'PosterEntryBlankDocument.tsx'),
  join(FEATURES, 'magazine', 'entry-blank', 'MagazineEntryBlankDocument.tsx'),
  join(FEATURES, 'fieldGuide', 'entry-blank', 'FieldGuideEntryBlankDocument.tsx'),
];

describe('entry blank PDF fonts', () => {
  it.each(FILES)('%s does not use Archivo Black', file => {
    const code = readFileSync(file, 'utf8')
      .replace(/^\s*\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '');
    expect(code).not.toMatch(/['"]Archivo Black['"]|family=Archivo\+Black/);
  });
});
