/**
 * The launcher's pure rules (MYK9-2754): how the page's action groups are laid out in columns
 * before typing, how typed results are ranked, and where the left and right arrow keys go.
 * Kept free of React so each rule is unit-tested on its own.
 */

import { defaultFilter } from 'cmdk';

/** The most columns the browse view uses: one per show group at most. */
export const MAX_LAUNCHER_COLUMNS = 3;

/** Data rows (dogs, people, shows, clubs) a typed search lists at most. */
export const MAX_DATA_RESULTS = 5;

/** The group every page shares, drawn as its own bar under the columns rather than a column. */
export const CREATE_GROUP_ID = 'create';

/**
 * The show's Close block (MYK9-3055): drawn apart from the routine groups so closing the show is
 * never read as one more show-day tool.
 */
export const CLOSE_GROUP_ID = 'tools-close';

/** The viewer's own My Tools (MYK9-3255): a strip across the top, above the columns. */
export const MY_TOOLS_GROUP_ID = 'my-tools';

export interface LauncherLayout<G> {
  /** Browse columns, left to right; each holds one or more whole groups in their order. */
  columns: G[][];
  /** The Create new group, when the viewer has one. */
  create: G | null;
  /** The Close the show block, when the viewer may close this show. */
  close: G | null;
  /** My Tools, when the viewer starred tools this show offers. */
  pinned: G | null;
}

/**
 * Columns follow the content: one column per group up to three, so a page with a few short groups
 * sits side by side and a page with one short group gets a single narrow column. More groups than
 * that (a show's six tool groups) share the three columns in their order, each column taking whole
 * groups; the next group starts a new column when adding it would overshoot a third of the rows
 * by more than half its own size (MYK9-3120), so the columns come out near equal.
 */
export function launcherLayout<G extends { id: string }>(
  groups: readonly G[],
  rowCount: (group: G) => number
): LauncherLayout<G> {
  const create = groups.find(group => group.id === CREATE_GROUP_ID) ?? null;
  const close = groups.find(group => group.id === CLOSE_GROUP_ID) ?? null;
  const pinned = groups.find(group => group.id === MY_TOOLS_GROUP_ID) ?? null;
  const apart = new Set([CREATE_GROUP_ID, CLOSE_GROUP_ID, MY_TOOLS_GROUP_ID]);
  const content = groups.filter(group => !apart.has(group.id));
  if (content.length <= MAX_LAUNCHER_COLUMNS) {
    return { columns: content.map(group => [group]), create, close, pinned };
  }

  // A heading counts as a row: it takes about the same height.
  const size = (group: G) => rowCount(group) + 1;
  const target = content.reduce((sum, group) => sum + size(group), 0) / MAX_LAUNCHER_COLUMNS;
  const columns: G[][] = [];
  let current: G[] = [];
  let rows = 0;
  content.forEach((group, index) => {
    const groupsLeft = content.length - index;
    const columnsLeft = MAX_LAUNCHER_COLUMNS - columns.length - 1;
    const startNew =
      current.length > 0 &&
      columnsLeft > 0 &&
      (rows + size(group) / 2 > target || groupsLeft <= columnsLeft);
    if (startNew) {
      columns.push(current);
      current = [];
      rows = 0;
    }
    current.push(group);
    rows += size(group);
  });
  columns.push(current);
  return { columns, create, close, pinned };
}

export type LauncherRowKind = 'action' | 'navigation' | 'data';

export interface SearchableRow {
  id: string;
  label: string;
  /** Search-only words: aliases, a second line, a record's other names. Never ranked above the label. */
  keywords: readonly string[];
  kind: LauncherRowKind;
}

/** Actions first, then places, then records (dogs, people, shows, clubs). */
const KIND_ORDER: Readonly<Record<LauncherRowKind, number>> = {
  action: 0,
  navigation: 1,
  data: 2,
};

/**
 * A row's match: tier 0 the label holds the query, 1 an alias is the query, 2 every word of the
 * query matches a word of the label, 3 a word of the label or an alias.
 */
export interface LauncherMatch {
  /**
   * The label starts with the query ("s" and "Select classes", "self ch" and "Self check-in").
   * Ranks above every loose match, whatever its kind (MYK9-2764).
   */
  prefix: boolean;
  tier: 0 | 1 | 2 | 3;
  /** Ranks within a tier; higher first. For tier 0 it comes from the label alone. */
  score: number;
}

