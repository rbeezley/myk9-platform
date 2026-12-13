import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-3001: the demo show's AKC Interior Advanced class was seeded with
 * num_areas = 2 (its hide count), so Ringside's stopwatch showed two search
 * areas. Every AKC Advanced class is one search area (Interior Excellent is
 * two, Master three), so the seeded Advanced classes must carry num_areas 1.
 */

const repoRoot = resolve(__dirname, '../../../../..');
const read = (path: string) => readFileSync(join(repoRoot, path), 'utf8');

describe('seeded Advanced classes carry one search area', () => {
  it('seed-demo.sql: Interior Advanced is 2 hides in 1 area', () => {
    const seed = read('supabase/seed-demo.sql');
    const rows = seed.match(
      /'Interior Advanced', 'Advanced', 'Interior', NULL,\s*\n\s*30\.00, 'upcoming', 180, \d+, \d+,/g
    );
    expect(rows).not.toBeNull();
    for (const row of rows ?? []) {
      expect(row).toMatch(/180, 2, 1,$/);
    }
  });

  it('seed-load-fixture.sql: Advanced classes are 2 hides in 1 area', () => {
    const fixture = read('supabase/seed-load-fixture.sql');
    expect(fixture).toContain("30.00, 'upcoming', 180, 2, 1, false, 'single', true, c, 1");
    expect(fixture).not.toContain("30.00, 'upcoming', 180, 2, 2, false, 'single', true, c, 1");
  });
});
