import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localDbUrl } from '../e2e/walkthrough/clipDb';
import { dayLabel } from '../e2e/walkthrough/clips/pickDay';
import { assertAppUsesLocalStack } from '../e2e/walkthrough/localStackGuard';
import { APPROVE_ENTRIES_LINES } from '../e2e/walkthrough/clips/approveEntries.narration';
import { SET_UP_SHOW_LINES } from '../e2e/walkthrough/clips/setUpShow.narration';
import { SHOW_DAY_LINES } from '../e2e/walkthrough/clips/showDay.narration';

const DIR = join(__dirname, '..', 'e2e', 'walkthrough', 'clips');

const CLIP_FILES = [
  ['setUpShow', SET_UP_SHOW_LINES],
  ['approveEntries', APPROVE_ENTRIES_LINES],
  ['showDay', SHOW_DAY_LINES],
] as const;

describe('walkthrough clips (MYK9-2935)', () => {
  it.each(CLIP_FILES)('%s says exactly the lines its narration file holds', (file, lines) => {
    const source = readFileSync(join(DIR, `${file}.ts`), 'utf8');
    const used = [...source.matchAll(/c\.caption\('(\w+)'\)/g)].map(m => m[1]);
    expect(new Set(used)).toEqual(new Set(Object.keys(lines)));
  });

  it.each(CLIP_FILES)('%s has a caption and a step label on every line', (_file, lines) => {
    for (const line of Object.values(lines) as { text: string; step?: string }[]) {
      expect(line.text.length).toBeGreaterThan(0);
      expect(line.step).toBeTruthy();
    }
  });

  it('refuses a database that is not this machine', () => {
    expect(() => localDbUrl('postgresql://postgres@db.example.com:5432/postgres')).toThrow(
      /Refusing/
    );
    expect(() => localDbUrl(undefined)).toThrow(/not set/);
    expect(localDbUrl('postgresql://postgres:pw@127.0.0.1:54322/postgres')).toContain('127.0.0.1');
  });

  it('names days the way the calendar does', () => {
    expect(dayLabel(new Date(2027, 0, 23))).toBe('January 23rd, 2027');
    expect(dayLabel(new Date(2027, 0, 1))).toBe('January 1st, 2027');
    expect(dayLabel(new Date(2027, 0, 12))).toBe('January 12th, 2027');
    expect(dayLabel(new Date(2026, 11, 22))).toBe('December 22nd, 2026');
  });

  describe('the app the clips sign in to', () => {
    afterEach(() => {
      vi.unstubAllGlobals();
    });

    const serve = (files: Record<string, string>) =>
      vi.stubGlobal('fetch', async (url: string) => ({
        text: async () => files[new URL(url).pathname] ?? '',
      }));

    it('refuses an app that is not served from this machine', async () => {
      await expect(assertAppUsesLocalStack('https://myk9show.com')).rejects.toThrow(/this machine/);
    });

    it('refuses a build whose scripts name the production project', async () => {
      serve({
        '/': '<script type="module" src="/assets/index-a.js"></script>',
        '/assets/index-a.js': 'createClient("https://sojmvhhwsjxmfistvzbe.supabase.co")',
      });
      await expect(assertAppUsesLocalStack('http://localhost:4173')).rejects.toThrow(
        /production project/
      );
    });

    it('accepts a build against the local stack, and ignores the page CSP', async () => {
      serve({
        '/': '<meta content="https://sojmvhhwsjxmfistvzbe.supabase.co"><script src="/assets/index-a.js"></script>',
        '/assets/index-a.js': 'createClient("http://127.0.0.1:54321")',
      });
      await expect(assertAppUsesLocalStack('http://localhost:4173')).resolves.toBeUndefined();
    });
  });
});
