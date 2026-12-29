import { getTrialTimezone, resolveConfiguredRegistryId } from '@/features/registries';

import { getAttentionActions, getDirectActionsForNode } from '../showMapActions';
import { owesResultsCloseout } from '../showMapStatus';
import { getShowMapNodeId } from '../showMapTree';
import { SHOW_MAP_WRAP_UP_STATUS } from '../showMapTypes';
import type { ShowDeskPendingSignal } from '../showDeskPendingSignals';
import { ACTION_ATTENTION_KIND, signalAttentionKind } from './attentionKinds';
import type { SecretaryCockpitEntryRow } from './secretaryCockpitTypes';
import type { ShowMapAction } from '../showMapActions';
import type {
  ShowMapClassInput,
  ShowMapNode,
  ShowMapTree,
  ShowMapTrialInput,
} from '../showMapTypes';
import {
  classEntriesForClass,
  hiddenEntryCount,
  heldClassEntries,
  filteredEntryCount,
} from './cockpitClassEntries';
import { isChecklistInUse, isPrintTrackingInUse } from './checklistUsage';
import { withReturnTo } from './cockpitRoutes';
import type {
  CockpitCloseoutState,
  CockpitLifecycle,
  SecretaryCockpitAction,
  SecretaryCockpitAttention,
  SecretaryCockpitPaperwork,
  SecretaryCockpitSnapshot,
} from './secretaryCockpitTypes';

export interface BuildSecretaryCockpitSnapshotInput {
  showId: string;
  trials: readonly ShowMapTrialInput[];
  classes: readonly ShowMapClassInput[];
  tree: ShowMapTree;
  pendingSignals: readonly ShowDeskPendingSignal[];
  returnTo: string;
  now: Date;
  paperworkByClassId?: ReadonlyMap<string, readonly SecretaryCockpitPaperwork[]>;
  /**
   * False when the class rows or the server print read failed. Defaults to true; false makes
   * print tracking count as in use, so no paperwork state is hidden for lack of evidence.
   */
  paperworkAvailable?: boolean;
  /** Any raw print record exists for the show; see `isPrintTrackingInUse`. */
  hasPrintRecords?: boolean;
  /**
   * The status this laptop gives a class it placed itself, ahead of the server's stored one
   * (MYK9-3162), so the checklist, the focused class and its results all agree.
   */
  lifecycleOverrides?: ReadonlyMap<string, 'complete' | 'in-progress'>;
}

/**
 * The status this laptop gives a class it placed itself wins over the server's stored one, except
 * a cancelled class: cancelling is the secretary's own decision and stays (MYK9-3162).
 */
function lifecycleWithLaptop(
  classId: string,
  status: string | undefined,
  overrides: ReadonlyMap<string, 'complete' | 'in-progress'> | undefined
): CockpitLifecycle | null {
  const stored = lifecycleFor(status);
  return stored === 'cancelled' ? stored : (overrides?.get(classId) ?? stored);
}

export function lifecycleFor(status: string | undefined): CockpitLifecycle | null {
  switch ((status ?? '').trim().toLowerCase().replace(/\s+/g, '_')) {
    case 'setup':
    case 'scheduled':
    case 'upcoming':
    case 'not_started':
      return 'not-started';
    case 'in_progress':
    case 'active':
      return 'in-progress';
    case 'complete':
    case 'completed':
      return 'complete';
    case 'cancelled':
    case 'canceled':
      return 'cancelled';
    default:
      return null;
  }
}

function closeoutFor(node: ShowMapNode | undefined): CockpitCloseoutState {
  const value = node?.wrapUpStatus?.value;
  if (value === SHOW_MAP_WRAP_UP_STATUS.SUBMITTED_TO_REGISTRY) return 'closed';
  if (
    value === SHOW_MAP_WRAP_UP_STATUS.NEEDS_JUDGE_SIGNATURE ||
    value === SHOW_MAP_WRAP_UP_STATUS.JUDGE_SIGN_OFF_AT_END_OF_DAY ||
    owesResultsCloseout(node)
  ) {
    return 'needs-closeout';
  }
  return 'none';
}

function destinationFor(action: ShowMapAction): SecretaryCockpitAction['destination'] {
  return action.href
    ? { kind: 'href', href: action.href }
    : { kind: 'command', commandId: `${action.id}:${action.nodeId}` };
}

/**
 * Operational actions that exist in the catalog but have no reachable home (F29b).
 *
 * Only these are surfaced on the cockpit's entry rows. check-in and edit-score (Enter or Edit result in the row menu) live in the
 * focused class panel, scratch under Entry Management -> Exceptions, and message-handler
 * in the header Messages panel -- adding them here would duplicate working surfaces,
 * which is what the "consolidate, don't duplicate" rule exists to prevent.
 */
const STRANDED_ENTRY_ACTION_IDS: ReadonlySet<string> = new Set(['move-up-entry']);

function entryRowsForClass(classId: string, tree: ShowMapTree): SecretaryCockpitEntryRow[] {
  const classNodeId = getShowMapNodeId('class', classId);
  const childIds = tree.childIdsByParentId[classNodeId] ?? [];
  const rows: SecretaryCockpitEntryRow[] = [];

  for (const childId of childIds) {
    const node = tree.nodesById[childId];
    if (!node || node.type !== 'entry') continue;

    const actions = getDirectActionsForNode(node, { tree })
      .filter(action => STRANDED_ENTRY_ACTION_IDS.has(action.id))
      .map(action => ({
        id: action.id,
        // ShowDeskPanel.runCommand matches `${candidate.id}:${candidate.nodeId}`.
        commandId: `${action.id}:${action.nodeId}`,
        label: action.label,
        why: action.why,
        ...(action.note && { note: action.note }),
      }));
    if (actions.length === 0) continue;

    rows.push({
      nodeId: node.id,
      label: node.label,
      ...(node.subtitle !== undefined && { subtitle: node.subtitle }),
      actions,
    });
  }

  return rows;
}

