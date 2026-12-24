import { useHasUnseenWhatsNew } from './useHasUnseenWhatsNew';

/** The unseen mark on the account-menu button, with its words for screen readers. */
export function UnseenDot() {
  const hasUnseen = useHasUnseenWhatsNew();
  if (!hasUnseen) return null;
  return (
    <>
      <span
        aria-hidden="true"
        data-testid="whats-new-dot"
        className="absolute right-1 top-1 h-2.5 w-2.5 rounded-full border-2 border-background bg-primary"
      />
      <span className="sr-only">, new changes</span>
    </>
  );
}
