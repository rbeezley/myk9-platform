import type { ReactNode } from 'react';

/**
 * A notice button whose dismissal the caller owns (MYK9-2359, MYK9-2357). Sonner closes a notice
 * after its own `cancel` button's click no matter what, and after an `action` click unless the
 * handler prevents it; a notice that must stay open after a refused or failed choice passes these
 * as elements instead, wearing sonner's own button attributes so they look the same.
 */
export function ToastButton({
  kind,
  onClick,
  children,
}: {
  kind: 'action' | 'cancel';
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      data-button
      {...(kind === 'action' ? { 'data-action': true } : { 'data-cancel': true })}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
