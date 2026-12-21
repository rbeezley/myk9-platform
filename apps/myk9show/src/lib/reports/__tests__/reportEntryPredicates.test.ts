import { describe, expect, it } from 'vitest';
import { reportRegistry } from '../reportRegistry';
import { REPORT_ROW_PREDICATES } from '../reportEntryPredicates';

/** Entry-driven reports that deliberately list any entry (no row predicate). */
const LISTS_ANY_ENTRY = [
  'akc-judge-report',
  'judges-certification',
  'trial-chairman-report',
  'trial-secretary-certification',
];
const OWN_PANEL = ['armband-labels', 'result-labels'];

describe('REPORT_ROW_PREDICATES (MYK9-3317)', () => {
  it('declares every entry-driven report, so none falls back to a hand-kept id set', () => {
    const entryDriven = reportRegistry
      .filter(r => r.enabled && !r.pdfOnly && !r.rendersWithoutEntries && !OWN_PANEL.includes(r.id))
      .map(r => r.id);
    const declared = [...Object.keys(REPORT_ROW_PREDICATES), ...LISTS_ANY_ENTRY];
    expect(entryDriven.sort()).toEqual(declared.sort());
  });
});
