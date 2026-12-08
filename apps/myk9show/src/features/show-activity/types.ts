/** MYK9-1948: one line of the Show activity timeline, as `show_activity_timeline` returns it. */
export const ACTIVITY_KINDS = [
  'status_change',
  'score_change',
  'results_released',
  'judge_signed_off',
  'registry_sent',
  'registry_withdrawn',
  'payment',
  'incident',
  'email',
  'show_closed',
  'show_reopened',
] as const;

export type ShowActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface ShowActivityRow {
  occurredAt: string;
  kind: ShowActivityKind;
  actorName: string | null;
  dogName: string | null;
  className: string | null;
  entryId: string | null;
  classId: string | null;
  trialId: string | null;
  detail: Record<string, unknown>;
}

/** How many lines the server returns at most (PostgREST's max_rows); a result this long may be cut off. */
export const SHOW_ACTIVITY_LIMIT = 1000;
