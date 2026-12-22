import { cn } from '@/lib/utils';

/** The unseen mark on the account-menu button, with its words for screen readers. */
export function UnseenDot({ className }: { className: string }) {
  return (
    <>
      <span
        aria-hidden="true"
        data-testid="whats-new-dot"
        className={cn(
          'absolute top-1 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary',
          className
        )}
      />
      <span className="sr-only">, new changes</span>
    </>
  );
}
