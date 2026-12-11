import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { localDbUrl } from '../e2e/walkthrough/clipDb';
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
});