function administrativeAttention(
  signals: readonly ShowDeskPendingSignal[],
  returnTo: string
): SecretaryCockpitAttention[] {
  return signals.map(signal => ({
    id: signal.id,
    kind: signalAttentionKind(signal),
    label: signal.label,
    reason: signal.label,
    ...(signal.destinationName ? { destinationName: signal.destinationName } : {}),
    destination: signal.href
      ? {
          kind: 'href',
          href: withReturnTo(signal.href, returnTo),
        }
      : null,
  }));
}

export function buildSecretaryCockpitSnapshot({
  showId,
  trials,
  classes,
  tree,
  pendingSignals,
  returnTo,
  now,
  paperworkByClassId,
  paperworkAvailable = true,
  hasPrintRecords = false,
  lifecycleOverrides,
}: BuildSecretaryCockpitSnapshotInput): SecretaryCockpitSnapshot {
  const printTrackingInUse = isPrintTrackingInUse({
    paperworkByClassId,
    paperworkAvailable,
    hasPrintRecords,
  });
  const checklistInUse = isChecklistInUse({
    printTrackingInUse,
    classes: classes.map(classItem => ({
      wrapUpStatus: tree.nodesById[`class:${classItem.id}`]?.wrapUpStatus?.value,
      judgeSignedOffAt: classItem.judgeSignedOffAt,
    })),
  });
  const timeZone = getTrialTimezone(trials[0]);
  // A show is single-registry by rule (MYK9-490), so the first trial's
  // registry speaks for all of them — same convention as getTrialTimezone above.
  const registryId = resolveConfiguredRegistryId(trials[0]?.registryId) ?? 'AKC';

  const builtClasses = classes.map((classItem, index) => {
    const heldEntries = heldClassEntries(classItem.id, tree);
    const node = tree.nodesById[`class:${classItem.id}`];
    const attention = node
      ? getAttentionActions(node, { tree, now })
          // Pending Entry review has one canonical owner page and is already
          // represented by the Show-level signal below. Keeping the legacy
          // executor here would duplicate that workflow inside the cockpit.
          .filter(action => action.id !== 'review-entry')
          .map(action => ({
            id: `${action.id}:${action.nodeId}`,
            dedupeKey: `${action.id}:${action.nodeId}`,
            classId: classItem.id,
            kind: ACTION_ATTENTION_KIND[action.id],
            label: action.label,
            reason: action.why,
            destination: destinationFor(action),
            ...(action.id === 'collect-judge-signature' && node.judgeDayKey
              ? { judgeDayKey: node.judgeDayKey }
              : {}),
          }))
      : [];
    return {
      id: classItem.id,
      trialId: classItem.trialId,
      name: classItem.name,
      element: classItem.element ?? null,
      level: classItem.level ?? null,
      section: classItem.section ?? null,
      classOrder: classItem.displayOrder ?? index,
      scheduledStart: classItem.time ?? null,
      revisedExpectedStart: classItem.revisedExpectedStart ?? null,
      lifecycle: lifecycleWithLaptop(classItem.id, classItem.status, lifecycleOverrides),
      status: classItem.status ?? null,
      actualStart: classItem.actualStartTime ?? null,
      actualFinish: classItem.actualFinishTime ?? null,
      // NOT `?? 0`. `progressFor` in secretaryCockpitModel returns
      // { evidence: 'unknown', value: null } when either count is null, and
      // the whole EvidenceValue design exists so the cockpit can say "I don't
      // know" instead of "zero". Defaulting here filled that state in one
      // step before it could ever be entered, so the unknown branch was dead
      // code and a paused entries read rendered as "0 of 0 scored".
      entryCount: classItem.entryCount ?? null,
      scoredCount: classItem.scoredCount ?? null,
      runListCount: classItem.runListCount ?? null,
      seatCount: classItem.seatCount ?? null,
      closeout: closeoutFor(node),
      wrapUpStatus: node?.wrapUpStatus?.value ?? null,
      registryId: node?.registryId ?? null,
      resultsReleasedAt: classItem.resultsReleasedAt ?? null,
      judgeSignedOffAt: classItem.judgeSignedOffAt ?? null,
      judgeName: classItem.judgeName ?? null,
      judgeId: classItem.judgeId ?? null,
      scoresOnPaper: classItem.scoresOnPaper ?? null,
      attention,
      // Nothing links out of the class menu any more: a class is run on Show Desk (MYK9-2119).
      actions: [],
      paperwork: [...(paperworkByClassId?.get(classItem.id) ?? [])],
      entryRows: entryRowsForClass(classItem.id, tree),
      entries: classEntriesForClass(classItem.id, tree),
      entriesHidden: hiddenEntryCount(classItem.id, tree),
      entriesHeld: heldEntries.length,
      heldEntries,
      entriesFiltered: filteredEntryCount(classItem.id, tree),
    };
  });

  return {
    showId,
    timeZone,
    registryId,
    now,
    printTrackingInUse,
    checklistInUse,
    trials: trials.map((trial, index) => ({
      id: trial.id,
      date: trial.trialDate,
      number: trial.trialNumber || String(index + 1),
      ...(trial.name ? { name: trial.name } : {}),
      order: Number.parseInt(trial.order || '', 10) || index + 1,
      plannedStartTime: trial.plannedStartTime ?? null,
      displayOrder: trial.order ?? null,
      storedNumber: trial.trialNumber ?? null,
    })),
    classes: builtClasses,
    administrativeAttention: administrativeAttention(pendingSignals, returnTo),
  };
}
