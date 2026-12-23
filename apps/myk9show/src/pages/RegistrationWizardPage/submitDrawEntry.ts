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

// MYK9-3076: the offline desk trusts only an answer the server gave this device.
const DESK_UNCONFIRMED_MESSAGE =
  'This device has not confirmed how this show takes entries, so the desk cannot key one while offline. Connect once to check, then you can keep going offline.';

// MYK9-3072: the desk files a mailed entry into the draw, which needs the server; offline it waits.
const DESK_REVERSIBLE_MESSAGE =
  'This show’s draw can still be undone, so the desk cannot key an entry while offline. Connect to the internet and submit again.';
const DESK_DRAW_OFFLINE_MESSAGE =
  'This show uses a random draw. A mailed entry goes into the draw through myK9Show, so connect to the internet and submit again.';

export interface DrawSubmitContext {
  showId: string;
  currentWorkflowMode: WorkflowMode;
  exhibitorProfileId: string;
  handlerAssignments: Record<string, HandlerInfo>;
  invalidateOwnTodayEntries: () => void;
  discardDraftsWithoutFinalSave: (handledClasses: HandledDraftClass[]) => void;
  navigate: (to: string) => void;
  /** MYK9-3408: a filed desk entry ends on the receipt step, ready for the next paper form. */
  showDeskDrawReceipt: (filed: HandledDraftClass[]) => void;
  /** MYK9-3407: call before navigating away with what she created here now filed. */
  releaseLeaveGuard: () => void;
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
    // A screen that hides the payment choices (a draw screen) cannot key an ordinary entry, whatever this
    // device last heard: filing into the draw needs the server.
    if (ctx.drawEntry === true) throw new PlainEntryError(DESK_DRAW_OFFLINE_MESSAGE);
    const confirmed = confirmedShowPhase(ctx.showId);
    if (!confirmed) throw new PlainEntryError(DESK_UNCONFIRMED_MESSAGE);
    if (confirmed.phase === 'random_draw') throw new PlainEntryError(DESK_DRAW_OFFLINE_MESSAGE);
    // MYK9-3412: another device may have undone the draw since; the server would reject the entry.
    if (confirmed.reversibleUntil && Date.now() < Date.parse(confirmed.reversibleUntil)) {
      throw new PlainEntryError(DESK_REVERSIBLE_MESSAGE);
    }
    return false;
  }
  if (method !== 'random_draw') {
    // The secretary switched the show back, or ran the draw, while this page was open: never turn
    // an "Enter the draw" press into a payment or a direct entry. MYK9-3072: the desk too, whose
    // draw screen hides the payment choices (Codex PR 5293 r2).
    if (ctx.drawEntry === true) {
      throw new PlainEntryError(
        exhibitor
          ? 'This show no longer takes entries by draw. Nothing was charged. Restart the app and choose your classes again.'
          : 'This show no longer takes entries by draw (the draw has run or the method changed). Nothing was filed. Restart the app and key the entry again.'
      );
    }
    return false;
  }
  const filed: HandledDraftClass[] = [];
  try {
    await submitEntryDrawRequests({
      // Staff key a mailed entry: never the organizer's own profile, and the owner may have none.
      ...(exhibitor
        ? { exhibitorProfileId: ctx.exhibitorProfileId }
        : { exhibitorProfileId: null, joinedVia: 'mail_in' as const }),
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
      const where = exhibitor
        ? 'are under Your draw entries on My Shows'
        : 'count on the Waitlist tab';
      throw new PlainEntryError(
        `${filed.length} of ${exhibitor ? 'your requests' : 'the requests'} were filed and ${where}. The rest were not.${reason}`
      );
    }
    throw error;
  }
  ctx.invalidateOwnTodayEntries();
  ctx.discardDraftsWithoutFinalSave(filed);
  if (!exhibitor) {
    ctx.showDeskDrawReceipt(filed);
    return true;
  }
  notifications.success(DRAW_ENTERED_MESSAGE, { duration: Infinity, action: DISMISS_ACTION });
  ctx.releaseLeaveGuard();
  ctx.navigate('/exhibitor/entries');
  return true;
}
