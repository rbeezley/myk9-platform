/**
 * MYK9-3045: the random-draw branch of the payment-step submit, kept out of submitPaymentStep.
 *
 * The method is read fresh at the moment of submitting, never from a cached or defaulted value:
 * a slow or failed read must not let a draw show take card payment or admit a dog directly.
 */
import { notifications } from '@/lib/notifications';
import { PlainEntryError } from '@/features/registration/entrySubmitErrorCopy';
import {
  DISMISS_ACTION,
  DRAW_ENTERED_MESSAGE,
  submitEntryDrawRequests,
} from '@/features/registration/submitEntryDrawRequests';
import {
  fetchShowEntryMethod,
  confirmedShowPhase,
} from '@/features/registration/useShowEntryMethod';
import type { HandledDraftClass } from '@/hooks/pruneFiledDogsFromDraft';
import type { WorkflowMode } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.types';
import type { ClassSelectionData, HandlerInfo } from '@/types/show-registration-types';

const DESK_UNCONFIRMED_MESSAGE =
  'This device has not confirmed how this show takes entries, so the desk cannot key one while offline. Connect once to check, then you can keep going offline.';

const DESK_DRAW_OFFLINE_MESSAGE =
  'This show uses a random draw and this device has not seen its draw run, so an entry cannot be keyed in. Connect to refresh once the draw has run.';

const DESK_DRAW_MESSAGE =
  'This show uses a random draw, so an entry cannot be keyed in directly. The owner enters the draw from their own account.';

export interface DrawSubmitContext {
  showId: string;
  currentWorkflowMode: WorkflowMode;
  exhibitorProfileId: string;
  handlerAssignments: Record<string, HandlerInfo>;
  invalidateOwnTodayEntries: () => void;
  discardDraftsWithoutFinalSave: (handledClasses: HandledDraftClass[]) => void;
  navigate: (to: string) => void;
  /** The screen the exhibitor is looking at says this is a draw show ("Enter the draw"). */
  drawEntry?: boolean | undefined;
}

/**
 * Resolves true when the entry was filed as draw requests (the caller returns), false when the
 * show takes entries the ordinary way. Throws when the show is a draw and this path cannot take it.
 */
export async function submitDrawEntryIfRequired(
  ctx: DrawSubmitContext,
  selections: ClassSelectionData[]
): Promise<boolean> {
  const exhibitor = ctx.currentWorkflowMode === 'exhibitor';
  let method: Awaited<ReturnType<typeof fetchShowEntryMethod>>;
  try {
    method = await fetchShowEntryMethod(ctx.showId);
  } catch {
    // An exhibitor who cannot be told how this show takes entries must not be charged blind.
    // Staff keep working offline: the desk is the one place a draw show can be keyed by hand.
    if (exhibitor) {
      throw new PlainEntryError(
        'We could not check how this show takes entries. Check your connection and try again.'
      );
    }
    // Offline desk: only an answer the server gave this device counts. A draw show, or no answer at all,
    // is refused so no local entry or payment is recorded that the server would only reject at sync.
    const confirmed = confirmedShowPhase(ctx.showId);
    if (!confirmed) throw new PlainEntryError(DESK_UNCONFIRMED_MESSAGE);
    if (confirmed.phase === 'random_draw') throw new PlainEntryError(DESK_DRAW_OFFLINE_MESSAGE);
    return false;
  }
  if (method !== 'random_draw') {
    // The secretary switched the show back while this page was open: never turn an "Enter the
    // draw" press into a payment or a direct entry.
    if (exhibitor && ctx.drawEntry === true) {
      throw new PlainEntryError(
        'This show no longer takes entries by draw. Nothing was charged. Restart the app and choose your classes again.'
      );
    }
    return false;
  }
  if (!exhibitor) {
    throw new PlainEntryError(DESK_DRAW_MESSAGE);
  }

  const filed: HandledDraftClass[] = [];
  try {
    await submitEntryDrawRequests({
      exhibitorProfileId: ctx.exhibitorProfileId,
      classSelections: selections,
      handlerAssignments: ctx.handlerAssignments,
      onFiled: (dogId, classId) => filed.push({ dogId, classId }),
    });
  } catch (error) {
    // Requests already filed stay filed: take them out of the draft so a retry sends only the rest.
    if (filed.length > 0) {
      ctx.invalidateOwnTodayEntries();
      ctx.discardDraftsWithoutFinalSave(filed);
      // A retry is safe (the server returns a request already filed); say what already went in.
      const reason = error instanceof PlainEntryError ? ` ${error.message}` : '';
      throw new PlainEntryError(
        `${filed.length} of your requests were filed and are under Your draw entries on My Shows. The rest were not.${reason}`
      );
    }
    throw error;
  }
  ctx.invalidateOwnTodayEntries();
  ctx.discardDraftsWithoutFinalSave(filed);
  notifications.success(DRAW_ENTERED_MESSAGE, { duration: Infinity, action: DISMISS_ACTION });
  ctx.navigate('/exhibitor/entries');
  return true;
}
