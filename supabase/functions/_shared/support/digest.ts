import { findQuestionBankEntry, NEW_QUESTION_TAG } from './questionBank.ts';

/** Fallback when the question bank names no target artifact for an entry, or the question is new. */
export const NEW_ARTIFACT_LABEL = 'New guide section or KB article';

export const DIGEST_MAX_ROWS = 15;

export interface DigestTicket {
  subject: string;
  questionTag: string;
}

export interface DigestMiss {
  question: string;
  route: string | null;
}

export interface DigestRow {
  question: string;
  count: number;
  /** What this question should become. */
  artifact: string;
  /** Where it came from: tickets, AskQ, or both. */
  sources: ('ticket' | 'askq')[];
  /** The page AskQ users were most often on, when AskQ saw it. */
  route: string | null;
}

export interface SupportDigest {
  rows: DigestRow[];
  /** Rows cut by DIGEST_MAX_ROWS. */
  omitted: number;
  ticketCount: number;
  missCount: number;
}

/** One key for "How do I add a dog?" typed two ways. */
export function normalizeQuestion(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .replace(/[\s?!.]+$/g, '')
    .trim();
}

interface Group {
  question: string;
  count: number;
  artifact: string;
  sources: Set<'ticket' | 'askq'>;
  routes: Map<string, number>;
}

function bump(
  groups: Map<string, Group>,
  key: string,
  seed: Omit<Group, 'count' | 'sources' | 'routes'>,
  source: 'ticket' | 'askq',
  route: string | null
) {
  let group = groups.get(key);
  if (!group) {
    group = { ...seed, count: 0, sources: new Set(), routes: new Map() };
    groups.set(key, group);
  }
  group.count += 1;
  group.sources.add(source);
  if (route) group.routes.set(route, (group.routes.get(route) ?? 0) + 1);
}

function topRoute(routes: Map<string, number>): string | null {
  let best: string | null = null;
  let bestCount = 0;
  for (const [route, count] of routes) {
    if (count > bestCount || (count === bestCount && best !== null && route < best)) {
      best = route;
      bestCount = count;
    }
  }
  return best;
}

/**
 * Counts the week's questions. Tickets tagged with a bank entry group under that entry; tickets
 * tagged 'new' and AskQ misses group by their normalized text. Untagged tickets are not counted:
 * the owner has not said what they asked yet.
 */
export function buildSupportDigest(
  tickets: readonly DigestTicket[],
  misses: readonly DigestMiss[]
): SupportDigest {
  const groups = new Map<string, Group>();
  let ticketCount = 0;

  for (const ticket of tickets) {
    if (ticket.questionTag === NEW_QUESTION_TAG) {
      ticketCount += 1;
      bump(
        groups,
        `text:${normalizeQuestion(ticket.subject)}`,
        { question: ticket.subject.trim(), artifact: NEW_ARTIFACT_LABEL },
        'ticket',
        null
      );
      continue;
    }
    const entry = findQuestionBankEntry(ticket.questionTag);
    if (!entry) continue;
    ticketCount += 1;
    bump(
      groups,
      `bank:${entry.id}`,
      {
        question: `${entry.id}: ${entry.question}`,
        artifact: entry.targetArtifact || NEW_ARTIFACT_LABEL,
      },
      'ticket',
      null
    );
  }

  for (const miss of misses) {
    bump(
      groups,
      `text:${normalizeQuestion(miss.question)}`,
      { question: miss.question.trim(), artifact: NEW_ARTIFACT_LABEL },
      'askq',
      miss.route
    );
  }

  const all = [...groups.values()]
    .sort((a, b) => b.count - a.count || a.question.localeCompare(b.question))
    .map((group): DigestRow => ({
      question: group.question,
      count: group.count,
      artifact: group.artifact,
      sources: [...group.sources].sort(),
      route: topRoute(group.routes),
    }));

  return {
    rows: all.slice(0, DIGEST_MAX_ROWS),
    omitted: Math.max(0, all.length - DIGEST_MAX_ROWS),
    ticketCount,
    missCount: misses.length,
  };
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function buildDigestSubject(digest: SupportDigest, weekLabel: string): string {
  return digest.rows.length === 0
    ? `Support digest, week of ${weekLabel}: no unanswered questions`
    : `Support digest, week of ${weekLabel}: ${digest.rows.length} unanswered question${digest.rows.length === 1 ? '' : 's'}`;
}

export function buildDigestHtml(
  digest: SupportDigest,
  weekLabel: string,
  inboxUrl: string
): string {
  if (digest.rows.length === 0) {
    return `<p>Support digest, week of ${escapeHtml(weekLabel)}: no unanswered questions this week.</p>`;
  }
  const sourceLabel = (row: DigestRow) =>
    row.sources.map(s => (s === 'ticket' ? 'Ticket' : 'AskQ')).join(' + ');
  const rows = digest.rows
    .map(
      row =>
        `<tr><td style="padding:4px 8px">${escapeHtml(row.question)}${
          row.route ? `<br><small>Most often on ${escapeHtml(row.route)}</small>` : ''
        }</td><td style="padding:4px 8px;text-align:right">${row.count}</td><td style="padding:4px 8px">${escapeHtml(row.artifact)}</td><td style="padding:4px 8px">${sourceLabel(row)}</td></tr>`
    )
    .join('');
  return `<p>Questions that came in without an answer, week of ${escapeHtml(weekLabel)}.</p>
<table style="border-collapse:collapse"><thead><tr><th align="left" style="padding:4px 8px">Question</th><th style="padding:4px 8px">Times asked</th><th align="left" style="padding:4px 8px">Should become</th><th align="left" style="padding:4px 8px">Source</th></tr></thead><tbody>${rows}</tbody></table>${
    digest.omitted > 0 ? `<p>${digest.omitted} more not shown.</p>` : ''
  }<p><a href="${escapeHtml(inboxUrl)}">Open the Support Inbox</a></p>`;
}
