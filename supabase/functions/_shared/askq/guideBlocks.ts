import type { AskQGuideAsset } from './documentContext.ts';

// MYK9-2574: the model picks guide blocks by id and the server prints them, so a user sees guide
// text and nothing else without asking the model to copy text exactly. The split is
// deterministic: the prompt tags and the lookup both read this module.

export interface GuideBlock {
  /** `<guide id>#<n>`, n counting from 1 in reading order. */
  id: string;
  guideId: string;
  /** The nearest heading above the block, without its `#` marks. */
  heading: string;
  /** Plain text shown to the user: markdown syntax removed, list structure kept. */
  display: string;
  /** First and last guide content line (0-based, inclusive) the block covers. */
  startLine: number;
  endLine: number;
  /** A table body row: the prompt tags it inline, since a tag line would split the table. */
  tableRow: boolean;
}

const IMAGE_RE = /!\[[^\]]*\]\([^)]*\)/g;
const IMAGE_LINE_RE = /^\s*!\[[^\]]*\]\([^)]*\)\s*$/;
const WATCH_LINE_RE = /^\s*>\s*\*\*Watch[^*]*\*\*/;
const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/;
const RULE_RE = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/;
const LIST_ITEM_RE = /^(\s*)([-*+]|\d{1,3}[.)])\s+(.*)$/;
const TASK_LABEL_RE = /^\*\*[^*]{2,80}:\*\*/;
const TABLE_SEPARATOR_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

// Single-delimiter emphasis only where it wraps text at word boundaries, so snake_case survives.
const EMPHASIS_UNDERSCORE_RE = /(^|[^\w])_([^_\s](?:[^_]*[^_\s])?)_(?=$|[^\w])/g;
const EMPHASIS_ASTERISK_RE = /(^|[^\w*])\*([^*\s](?:[^*]*[^*\s])?)\*(?=$|[^\w*])/g;

function cleanInline(text: string): string {
  return text
    .replace(IMAGE_RE, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__|`)/g, '')
    .replace(EMPHASIS_UNDERSCORE_RE, '$1$2')
    .replace(EMPHASIS_ASTERISK_RE, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitTableCells(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
}

function tableRowDisplay(headers: string[], cells: string[]): string {
  return cells
    .map((cell, i) => ({ header: cleanInline(headers[i] ?? ''), cell: cleanInline(cell) }))
    .filter(pair => pair.cell)
    .map(pair => (pair.header ? `${pair.header}: ${pair.cell}` : pair.cell))
    .join(' · ');
}

/**
 * List lines keep their marker and indent; a wrapped line joins the item above it. A paragraph
 * after a blank line keeps its own indent and a blank line before it, so it stays attached to the
 * item it indents under (often the parent) rather than the last nested bullet.
 */
function listDisplay(lines: string[]): string {
  const out: string[] = [];
  let sawBlank = false;
  for (const line of lines) {
    if (!line.trim()) {
      sawBlank = true;
      continue;
    }
    const item = LIST_ITEM_RE.exec(line);
    if (item) {
      out.push(`${item[1]}${item[2]} ${cleanInline(item[3])}`);
    } else if (sawBlank && out.length > 0) {
      out.push('', `${/^\s*/.exec(line)![0]}${cleanInline(line)}`);
    } else if (out.length > 0) {
      out[out.length - 1] = `${out[out.length - 1]} ${cleanInline(line)}`;
    }
    sawBlank = false;
  }
  return out.join('\n');
}

/**
 * MYK9-2823: a bulleted list is one block per top-level item (with its own sub-items), so picking
 * the item that answers a question does not print its neighbours. A numbered list stays whole:
 * its steps are one procedure and read wrong apart.
 */
function listItemRanges(lines: string[], start: number, end: number): Array<[number, number]> {
  const first = LIST_ITEM_RE.exec(lines[start])!;
  if (/^\d/.test(first[2])) return [[start, end]];
  const starts: number[] = [];
  for (let n = start; n <= end; n++) {
    const item = LIST_ITEM_RE.exec(lines[n]);
    if (item && item[1].length === first[1].length && !/^\d/.test(item[2])) starts.push(n);
  }
  // Only a list of labelled tasks ("- **Do this:** ...") is independent items. A policy or
  // checklist list (refund exceptions, onboarding steps) is one answer and must print whole.
  const labelled = starts.every(n => TASK_LABEL_RE.test(LIST_ITEM_RE.exec(lines[n])![3]));
  if (!labelled || starts.length < 2) return [[start, end]];
  return starts.map((from, k): [number, number] => [from, (starts[k + 1] ?? end + 1) - 1]);
}

function proseDisplay(lines: string[]): string {
  return cleanInline(lines.map(line => line.replace(/^\s*>\s?/, '')).join(' '));
}

/** Splits one guide into blocks. See the plan for the rules; nothing here reads the model. */
export function splitGuideIntoBlocks(guide: AskQGuideAsset): GuideBlock[] {
  const lines = guide.content.replace(/\r\n?/g, '\n').split('\n');
  const blocks: GuideBlock[] = [];
  let heading = '';

  const push = (start: number, end: number, display: string, tableRow = false) => {
    if (!display) return;
    blocks.push({
      id: `${guide.id}#${blocks.length + 1}`,
      guideId: guide.id,
      heading,
      display,
      startLine: start,
      endLine: end,
      tableRow,
    });
  };

  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    const headingMatch = HEADING_RE.exec(line);
    if (
      !line.trim() ||
      RULE_RE.test(line) ||
      IMAGE_LINE_RE.test(line) ||
      WATCH_LINE_RE.test(line)
    ) {
      i++;
    } else if (headingMatch) {
      heading = cleanInline(headingMatch[2]);
      i++;
    } else if (line.trimStart().startsWith('|') && TABLE_SEPARATOR_RE.test(lines[i + 1] ?? '')) {
      const headers = splitTableCells(line);
      i += 2;
      while (i < lines.length && lines[i].trimStart().startsWith('|')) {
        push(i, i, tableRowDisplay(headers, splitTableCells(lines[i])), true);
        i++;
      }
    } else if (LIST_ITEM_RE.test(line)) {
      const start = i;
      let end = i;
      i++;
      while (i < lines.length) {
        const next = lines[i];
        if (!next.trim()) {
          // A blank line stays inside the list only when the next line is another item or an
          // indented continuation; an image or flush paragraph ends it.
          const after = lines[i + 1] ?? '';
          if (LIST_ITEM_RE.test(after) || (after.trim() && /^\s+\S/.test(after))) {
            i++;
            continue;
          }
          break;
        }
        if (
          IMAGE_LINE_RE.test(next) ||
          WATCH_LINE_RE.test(next) ||
          HEADING_RE.test(next) ||
          RULE_RE.test(next)
        ) {
          break;
        }
        end = i;
        i++;
      }
      for (const [from, to] of listItemRanges(lines, start, end)) {
        const body = lines.slice(from, to + 1).filter(l => !IMAGE_LINE_RE.test(l));
        push(from, to, listDisplay(body));
      }
    } else {
      const start = i;
      const quote = line.trimStart().startsWith('>');
      const body: string[] = [];
      while (i < lines.length) {
        const next = lines[i];
        const isQuoteLine = next.trimStart().startsWith('>');
        if (
          !next.trim() ||
          IMAGE_LINE_RE.test(next) ||
          WATCH_LINE_RE.test(next) ||
          HEADING_RE.test(next) ||
          RULE_RE.test(next) ||
          isQuoteLine !== quote ||
          (i > start && LIST_ITEM_RE.test(next)) ||
          (i > start && next.trimStart().startsWith('|'))
        ) {
          break;
        }
        body.push(next);
        i++;
      }
      push(start, i - 1, proseDisplay(body));
    }
  }
  return joinLabels(guide.id, blocks);
}

