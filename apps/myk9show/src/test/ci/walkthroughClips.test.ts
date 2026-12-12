import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { localDbUrl } from '../e2e/walkthrough/clipDb';
import { dayLabel } from '../e2e/walkthrough/clips/pickDay';
import {
  assertAppUsesStack,
  assertSessionIsInDb,
  sessionIdFromStorageState,
} from '../e2e/walkthrough/localStackGuard';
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

    const serve = (html: string) =>
      vi.stubGlobal('fetch', async () => ({ text: async () => html }));
    const marker = (origin: string) => `<meta name="myk9-supabase-origin" content="${origin}" />`;
    const STACK = 'http://127.0.0.1:54321';

    it('refuses an app that is not served from this machine', async () => {
      await expect(assertAppUsesStack('https://myk9show.com', STACK)).rejects.toThrow(
        /this machine/
      );
    });

    it('refuses to run without the isolated stack URL, or with a hosted one', async () => {
      await expect(assertAppUsesStack('http://localhost:4173', undefined)).rejects.toThrow(
        /VITE_SUPABASE_URL/
      );
      await expect(
        assertAppUsesStack('http://localhost:4173', 'https://sojmvhhwsjxmfistvzbe.supabase.co')
      ).rejects.toThrow(/VITE_SUPABASE_URL/);
    });

    it('refuses a build that does not say which Supabase it was built for', async () => {
      serve('<html></html>');
      await expect(assertAppUsesStack('http://localhost:4173', STACK)).rejects.toThrow(
        /does not declare/
      );
    });

    it('refuses a build for another stack, local or hosted', async () => {
      serve(marker('http://127.0.0.1:54421'));
      await expect(assertAppUsesStack('http://localhost:4173', STACK)).rejects.toThrow(
        /not the approved stack/
      );
      serve(marker('https://sojmvhhwsjxmfistvzbe.supabase.co'));
      await expect(assertAppUsesStack('http://localhost:4173', STACK)).rejects.toThrow(
        /not the approved stack/
      );
    });

    it('accepts a build for the approved stack', async () => {
      serve(marker(STACK));
      await expect(assertAppUsesStack('http://localhost:4173', STACK)).resolves.toBeUndefined();
    });
  });
  describe('session proof', () => {
    const SID = '11111111-2222-3333-4444-555555555555';
    const token = (claims: object) =>
      `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.y`;
    const state = (name: string, value: string) => ({
      origins: [{ localStorage: [{ name, value }] }],
    });
    const signedIn = state(
      'sb-127-auth-token',
      JSON.stringify({ access_token: token({ session_id: SID }) })
    );

    it('reads the session id out of the stored access token', () => {
      expect(sessionIdFromStorageState(signedIn)).toBe(SID);
      expect(sessionIdFromStorageState(state('other', 'x'))).toBeUndefined();
      expect(sessionIdFromStorageState(state('sb-127-auth-token', 'not json'))).toBeUndefined();
    });

    it('passes only when the session exists in the recorder database', () => {
      expect(() => assertSessionIsInDb(signedIn, { scalar: () => '1' })).not.toThrow();
      expect(() => assertSessionIsInDb(signedIn, { scalar: () => '0' })).toThrow(
        /different database/
      );
      expect(() => assertSessionIsInDb(state('x', 'y'), { scalar: () => '1' })).toThrow(
        /no session/
      );
    });
  });
});
