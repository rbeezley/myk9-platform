import type { ClassChecklistItem, ClassChecklistState } from './classChecklist';
import type { SecretaryCockpitPaperwork } from './secretaryCockpitTypes';

/** What a step on the class step bar does when pressed (MYK9-1783). */
export type ClassStepAction =
  | { kind: 'print'; reportId: string; label: string }
  | { kind: 'link'; href: string; label: string }
  | { kind: 'editor'; label: string }
  /** Nothing to press yet: `label` says why, and `href` (when set) leads to the fix. */
  | { kind: 'blocked'; label: string; href?: string; linkLabel?: string };

export const STEP_STATE_TEXT: Record<ClassChecklistState, string> = {
  done: 'Done',
  todo: 'Not done',
  reprint: 'Needs reprint',
  unknown: 'Unknown',
};

interface ClassStepContext {
  /** The class's paperwork rows; a print step is openable when its row has a `printHref`. */
  paperwork: readonly SecretaryCockpitPaperwork[];
  canManageShow: boolean;
  scoringHref: string;
  /**
   * Set for a manager who cannot operate the show (a club admin who is not its trial secretary).
   * Paper scoring is `ProtectedRoute(SECRETARY | JUDGE | SITE_ADMIN)`, so a link there would lead
   * them into a refusal (REV-2341 R-1, MYK9-1802).
   */
  secretaryOnlyReason?: string | undefined;
}

/**
 * Resolves one checklist item to the task it opens, or null when nothing can be opened and the
 * step reads as plain status (no printable sheet, or Class started for someone who cannot edit it).
 */
export function resolveClassStepAction(
  item: ClassChecklistItem,
  context: ClassStepContext
): ClassStepAction | null {
  switch (item.id) {
    case 'class-started':
      return context.canManageShow ? { kind: 'editor', label: 'Set start time' } : null;
    case 'scoring-complete':
      return context.secretaryOnlyReason !== undefined
        ? { kind: 'blocked', label: context.secretaryOnlyReason }
        : { kind: 'link', href: context.scoringHref, label: 'Open paper scoring' };
    case 'judge-signature':
      // Status only (MYK9-2693): initials are recorded once per judge per day on Finish.
      return null;
    default: {
      const row = context.paperwork.find(entry => entry.reportId === item.id);
      return row?.printHref
        ? { kind: 'print', reportId: row.reportId, label: 'Open print preview' }
        : null;
    }
  }
}

/** The step's whole accessible name: label, state, then the action ("Score sheets, needs reprint. Open print preview"). */
export function classStepAccessibleName(
  item: Pick<ClassChecklistItem, 'label' | 'state'> & { detail?: string | undefined },
  action: ClassStepAction | null
): string {
  const state = STEP_STATE_TEXT[item.state].toLowerCase();
  const detail = item.detail ? `, ${item.detail}` : '';
  return `${item.label}, ${state}${detail}${action ? `. ${action.label}` : ''}`;
}
