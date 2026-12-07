/**
 * MYK9-2017: Show Desk's refused scores, worded for the secretary. A judge's device reported each
 * one after the server refused it; the list names the device, the dog, the class and every saved
 * score field, so the secretary can key it. The score fields are worded by `describeScoreFields`,
 * the same words the judge's own Scores not sent list uses.
 */
import {
  describeScoreFields,
  type ScoreDetailRow,
} from '@/features/at-show/scoresNotSent/unsentScoreDetails';

/** One row of `list_open_refused_scores`. */
export interface RefusedScoreRecord {
  id: string;
  entry_id: string;
  class_id: string;
  class_name: string | null;
  armband: string | null;
  dog_call_name: string | null;
  fields: unknown;
  reason: string | null;
  failure_kind: string | null;
  reporter_role: string | null;
  reporter_name: string | null;
  reported_at: string;
}

export interface RefusedScoreRow {
  id: string;
  entryId: string;
  classId: string;
  /** "101 Willow". */
  dogLabel: string;
  className: string | null;
  scoreRows: ScoreDetailRow[];
  scoreReason: string | null;
  /** Why it was refused, in the judge's words, as the device showed it. */
  why: string | null;
  reportedAt: string;
}

export interface RefusedScoreGroup {
  /** "2 scores from Pat Donovan's device were refused". */
  heading: string;
  rows: RefusedScoreRow[];
}

/** Whose device, as the heading says it. A device's name is the server's, never the device's. */
export function deviceOwner(record: Pick<RefusedScoreRecord, 'reporter_name' | 'reporter_role'>) {
  const name = record.reporter_name?.trim();
  if (name) return `${name}'s device`;
  if (record.reporter_role === 'admin') return "the ring admin code's device";
  return "a judge's device";
}

export function refusedHeading(count: number, owner: string): string {
  return `${count} ${count === 1 ? 'score' : 'scores'} from ${owner} ${count === 1 ? 'was' : 'were'} refused`;
}

function asFields(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function toRefusedScoreRow(
  record: RefusedScoreRecord,
  isNationals: boolean
): RefusedScoreRow {
  const { scoreRows, scoreReason } = describeScoreFields(asFields(record.fields), isNationals);
  const dogLabel = [record.armband, record.dog_call_name].filter(Boolean).join(' ') || 'A dog';
  return {
    id: record.id,
    entryId: record.entry_id,
    classId: record.class_id,
    dogLabel,
    className: record.class_name,
    scoreRows,
    scoreReason,
    why: record.reason?.trim() || null,
    reportedAt: record.reported_at,
  };
}

/** Grouped by device, oldest report first in each group, groups in order of their first report. */
export function groupRefusedScores(
  records: readonly RefusedScoreRecord[],
  isNationals: boolean
): RefusedScoreGroup[] {
  const sorted = [...records].sort((a, b) => a.reported_at.localeCompare(b.reported_at));
  const groups = new Map<string, RefusedScoreRow[]>();
  for (const record of sorted) {
    const owner = deviceOwner(record);
    const rows = groups.get(owner) ?? [];
    rows.push(toRefusedScoreRow(record, isNationals));
    groups.set(owner, rows);
  }
  return [...groups.entries()].map(([owner, rows]) => ({
    heading: refusedHeading(rows.length, owner),
    rows,
  }));
}
