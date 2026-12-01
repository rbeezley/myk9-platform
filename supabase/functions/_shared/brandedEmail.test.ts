import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

import { describe, expect, it } from 'vitest';

import {
  brandedEmail,
  brandedEmailButton,
  brandedEmailCallout,
  brandedEmailNote,
  EMAIL_BRAND_COLOR,
  EMAIL_LOGO_URL,
} from './brandedEmail.ts';

const FUNCTIONS_DIR = resolve(__dirname, '..');
/** The second deploy tree: the Stripe card receipt sends from here. */
const APP_FUNCTIONS_DIR = resolve(__dirname, '../../../apps/myk9show/supabase/functions');

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sourceFiles(path);
    return path.endsWith('.ts') && !path.endsWith('.test.ts') ? [path] : [];
  });
}

/** The exhibitor confirmation email wears the club's own show style, not the platform frame. */
const OWN_FRAME_ALLOWED = ['send-confirmation-email/', '_shared/brandedEmail.ts'];

describe('brandedEmail (MYK9-2652)', () => {
  it('frames every email with the terracotta header, the logo and the wordmark', () => {
    const html = brandedEmail({ title: 'Entry received', body: '<p>Hi Pat,</p>' });

    expect(html).toContain(`background-color: ${EMAIL_BRAND_COLOR}; padding: 16px 24px;`);
    expect(html).toContain(`src="${EMAIL_LOGO_URL}"`);
    expect(html).toContain('alt=""');
    expect(html).toContain('>myK9Show</p>');
    expect(html).toContain('>Entry received</h1>');
    expect(html).toContain('<p>Hi Pat,</p>');
    expect(html).toContain(`&copy; ${new Date().getFullYear()} myK9Show. All rights reserved.`);
  });

  it('omits the heading when there is no title, and prints a footer note when given', () => {
    const html = brandedEmail({ body: '<p>x</p>', footerNote: 'Replies are handled in myK9Show.' });
    expect(html).not.toContain('<h1');
    expect(html).toContain('Replies are handled in myK9Show.</p>');
  });

  it('prints the copyright in the readable muted grey, not the 2.4:1 light grey', () => {
    const html = brandedEmail({ body: '<p>x</p>' });
    expect(html).toMatch(/<p style="color: #6b7280; font-size: 12px; margin: 0;">&copy;/);
    expect(html).not.toContain('#9ca3af');
  });

  it('paints buttons, callouts and notes in terracotta', () => {
    expect(brandedEmailButton('https://myk9show.com/x', 'Open')).toContain(
      `<a href="https://myk9show.com/x" style="background-color: ${EMAIL_BRAND_COLOR};`
    );
    expect(brandedEmailCallout('hi')).toContain(`border-left: 4px solid ${EMAIL_BRAND_COLOR}`);
    expect(brandedEmailNote('From the show secretary', 'Bring water')).toMatch(
      /From the show secretary<\/p><p[^>]*>Bring water<\/p>/
    );
  });

  it('is the only email frame: no other function builds its own <html> or uses the old blues', () => {
    const offenders = [FUNCTIONS_DIR, APP_FUNCTIONS_DIR].flatMap(root =>
      sourceFiles(root)
        .map(path => relative(root, path).replace(/\\/g, '/'))
        .filter(rel => !OWN_FRAME_ALLOWED.some(allowed => rel.startsWith(allowed)))
        .filter(rel => {
          const source = readFileSync(join(root, rel), 'utf8');
          return (
            /<!doctype html|<html[\s>]/i.test(source) ||
            /#(2563eb|1d4ed8|3b82f6|1e40af|1e3a5f|eff6ff|172033)\b/i.test(source)
          );
        })
    );

    expect(offenders).toEqual([]);
  });

  it('keeps the app-tree copy byte-identical', () => {
    expect(readFileSync(join(APP_FUNCTIONS_DIR, '_shared/brandedEmail.ts'), 'utf8')).toBe(
      readFileSync(join(FUNCTIONS_DIR, '_shared/brandedEmail.ts'), 'utf8')
    );
  });
});

describe('brandedEmail preview (MYK9-2654)', () => {
  it('puts a hidden, padded preheader first in the body', () => {
    const html = brandedEmail({ body: '<p>x</p>', preview: 'Juniper is accepted.' });
    const first = html.match(/<body[^>]*>\s*(<div[^>]*>)(.*?)<\/div>/s);

    expect(first?.[1]).toContain('display: none');
    expect(first?.[1]).toContain('mso-hide: all');
    expect(first?.[2]?.startsWith('Juniper is accepted.&#847;&zwnj;&nbsp;')).toBe(true);
    expect(html.indexOf('Juniper is accepted.')).toBeLessThan(html.indexOf('>myK9Show</p>'));
  });

  it('adds nothing when there is no preview', () => {
    const html = brandedEmail({ body: '<p>x</p>' });
    expect(html).not.toContain('display: none');
    expect(html).not.toContain('&#847;');
    expect(brandedEmail({ body: '<p>x</p>', preview: '' })).toBe(html);
  });
});
