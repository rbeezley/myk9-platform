import { Button } from '@/components/ui/button';
import {
  HANDLER_CLASHES_ID,
  UNANSWERED_ATTR,
} from '@/components/shows/RegistrationWorkflow/HandlerClashSection';

interface HandlerQuestionJumpProps {
  /** The footer's blocked reason IS the handler question (not a higher-priority reason). */
  blocking: boolean;
}

/**
 * MYK9-3176: the handler question sits below the classes, so a disabled Next could
 * leave the exhibitor hunting for it. This scrolls it into view and focuses its box.
 */
export function HandlerQuestionJump({ blocking }: HandlerQuestionJumpProps) {
  if (!blocking) return null;
  const jump = () => {
    const section = document.getElementById(HANDLER_CLASHES_ID);
    if (!section) return;
    // The first card still waiting for an answer, never one already answered.
    const target = section.querySelector<HTMLElement>(`[${UNANSWERED_ATTR}]`) ?? section;
    target.scrollIntoView({ behavior: 'smooth', block: 'center' });
    target.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
  };
  return (
    <Button type="button" variant="outline" size="touch" className="mb-3 w-full" onClick={jump}>
      Go to the question
    </Button>
  );
}
