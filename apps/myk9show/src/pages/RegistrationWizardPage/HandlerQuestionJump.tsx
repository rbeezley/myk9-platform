import { Button } from '@/components/ui/button';
import { HANDLER_CLASHES_ID } from '@/components/shows/RegistrationWorkflow/HandlerClashSection';

interface HandlerQuestionJumpProps {
  /** The footer is showing a blocked reason. */
  blocked: boolean;
  stepId: string;
  /** Unanswered same-class handler questions. */
  pending: number;
}

/**
 * MYK9-3176: the handler question sits below the classes, so a disabled Next could
 * leave the exhibitor hunting for it. This scrolls it into view and focuses its box.
 */
export function HandlerQuestionJump({ blocked, stepId, pending }: HandlerQuestionJumpProps) {
  if (!blocked || stepId !== 'class-selection' || pending === 0) return null;
  const jump = () => {
    const section = document.getElementById(HANDLER_CLASHES_ID);
    if (!section) return;
    section.scrollIntoView({ behavior: 'smooth', block: 'center' });
    section.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true });
  };
  return (
    <Button type="button" variant="outline" size="touch" className="mb-3 w-full" onClick={jump}>
      Go to the question
    </Button>
  );
}
