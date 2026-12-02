/**
 * MYK9-2685: the exhibitor's "Join waitlist" (every selected class full and taking a wait list,
 * nothing due). It takes the one wait-list path, `join_waitlists` → `add_to_waitlist`, never the
 * entry RPC or the card checkout: no entry form, no payment method, no fee. All lines are filed
 * or none are; a class that has room by now is refused there, and the caller keeps the exhibitor
 * on Payment (see `submitPaymentStep`'s catch).
 *
 * On success the wizard shows its receipt from what the server filed ("Added to the waitlist"),
 * retires the filed lines from the draft, and empties the cart, like any filing.
 */
import { joinWaitlists } from '@/services/database/entries/joinWaitlists';
import { makeHandlerKey } from '@/types/show-registration-types';
import type { SubmitPaymentStepContext } from './submitPaymentStep';

export async function submitWaitlistOnly(ctx: SubmitPaymentStepContext): Promise<void> {
  const lines = ctx.classSelections.flatMap(selection =>
    selection.selectedClasses.map(({ classId }) => ({
      dogId: selection.dogId,
      classId,
      handlerId: ctx.handlerAssignments[makeHandlerKey(selection.dogId, classId)]?.handlerId,
    }))
  );

  const outcomes = await joinWaitlists({ exhibitorProfileId: ctx.exhibitorProfileId, lines });
  if (!ctx.isMounted()) return;

  ctx.invalidateOwnTodayEntries();
  // No entry form was written, so there is no confirmation number to show.
  ctx.setRegistrationNumber(undefined);
  ctx.setDeskFormOutcome?.(null);
  ctx.setArmbandAssignments([]);
  ctx.setEntryOutcomes(outcomes);
  ctx.setCreatedEntryOutcomes([]);
  ctx.discardDraftsWithoutFinalSave(outcomes.map(({ dogId, classId }) => ({ dogId, classId })));
  await ctx.cart.clearCart();
  ctx.triggerSync();
  ctx.markStepComplete(ctx.currentStep);
  ctx.setCurrentStep(prev => prev + 1);
}