/**
 * Words that never narrow a search: small words, and the verbs a secretary puts in front of the
 * thing she wants ("add judge", "set entry fees"). Skipped unless the query is only these. Verbs
 * that name a different job (delete, submit, record, change) are not here.
 */
const FILLER_WORDS: ReadonlySet<string> = new Set(
  'a an and as the to of my for add edit enter manage open print set update view'.split(' ')
);

/** Spaces and punctuation removed: "Self check-in" and "selfcheckin" read the same. */
const squash = (text: string): string => text.toLowerCase().replace(/[^a-z0-9]+/g, '');

/** A plural's singular, near enough for search ("entries", "scratches", "trials"). */
function singular(word: string): string {
  if (word.endsWith('ies')) return `${word.slice(0, -3)}y`;
  if (/(ch|sh|ss|x)es$/.test(word)) return word.slice(0, -2);
  return word.length > 2 && /[^s]s$/.test(word) ? word.slice(0, -1) : word;
}

/** A text's words: a hyphenated or apostrophed one counts in its parts and run together. */
function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .split(/\s+/)
    .flatMap(chunk => {
      const parts = chunk.split(/[^a-z0-9]+/).filter(Boolean);
      return parts.length > 1 ? [...parts, parts.join('')] : parts;
    })
    .flatMap(word => [word, singular(word)]);
}

/**
 * How one typed word matches a row's words: 2 it (or its singular) starts one, 1 its letters (four
 * or more) run in order inside one word that starts with the same letter ("pymt" and "payment"),
 * 0 not at all.
 * Letters are never gathered across words, so "catalog" does not find "Financial report ...
 * outstanding".
 */
function wordMatch(typed: string, words: readonly string[]): 0 | 1 | 2 {
  // A two-letter singular is too little to go on: "dos" is not every word starting "do".
  const stem = singular(typed);
  const forms = stem.length >= 3 ? [typed, stem] : [typed];
  if (forms.some(form => words.some(word => word.startsWith(form)))) return 2;
  if (typed.length < 4) return 0;
  const loose = words.some(word => {
    if (word[0] !== typed[0]) return false;
    let at = 0;
    for (const letter of word) if (letter === typed[at]) at += 1;
    return at === typed.length;
  });
  return loose ? 1 : 0;
}

/**
 * A typed chunk against a row's words, its punctuation dropped ("judge's"). A hyphenated chunk that
 * matches nothing as one word may match by its parts ("judge-codes"), unless a part is a lone
 * letter ("e-mail" must not find "entry" and "mail-in").
 */
function chunkMatch(chunk: string, words: readonly string[]): 0 | 1 | 2 {
  const joined = wordMatch(squash(chunk), words);
  const parts = chunk.split('-').map(squash).filter(Boolean);
  if (joined > 0 || parts.length < 2 || parts.some(part => part.length < 2)) return joined;
  return parts.every(part => wordMatch(part, words) > 0) ? 1 : 0;
}

/**
 * The loose match of a whole query, 0 none: either it opens a text once spacing and punctuation are
 * ignored ("wait list", "to dos"), or every word of it matches a word of the texts.
 */
function looseScore(query: string, texts: readonly string[]): number {
  const run = squash(query);
  const runs = [run, singular(run)].filter(form => form.length >= 4);
  if (texts.some(text => runs.some(form => squash(text).startsWith(form)))) return 1;
  const typed = query.split(/\s+/).filter(chunk => squash(chunk) !== '');
  const meaningful = typed.filter(chunk => !FILLER_WORDS.has(squash(chunk)));
  const terms = meaningful.length > 0 ? meaningful : typed;
  if (terms.length === 0) return 0;
  const words = texts.flatMap(wordsOf);
  let total = 0;
  for (const term of terms) {
    const match = chunkMatch(term, words);
    if (match === 0) return 0;
    total += match;
  }
  return total / (2 * terms.length);
}

/**
 * How a row matches the query, null: no match. Three fixed tiers, never blended: a label that holds
 * the query as written; then an alias that is the query exactly; then loose matches, the label's
 * before an alias's, where every word typed must match a word of the row, in any order ("entry
 * payment" finds "Open Entry Forms, payment due"). So a literal title always outranks an alias,
 * and an alias outranks a loose match. Records keep the stricter label rule (3: the label starts
 * with the query; 2: the label holds it), so a short query does not list every dog whose name
 * holds its letters.
 */
