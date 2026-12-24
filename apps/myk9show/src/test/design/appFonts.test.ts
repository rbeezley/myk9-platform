import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-3450: a stylesheet from another host in index.html holds the whole app back until that host
 * answers. With Google Fonts stalled, production stayed blank for 20 seconds. The app's own fonts
 * are served from its own site.
 */
const appRoot = resolve(__dirname, '../../..');
const fontsCss = readFileSync(join(appRoot, 'src/styles/fonts.css'), 'utf8');
const faces = [...fontsCss.matchAll(/@font-face\s*{([^}]*)}/g)].map(match => match[1] ?? '');
const fontUrls = faces.map(face => /url\(['"]([^'"]+)['"]\)/.exec(face)?.[1] ?? '');
const fontFiles = fontUrls.map(url => url.replace(/\?no-inline$/, ''));

function cssFiles(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return cssFiles(path);
    return entry.name.endsWith('.css') ? [path] : [];
  });
}

describe('app fonts', () => {
  it('starts the app without a stylesheet or script from another host', () => {
    const page = new DOMParser().parseFromString(
      readFileSync(join(appRoot, 'index.html'), 'utf8'),
      'text/html'
    );
    const sources = [
      ...[...page.querySelectorAll('link[rel~="stylesheet"]')].map(el => el.getAttribute('href')),
      ...[...page.querySelectorAll('script[src]')].map(el => el.getAttribute('src')),
    ];
    expect(sources.filter(source => /^(https?:)?\/\//.test(source ?? ''))).toEqual([]);
  });

  it('imports no stylesheet from another host', () => {
    const outside = cssFiles(join(appRoot, 'src')).filter(path =>
      /@import\s+(url\()?\s*['"]?(https?:)?\/\//.test(readFileSync(path, 'utf8'))
    );
    expect(outside).toEqual([]);
  });

  it('declares every startup font, from files that exist, without hiding text while one loads', () => {
    const families = faces.map(face => /font-family:\s*'([^']+)'/.exec(face)?.[1]);
    expect(new Set(families)).toEqual(
      new Set(['Montserrat', 'JetBrains Mono', 'Fraunces', 'Playfair Display'])
    );
    // Vite leaves a font it cannot find as a dead link and still builds.
    const missing = fontFiles.filter(file => !existsSync(join(appRoot, 'node_modules', file)));
    expect(missing).toEqual([]);
    expect(faces.filter(face => !/font-display:\s*swap/.test(face))).toEqual([]);
  });

  it('offers every alphabet the Google stylesheet did, with the everyday files last', () => {
    // Where two ranges overlap the last face declared wins, so the order matters too.
    const alphabets: Record<string, string[]> = {};
    for (const file of fontFiles) {
      const [, font = file, alphabet = '', style = ''] =
        /files\/(.+?)-(cyrillic-ext|cyrillic|greek|vietnamese|latin-ext|latin)-(?:wght|opsz)-(\w+)\.woff2$/.exec(
          file
        ) ?? [];
      (alphabets[`${font} ${style}`] ??= []).push(alphabet);
    }
    const everyday = ['vietnamese', 'latin-ext', 'latin'];
    expect(alphabets).toEqual({
      'montserrat normal': ['cyrillic-ext', 'cyrillic', ...everyday],
      'jetbrains-mono normal': ['cyrillic-ext', 'cyrillic', 'greek', ...everyday],
      'fraunces normal': everyday,
      'fraunces italic': everyday,
      'playfair-display normal': ['cyrillic', ...everyday],
      'playfair-display italic': ['cyrillic', ...everyday],
    });
  });

  it('keeps every font a file of its own, which is all the security policy allows', () => {
    // Vite embeds an asset under assetsInlineLimit (4096 bytes) as a data: URL unless told not to.
    const embedded = fontUrls.filter(
      url => !url.endsWith('?no-inline') && statSync(join(appRoot, 'node_modules', url)).size < 4096
    );
    expect(embedded).toEqual([]);
  });

  it('loads the font declarations with the app styles', () => {
    const indexCss = readFileSync(join(appRoot, 'src/index.css'), 'utf8');
    expect(indexCss).toMatch(/^@import '\.\/styles\/fonts\.css';/m);
  });

  it('saves the font of all working text with the app, for a cold offline start', () => {
    const config = readFileSync(join(appRoot, 'vite.config.ts'), 'utf8');
    const saved = [...config.matchAll(/'assets\/woff2\/([\w-]+)-\*\.woff2'/g)].map(
      match => match[1]
    );
    expect(saved).toEqual(['montserrat-latin-wght-normal']);
    expect(fontFiles.filter(file => file.endsWith(`/${saved[0]}.woff2`))).toHaveLength(1);
  });
});
