// MYK9-3254 step 1: the ONE answer to "what is outstanding on this show?".
//
// Two counts used to answer it. The header Show tools badge counted incidents plus open tasks
// (`computeShowDeskActionable`); the Show Desk strip counted class attention items plus pending
// signals. A secretary saw "2" in one place and "6" in another. This module folds both into one
// ordered list and one count; the sixth tab, the strip's slim link and the header all read it
// (steps 2 and 3), so they cannot disagree.
//
// Pure on purpose: callers pass what they read. A source that could not be read is `null`, never
// zero, and it makes the count a floor ("3+") or, when nothing reliable is known, "?".

import { getEntryListHref } from '@/components/entries/management/entryManagementViews';

import { namedWhenFolded } from './cockpit/attentionKinds';
import type { SecretaryCockpitAttention } from './cockpit/secretaryCockpitTypes';
import type { DrawDue } from './showDrawDue';
import { getShowToolHref } from './showToolHref';

/** Needs Attention lists this item first, under its own heading. */
export const DRAW_DUE_ITEM_ID = 'random-draw-due';

export interface ShowAttentionInput {
  showId: string;
  /** The deduped class attention items and pending signals the cockpit already builds. */
  cockpitItems: readonly SecretaryCockpitAttention[];
  /** The cockpit's own items could not be built (schedule or entries unread). */
  cockpitUnread: boolean;
  /**
   * The cockpit's items were built, but a source behind them (held entries, the waitlist, refund
   * decisions) was not read, so known items stay listed and the count is a floor.
   */
  cockpitPartial?: boolean;
  /**
   * Items that do not depend on the schedule or entries (waitlist offers, refund decisions, held
   * entries). When the cockpit's own items cannot be built these still count, as a floor.
   */
  independentItems?: readonly SecretaryCockpitAttention[] | undefined;
  /** Reportable plus urgent incidents; `null` = the incidents read did not succeed. */
  incidentReportableCount: number | null;
  /** Open ("todo") tasks for this show; `null` = the read did not succeed. */
  tasksOpenCount: number | null;
  /**
   * MYK9-3285: publish blockers plus registry premium requirements, listed in their own groups on
   * the page but counted here so there is one number.
   */
  publishCount?: number | undefined;
  /** The publish or registry check has not answered, so the count is a floor. */
  publishUnread?: boolean | undefined;
  /** MYK9-3423: a random draw waiting to be run. */
  drawDue?: DrawDue | null | undefined;
  /** A draw show's draw could not be checked, so the count is a floor. */
  drawUnread?: boolean | undefined;
}

export interface ShowAttention {
  /**
   * Every outstanding item: incidents first, then blockers, then the rest in cockpit order. The
   * publish rows are not here (the page lists them in their own groups) but are in `count`.
   */
  items: readonly SecretaryCockpitAttention[];
  /** How many items are known. A floor when `incomplete`. */
  count: number;
  /** At least one source could not be read, so `count` is a floor. */
  incomplete: boolean;
  /** What the tab and header show: "5", "3+" (floor), or "?" (nothing reliable known). */
  countLabel: string;
  /** A reportable or urgent incident is waiting: the one thing that must stay loud. */
  urgentIncidents: number;
  /** Blockers among the items, which a folded strip names. */
  blockerCount: number;
}

function plural(count: number, one: string, many: string): string {
  return count === 1 ? one : many;
}

export function buildShowAttention(input: ShowAttentionInput): ShowAttention {
  const incidents = input.incidentReportableCount ?? 0;
  const tasks = input.tasksOpenCount ?? 0;
  const incomplete =
    input.cockpitUnread ||
    input.cockpitPartial === true ||
    input.incidentReportableCount === null ||
    input.tasksOpenCount === null ||
    input.publishUnread === true ||
    input.drawUnread === true;

  const extra: SecretaryCockpitAttention[] = [];
  if (incidents > 0) {
    const label = `${incidents} incident ${plural(incidents, 'report needs', 'reports need')} follow-up`;
    extra.push({
      id: 'incidents-follow-up',
      kind: 'blocker',
      label,
      reason: label,
      destinationName: 'Incident log',
      destination: { kind: 'href', href: getShowToolHref(input.showId, 'incident-log') },
    });
  }
  if (input.drawDue) {
    extra.push({
      id: DRAW_DUE_ITEM_ID,
      kind: 'blocker',
      ...input.drawDue,
      destinationName: 'Random draw',
      destination: { kind: 'href', href: getEntryListHref(input.showId, 'waitlist') },
    });
  }
  if (tasks > 0) {
    const label = `${tasks} open ${plural(tasks, 'task', 'tasks')}`;
    extra.push({
      id: 'tasks-open',
      kind: 'administrative',
      label,
      reason: label,
      destinationName: 'Tasks and notes',
      destination: { kind: 'href', href: getShowToolHref(input.showId, 'tasks-notes') },
    });
  }

  const cockpit = input.cockpitUnread ? (input.independentItems ?? []) : input.cockpitItems;
  const blockers = [...extra.filter(namedWhenFolded), ...cockpit.filter(namedWhenFolded)];
  const rest = [
    ...cockpit.filter(item => !namedWhenFolded(item)),
    ...extra.filter(item => !namedWhenFolded(item)),
  ];
  const items = [...blockers, ...rest];

  const count = items.length + (input.publishCount ?? 0);
  // Zero from an unread source is not "nothing waiting": say "?" rather than a calm "0".
  const countLabel = incomplete ? (count > 0 ? `${count}+` : '?') : String(count);

  return {
    items,
    count,
    incomplete,
    countLabel,
    urgentIncidents: incidents,
    blockerCount: blockers.length,
  };
}

/**
 * Each class's name for a row on the whole-show list. The same class often runs in more than one
 * trial (a weekend show), and two rows with the same name could not be told apart, so a repeated
 * name gets its trial in front.
 */
export function attentionClassNames<T extends { id: string; trialId: string }>(
  classes: readonly T[],
  labelOf: (cls: T) => string,
  trialLabelById: ReadonlyMap<string, string>
): Map<string, string> {
  const labels = classes.map(cls => ({ cls, label: labelOf(cls) }));
  const seen = new Map<string, number>();
  for (const { label } of labels) seen.set(label, (seen.get(label) ?? 0) + 1);
  return new Map(
    labels.map(({ cls, label }) => {
      const trial = trialLabelById.get(cls.trialId);
      return [cls.id, (seen.get(label) ?? 0) > 1 && trial ? `${trial} · ${label}` : label];
    })
  );
}
