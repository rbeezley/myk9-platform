import type { AskQGuideAsset } from './documentContext.ts';
import { indexBlocks } from './guideBlocks.ts';

export const SUPPORT_ANSWER_MARKER = 'SUPPORT_ANSWER';
export const SUPPORT_BLOCK_MARKER = 'SUPPORT_BLOCK';
export const SUPPORT_HANDOFF_MARKER = 'SUPPORT_HANDOFF';
export const MAX_BLOCKS = 6;

export interface VerifiedGuideQuote {
  id: string;
  title: string;
  audience: string;
  quote: string;
  /** Deep links read `content`; it carries the guide block text. */
  content: string;
}

/** Why a guide answer was refused: the model handed off, or none of its picks was a real block. */
export type SupportQuoteRefusal = 'handoff';

/** What the parser dropped or cut while still answering; logged, never shown to the user. */
export type SupportBlockNote = 'support_block_unknown' | 'support_block_truncated';

export type SupportBlockVerification =
  | {
      ok: true;
      answerText: string;
      guideSources: VerifiedGuideQuote[];
      notes: SupportBlockNote[];
    }
  | { ok: false; reason: SupportQuoteRefusal; notes: SupportBlockNote[] };

const DECORATION = '\\s*_`#>\\-';
const ANSWER_LINE_RE = new RegExp(`^[${DECORATION}]*${SUPPORT_ANSWER_MARKER}[\\s*_\`:]*(.*)$`);
const BLOCK_START_RE = new RegExp(`^[${DECORATION}]*${SUPPORT_BLOCK_MARKER}`);
const BLOCK_REST_RE = new RegExp(`^[${DECORATION}]*${SUPPORT_BLOCK_MARKER}[\\s*_\`:]*(.*)$`);

/** Every id on one pick line: `[a#1]`, `[a#1, a#2]`, `[a#1] [a#2]` or a bare `a#1`; trailing `.,;:)` dropped. */
function idsOnPickLine(line: string): string[] {
  const rest = BLOCK_REST_RE.exec(line.trim())?.[1] ?? '';
  return rest
    .split(/[\s,\[\]]+/)
    .map(token => token.replace(/[*_`]+/g, '').replace(/[.,;:)]+$/, ''))
    .filter(Boolean);
}

function formatAnswer(sources: VerifiedGuideQuote[]): string {
  const groups: VerifiedGuideQuote[][] = [];
  for (const source of sources) {
    const last = groups[groups.length - 1];
    if (last && last[0].id === source.id) last.push(source);
    else groups.push([source]);
  }
  return groups
    .map(g => [`From the ${g[0].title}:`, ...g.map(s => s.quote)].join('\n\n'))
    .join('\n\n');
}

/**
 * Reads a support answer: `SUPPORT_ANSWER`, then one `SUPPORT_BLOCK [<block id>]` line per pick.
 * Only blocks of the guides given (the role-scoped set the prompt showed) can be printed, so an
 * id from any other guide is unknown. Unknown ids and repeats are dropped, picks past MAX_BLOCKS
 * are cut, and no valid id is a handoff. Prose the model wrote is never printed.
 */
export function verifySupportAnswerBlocks(
  rawText: string,
  guides: AskQGuideAsset[]
): SupportBlockVerification {
  const lines = rawText.replace(/\r\n?/g, '\n').trim().split('\n');
  const first = ANSWER_LINE_RE.exec(lines[0] ?? '');
  if (!first) return { ok: false, reason: 'handoff', notes: [] };

  const proseLines: string[] = [first[1]];
  const pickLines: string[] = [];
  for (const line of lines.slice(1)) {
    (BLOCK_START_RE.test(line) ? pickLines : proseLines).push(line);
  }
  if (proseLines.some(l => l.includes(SUPPORT_HANDOFF_MARKER))) {
    return { ok: false, reason: 'handoff', notes: [] };
  }

  const index = indexBlocks(guides);
  const notes = new Set<SupportBlockNote>();
  const picked = new Set<string>();
  for (const line of pickLines) {
    const ids = idsOnPickLine(line);
    if (ids.length === 0) notes.add('support_block_unknown');
    for (const id of ids) {
      if (!index.has(id) || picked.has(id)) notes.add('support_block_unknown');
      else picked.add(id);
    }
  }
  let ids = [...picked];
  if (ids.length > MAX_BLOCKS) {
    ids = ids.slice(0, MAX_BLOCKS);
    notes.add('support_block_truncated');
  }
  const noteList = [...notes];
  if (ids.length === 0) return { ok: false, reason: 'handoff', notes: noteList };

  const guideSources = ids.map(id => {
    const { guide, block } = index.get(id)!;
    return {
      id: guide.id,
      title: guide.title,
      audience: guide.audience,
      quote: block.display,
      content: block.display,
    };
  });
  return { ok: true, answerText: formatAnswer(guideSources), guideSources, notes: noteList };
}
