// @vitest-environment node
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * MYK9-2630 (Rule 1 of `docs/plan-one-rule-one-place.md`): which dogs are running and in what
 * order is decided in ONE file, `supabase/functions/_shared/runOrder.ts`. Every surface below used
 * to spell its own status list, and each copy drifted into a bug (MYK9-2376, 2387, 2388, 2389,
 * 2391, 2412, 2453). This guard fails when a status list literal (a `Set` or array holding two or
 * more entry, check-in or result status words) appears in one of them again.
 *
 * To fix a failure: import the set or the rule from `runOrder.ts`. A new surface that lists running
 * dogs joins `RUN_ORDER_SURFACES`.
 */
const REPO = resolve(__dirname, '../../../../..');

const RUN_ORDER_SURFACES = [
  'packages/ringside/src/pages/EntryList/runQueue.ts',
  'apps/myk9show/src/features/_shared/entryAccounting.ts',
  'apps/myk9show/src/features/show-map/cockpit/cockpitClassEntries.ts',
  'apps/myk9show/src/features/dogs/identity/heldEntry.ts',
  'apps/myk9show/src/pages/secretary/ReportsPage/reportHeldEntries.ts',
  'apps/myk9show/src/lib/reports/reportUtils.ts',
  'apps/myk9show/src/lib/reports/catalogFields.ts',
  'apps/myk9show/src/pages/TVDisplay/tvNextUp.ts',
  'apps/myk9show/src/pages/TVDisplay/TVClassCard.tsx',
  'apps/myk9show/src/pages/TVDisplay/TVMobileClassCard.tsx',
  'supabase/functions/_shared/trialPacket/renderer/sheetEntryRule.ts',
  'supabase/functions/_shared/trialPacket/renderer/emergencyTrialPacket.ts',
  'supabase/functions/_shared/paperwork/printedSheet.ts',
  'supabase/functions/push-trigger-run-proximity/runProximity.ts',
  'supabase/functions/push-trigger-run-proximity/proximityQueue.ts',
] as const;

/** Entry lifecycle, check-in and result words that only a run-order rule groups together. */
const STATUS_WORDS = new Set([
  'withdrawn',
  'scratched',
  'absent',
  'pulled',
  'moved',
  'not_accepted',
  'rejected',
  'cancelled',
  'no-status',
  'checked-in',
  'at-gate',
  'come-to-gate',
  'conflict',
  'in-ring',
  'competing',
  'submitted',
  'pending',
  'draft',
  'paid',
  'confirmed',
  'scheduled',
  'pending-payment',
  'promotion-expired',
  'move-up-requested',
  'excused',
  'disqualified',
]);

/** Each `[ ... ]` span (no nesting) holding two or more quoted status words. */
function findStatusListLiterals(source: string): string[] {
  const found: string[] = [];
  for (const match of source.matchAll(/\[([^[\]]{0,800})\]/g)) {
    const words = [...(match[1] ?? '').matchAll(/['"`]([a-z_-]+)['"`]/g)]
      .map(word => word[1] ?? '')
      .filter(word => STATUS_WORDS.has(word));
    if (words.length >= 2) found.push(match[0].replace(/\s+/g, ' ').slice(0, 120));
  }
  return found;
}

describe('run-order status lists live only in runOrder.ts (MYK9-2630)', () => {
  it('catches a deliberate copy, as a Set or as an array', () => {
    expect(findStatusListLiterals("const X = new Set(['withdrawn', 'scratched']);")).toHaveLength(
      1
    );
    expect(
      findStatusListLiterals("const NOT_RUNNING: readonly S[] = [\n  'pending',\n  'pulled',\n];")
    ).toHaveLength(1);
    expect(findStatusListLiterals("if (status === 'withdrawn') return ['a', 'b'];")).toEqual([]);
  });

  it('finds the lists in runOrder.ts itself, so the detector is live', () => {
    const source = readFileSync(resolve(REPO, 'supabase/functions/_shared/runOrder.ts'), 'utf8');
    expect(findStatusListLiterals(source).length).toBeGreaterThanOrEqual(5);
  });

  it.each(RUN_ORDER_SURFACES)('%s spells no status list of its own', path => {
    const source = readFileSync(resolve(REPO, path), 'utf8');
    expect(findStatusListLiterals(source)).toEqual([]);
  });
});
