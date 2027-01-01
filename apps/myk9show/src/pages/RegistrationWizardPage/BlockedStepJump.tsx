import { Button } from '@/components/ui/button';
import {
  CLOSES_ENTRY_DETAILS_ATTR,
  ENTRY_AGREEMENT_ROW_ID,
} from '@/components/shows/RegistrationWorkflow/PaymentStep/types';
import { HandlerQuestionJump } from './HandlerQuestionJump';
import { AGREEMENT_UNTICKED_REASON, SIGNED_FORM_UNTICKED_REASON } from './proceedGating';

interface BlockedStepJumpProps {
  /** The footer's blocked reason IS the handler question. */
  handlerClash: boolean;
  /** The blocked reason on screen, or null when none is shown. */
  reason: string | null;
}

/** MYK9-3887: the agreement box can be a long scroll from the disabled Submit. */
function jumpToAgreement() {
  const row = document.getElementById(ENTRY_AGREEMENT_ROW_ID);
  if (!row) return;
  // Two frames: the phone list closes, then the shell re-pads for the shorter bar.
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      // Focus only: the exhibitor ticks it themselves.
      row.querySelector<HTMLElement>('[role="checkbox"]')?.focus({ preventScroll: true });
    })
  );
}

/** A way from the footer's blocked reason to the control that clears it. */
export function BlockedStepJump({ handlerClash, reason }: BlockedStepJumpProps) {
  const agreement = reason === AGREEMENT_UNTICKED_REASON || reason === SIGNED_FORM_UNTICKED_REASON;
  return (
    <>
      <HandlerQuestionJump blocking={handlerClash} />
      {agreement && (
        <Button
          type="button"
          variant="outline"
          size="touch"
          className="mb-3 w-full"
          onClick={jumpToAgreement}
          {...{ [CLOSES_ENTRY_DETAILS_ATTR]: true }}
        >
          Go to the agreement
        </Button>
      )}
    </>
  );
}