export function launcherMatch(row: SearchableRow, query: string): LauncherMatch | null {
  const term = query.trim().toLowerCase();
  if (!term) return null;
  const label = row.label.toLowerCase();
  const prefix = label.startsWith(term);
  if (row.kind !== 'data') {
    // The label as written, then an alias the query names exactly, then word by word (MYK9-3316):
    // "cap" finds Entry limits through its alias before anything a looser match turns up.
    if (label.includes(term)) return { prefix, tier: 0, score: defaultFilter(row.label, term) };
    if (row.keywords.some(word => word.trim().toLowerCase() === term)) {
      return { prefix: false, tier: 1, score: 1 };
    }
    const labelScore = looseScore(term, [row.label]);
    if (labelScore > 0) return { prefix, tier: 2, score: labelScore };
    const aliasScore = looseScore(term, [row.label, ...row.keywords]);
    return aliasScore > 0 ? { prefix: false, tier: 3, score: aliasScore } : null;
  }
  if (prefix) return { prefix, tier: 0, score: 3 };
  if (label.includes(term)) return { prefix, tier: 0, score: 2 };
  const haystack = [label, ...row.keywords.map(word => word.toLowerCase())].join(' ');
  return haystack.includes(term) ? { prefix, tier: 1, score: 1 } : null;
}

/**
 * The order typed results rank in. Rows whose label starts with the query come first, whatever
 * their kind (MYK9-2764: typing "s" puts Select classes, Self check-in and Shows above every row
 * that merely holds an s). Then actions above places above records; within each kind, label
 * matches before alias-only matches, each tier ordered by score and then by its own order.
 * Records are capped at `maxData`; actions and places are never cut.
 */
export function rankLauncherRows<T extends SearchableRow>(
  rows: readonly T[],
  query: string,
  maxData: number = MAX_DATA_RESULTS
): T[] {
  const scored = rows.flatMap((row, index) => {
    const match = launcherMatch(row, query);
    return match === null ? [] : [{ row, index, ...match }];
  });
  scored.sort(
    (a, b) =>
      Number(b.prefix) - Number(a.prefix) ||
      KIND_ORDER[a.row.kind] - KIND_ORDER[b.row.kind] ||
      a.tier - b.tier ||
      b.score - a.score ||
      a.index - b.index
  );
  let dataRows = 0;
  return scored
    .filter(({ row }) => row.kind !== 'data' || ++dataRows <= maxData)
    .map(({ row }) => row);
}

/**
 * Typed results keep their headings (MYK9-2764), so a show's own "Close the show" is never read as
 * a global row. Rows come ranked and in bands (`bandOf`: prefix matches first); within a band each
 * group appears where its best row ranks and holds its rows in ranked order, so a group's loose
 * matches never sit above another group's prefix match. A group that recurs in a later band repeats
 * its heading, under the id `<group id>-<band>`.
 */
export function groupRankedRows<T, G extends { id: string }>(
  rows: readonly T[],
  groupOf: (row: T) => G,
  bandOf: (row: T) => number = () => 0
): { id: string; group: G; rows: T[] }[] {
  const byKey = new Map<string, { id: string; group: G; rows: T[] }>();
  const usedIds = new Set<string>();
  for (const row of rows) {
    const group = groupOf(row);
    const band = bandOf(row);
    const key = `${band}:${group.id}`;
    const entry = byKey.get(key);
    if (entry) {
      entry.rows.push(row);
      continue;
    }
    const id = usedIds.has(group.id) ? `${group.id}-${band}` : group.id;
    usedIds.add(group.id);
    byKey.set(key, { id, group, rows: [row] });
  }
  return [...byKey.values()];
}

/**
 * Where Left or Right moves the selection in the browse view. Across columns it keeps the row's
 * position (or the nearest row a shorter column has), skipping empty columns; along the Create new
 * bar, and along the My Tools strip, it steps to the next item. Undefined: nowhere to go, so the key
 * does nothing.
 */
export function launcherArrowTarget(
  columns: readonly (readonly string[])[],
  createRow: readonly string[],
  current: string,
  direction: -1 | 1,
  pinnedRow: readonly string[] = []
): string | undefined {
  for (const strip of [createRow, pinnedRow]) {
    const at = strip.indexOf(current);
    if (at >= 0) return strip[at + direction];
  }

  const column = columns.findIndex(values => values.includes(current));
  if (column < 0) return undefined;
  const row = columns[column]?.indexOf(current) ?? 0;
  for (let next = column + direction; next >= 0 && next < columns.length; next += direction) {
    const target = columns[next] ?? [];
    if (target.length > 0) return target[Math.min(row, target.length - 1)];
  }
  return undefined;
}
