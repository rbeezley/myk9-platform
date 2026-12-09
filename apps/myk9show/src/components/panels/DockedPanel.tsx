import { useEffect, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { openOverlayCount } from '@/lib/overlayStack';

// INTENT: a docked panel sits beside the page and stays open while the user works in the page
// (MYK9-2902). Nothing outside it closes it: only its X button or Escape does. Do not add a
// backdrop, an outside-click close or a focus trap.

/** Class on <html> while a docked panel is open; index.css gives the page room beside it. */
export const DOCKED_PANEL_ROOT_CLASS = 'has-docked-panel';

export interface DockedPanelProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  headerActions?: ReactNode;
  footer?: ReactNode;
  children: ReactNode;
}

export function DockedPanel({
  open,
  onClose,
  title,
  subtitle,
  headerActions,
  footer,
  children,
}: DockedPanelProps) {
  useEffect(() => {
    if (!open) return;
    document.documentElement.classList.add(DOCKED_PANEL_ROOT_CLASS);
    return () => document.documentElement.classList.remove(DOCKED_PANEL_ROOT_CLASS);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      // A dialog or slide-out opened over the page owns Escape until it closes.
      if (event.key === 'Escape' && openOverlayCount() === 0) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  // To <body>: inline, a sticky z-10 host (the header) would trap the dock under root-level chrome.
  return createPortal(
    <aside
      aria-label={title}
      data-testid="docked-panel"
      className="fixed inset-y-0 right-0 z-40 flex w-[var(--docked-panel-width)] flex-col border-l border-border bg-card shadow-xl"
    >
      <div className="flex flex-shrink-0 items-center justify-between gap-2 border-b border-border px-4 py-3">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold tracking-tight">{title}</h2>
          {subtitle && <p className="text-sm font-medium text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="flex flex-shrink-0 items-center gap-2">
          {headerActions}
          <Button
            variant="ghost"
            size="sm"
            onClick={onClose}
            className="h-10 w-10 p-0"
            aria-label="Close panel"
          >
            <X className="h-5 w-5" />
          </Button>
        </div>
      </div>
      <div className="flex-1 overflow-auto">{children}</div>
      {footer && <div className="flex-shrink-0 border-t border-border bg-card">{footer}</div>}
    </aside>,
    document.body
  );
}
