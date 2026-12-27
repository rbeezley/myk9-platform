import { describe, expect, it } from 'vitest';
import { rankLauncherRows, type SearchableRow } from '@/features/command-menu/launcherModel';
import { buildShowToolsCatalogue } from '@/features/actions/showToolsCatalogue';
import { FORMER_SEARCH_TEXT } from '@/features/actions/showToolsFormerSearchText';

const catalogue = buildShowToolsCatalogue(
  'show-1',
  { showHome: true, shellMounted: true },
  { canOperateShow: true, showStarted: true, draw: { run: false } }
);
const rows: SearchableRow[] = catalogue.map(action => ({
  id: action.id,
  label: action.label,
  kind: 'action' as const,
  keywords: [...(action.aliases ?? []), ...(action.description ? [action.description] : [])],
}));
const firstFor = (query: string) => rankLauncherRows(rows, query)[0]?.id;

// MYK9-3660: wording the shorter menu retired must still open its own row first.
describe('retired Show tools wording', () => {
  it.each(
    Object.entries(FORMER_SEARCH_TEXT).flatMap(([id, texts]) => texts.map(text => [text, id]))
  )('"%s" opens %s first', (text, id) => {
    expect(firstFor(text)).toBe(id);
  });

  // Labels this change renamed.
  it.each([
    ['Judges', 'show-tool-judges'],
    ['Entry limits (judge limits)', 'show-tool-entry-limits'],
    ['Select classes', 'show-select-classes'],
  ])('the old name "%s" opens %s first', (label, id) => {
    expect(firstFor(label)).toBe(id);
  });
});
