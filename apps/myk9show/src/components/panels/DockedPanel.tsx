import { useEffect, useRef, type ReactNode } from 'react';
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

  const panelRef = useRef<HTMLElement>(null);

  // Focus moves into the panel on open and back to the opener on close (WCAG 2.4.3). The panel
  // is the last thing in <body>, so without this a keyboard user would tab through the page to
  // reach it.
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    panelRef.current?.focus();
    return () => {
      if (opener && opener !== document.body && opener.isConnected) opener.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      // A dialog or slide-out opened over the page owns Escape until it closes.
      if (openOverlayCount() > 0) return;
      // Escape aimed at the page (a menu, a select, a search box) is not for the panel: only
      // Escape pressed inside it, or with nothing focused, closes it.
      const active = document.activeElement;
      const inPanel = !!active && !!panelRef.current?.contains(active);
      if (inPanel || !active || active === document.body) onClose();
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  // To <body>: inline, a sticky z-10 host (the header) would trap the dock under root-level chrome.
  return createPortal(
    <aside
      ref={panelRef}
      tabIndex={-1}
      aria-label={title}
      data-testid="docked-panel"
      className="fixed bottom-0 right-0 top-[var(--app-top-inset,3rem)] z-40 flex focus:outline-none w-[var(--docked-panel-width)] flex-col border-l border-border bg-card shadow-xl"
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
            className="h-11 w-11 p-0"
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