/**
 * A single line ending in ":" (a label such as "Step 4 — Receipt:" or "Steps:") belongs to what it
 * introduces, so it joins the block after it, even across a screenshot. Ids are numbered after.
 */
function joinLabels(guideId: string, blocks: GuideBlock[]): GuideBlock[] {
  const joined: GuideBlock[] = [];
  for (let i = blocks.length - 1; i >= 0; i--) {
    const block = blocks[i];
    const next = joined[0];
    const isLabel = !block.display.includes('\n') && block.display.endsWith(':');
    if (isLabel && next && !block.tableRow && !next.tableRow) {
      joined[0] = {
        ...block,
        display: `${block.display}\n${next.display}`,
        endLine: next.endLine,
      };
    } else {
      joined.unshift(block);
    }
  }
  return joined.map((block, index) => ({ ...block, id: `${guideId}#${index + 1}` }));
}

const blockCache = new WeakMap<AskQGuideAsset, GuideBlock[]>();

/** Computed once per guide asset (once per cold start for `ASKQ_GUIDES`). */
export function getGuideBlocks(guide: AskQGuideAsset): GuideBlock[] {
  let blocks = blockCache.get(guide);
  if (!blocks) {
    blocks = splitGuideIntoBlocks(guide);
    blockCache.set(guide, blocks);
  }
  return blocks;
}

/** Block ids of only the guides given; an id from any other guide is unknown to the caller. */
export function indexBlocks(
  guides: AskQGuideAsset[]
): Map<string, { guide: AskQGuideAsset; block: GuideBlock }> {
  const index = new Map<string, { guide: AskQGuideAsset; block: GuideBlock }>();
  for (const guide of guides) {
    for (const block of getGuideBlocks(guide)) index.set(block.id, { guide, block });
  }
  return index;
}

/** The guide as the model sees it: its markdown with a `[<block id>]` tag before every block. */
export function renderTaggedGuide(guide: AskQGuideAsset): string {
  const lines = guide.content.replace(/\r\n?/g, '\n').split('\n');
  const tagBefore = new Map<number, GuideBlock>();
  for (const block of getGuideBlocks(guide)) tagBefore.set(block.startLine, block);
  const out: string[] = [];
  lines.forEach((line, index) => {
    const block = tagBefore.get(index);
    if (!block) out.push(line);
    else if (block.tableRow) out.push(`[${block.id}] ${line}`);
    else out.push(`[${block.id}]`, line);
  });
  return out.join('\n');
}
