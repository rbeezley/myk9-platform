import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const cssPath = path.resolve(__dirname, '../headline.css');

describe('headline responsive source guards', () => {
  it('keeps the nav action whole and pairs the hero buttons on a phone', () => {
    const css = fs.readFileSync(cssPath, 'utf8');

    expect(css).toContain('[data-headline] .hd-nav-inner');
    expect(css).toContain('min-width: 0;');
    expect(css).toContain('[data-headline] .hd-nav-cta');
    expect(css).toContain('flex-shrink: 0;');
    expect(css).toContain('min-height: 44px;');
    expect(css).toMatch(
      /@media \(max-width: 640px\)[\s\S]*\.hd-hero__actions\s*{[^}]*grid-template-columns: 1fr 1fr/
    );
  });
});
