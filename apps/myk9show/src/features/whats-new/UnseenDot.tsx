import { cn } from '@/lib/utils';
import { useHasUnseenWhatsNew } from './useHasUnseenWhatsNew';

/** The unseen mark on the account-menu button, with its words for screen readers. */
export function UnseenDot({ variant, rail }: { variant: 'header' | 'sidebar'; rail: boolean }) {
  const hasUnseen = useHasUnseenWhatsNew();
  if (!hasUnseen) return null;
  return (
    <>
      <span
        aria-hidden="true"
        data-testid="whats-new-dot"
        className={cn(
          'absolute top-1 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary',
          // The full sidebar's button is wide, so the mark stays on the avatar.
          variant === 'sidebar' && !rail ? 'left-8' : 'right-1'
        )}
      />
      <span className="sr-only">, new changes</span>
    </>
  );
}
