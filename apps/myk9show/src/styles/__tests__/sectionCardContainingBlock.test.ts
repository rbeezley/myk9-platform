import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// A backdrop-filter makes an element the containing block for `position: fixed`
// descendants, so a dialog rendered inside a section card centered on the card
// instead of the viewport and ran off the bottom of the screen (MYK9-3143).
describe('.myk9-section-card', () => {
  it('declares no containing-block-creating properties', () => {
    const css = readFileSync(join(__dirname, '../myk9-dog-details.css'), 'utf8');
    const blocks = [...css.matchAll(/\.myk9-section-card\s*\{([^}]*)\}/g)].map(m =>
      m[1].replace(/\/\*[\s\S]*?\*\//g, '')
    );
    expect(blocks.length).toBeGreaterThan(0);
    for (const body of blocks) {
      expect(body).not.toMatch(/backdrop-filter|(?<![-\w])transform\s*:|(?<![-\w])filter\s*:/);
    }
  });
});
