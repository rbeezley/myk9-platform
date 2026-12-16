import * as React from 'react';
import { Dialog as DialogPrimitive } from '@base-ui/react/dialog';
import { X } from 'lucide-react';

import { cn } from '@/lib/utils';
import { getNativeButtonProp } from '@/components/ui/base-ui-native-button';
import { OverlayStackMarker } from '@/components/ui/OverlayStackMarker';

const Dialog = DialogPrimitive.Root;

interface DialogTriggerProps extends React.ComponentPropsWithoutRef<
  typeof DialogPrimitive.Trigger
> {
  asChild?: boolean;
  nativeButton?: boolean;
}

const DialogTrigger = React.forwardRef<HTMLButtonElement, DialogTriggerProps>(
  ({ asChild, children, nativeButton, ...props }, ref) => {
    // Convert asChild pattern to render prop for backwards compatibility
    if (asChild && React.isValidElement(children)) {
      return (
        <DialogPrimitive.Trigger
          render={children}
          nativeButton={getNativeButtonProp(children, nativeButton)}
          {...props}
        />
      );
    }
    return (
      <DialogPrimitive.Trigger ref={ref} {...props}>
        {children}
      </DialogPrimitive.Trigger>
    );
  }
);
DialogTrigger.displayName = 'DialogTrigger';

const DialogPortal = DialogPrimitive.Portal;

interface DialogCloseProps extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Close> {
  asChild?: boolean;
  nativeButton?: boolean;
}

const DialogClose = React.forwardRef<HTMLButtonElement, DialogCloseProps>(
  ({ asChild, children, nativeButton, ...props }, ref) => {
    if (asChild && React.isValidElement(children)) {
      return (
        <DialogPrimitive.Close
          render={children}
          nativeButton={getNativeButtonProp(children, nativeButton)}
          {...props}
        />
      );
    }
    return (
      <DialogPrimitive.Close ref={ref} {...props}>
        {children}
      </DialogPrimitive.Close>
    );
  }
);
DialogClose.displayName = 'DialogClose';

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Backdrop>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Backdrop>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Backdrop
    ref={ref}
    className={cn(
      'fixed inset-0 z-50 bg-black/80 data-[open]:animate-in data-[closed]:animate-out data-[closed]:fade-out-0 data-[open]:fade-in-0',
      className
    )}
    {...props}
  />
));
DialogOverlay.displayName = 'DialogOverlay';

interface DialogContentProps extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Popup> {
  /** False when the dialog draws its own close button where its layout needs it (the launcher). */
  showCloseButton?: boolean;
  /** Extra classes for the backdrop (the launcher lifts it above the install banner). */
  overlayClassName?: string;
}

/** Marks the Close button DialogContent draws itself: always the last tab stop in the popup. */
const BUILT_IN_CLOSE_ATTRIBUTE = 'data-dialog-built-in-close';

/** A native radio the browser skips: unchecked, in a named group that has a checked radio. */
function isSkippedRadio(el: HTMLElement): boolean {
  if (!(el instanceof HTMLInputElement) || el.type !== 'radio' || el.checked || !el.name) {
    return false;
  }
  const root = el.form ?? el.getRootNode();
  return Array.from(
    (root as ParentNode).querySelectorAll<HTMLInputElement>('input[type="radio"]')
  ).some(radio => radio.name === el.name && radio.form === el.form && radio.checked);
}

/** The first control Tab should reach when it wraps: visible, enabled, not the built-in Close. */
function firstTabStop(popup: HTMLElement): HTMLElement | undefined {
  const isVisible = (el: HTMLElement) =>
    typeof el.checkVisibility === 'function'
      ? el.checkVisibility({ visibilityProperty: true })
      : getComputedStyle(el).display !== 'none' && getComputedStyle(el).visibility !== 'hidden';
  return Array.from(
    popup.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, iframe, [tabindex]:not([tabindex="-1"])'
    )
  ).find(
    el =>
      !el.hasAttribute(BUILT_IN_CLOSE_ATTRIBUTE) &&
      !el.hasAttribute('disabled') &&
      !isSkippedRadio(el) &&
      el.tabIndex >= 0 &&
      !el.closest('[hidden],[inert]') &&
      isVisible(el)
  );
}

/**
 * Tab from the built-in Close button wraps to the dialog's first control, and Shift+Tab from the first control wraps back to it (MYK9-3117). Close is
 * the last element in the popup, and Base UI's end focus guard let focus fall to a bare SPAN and
 * then <body> before wrapping. Nothing else is touched: every other Tab keeps the browser's own
 * order, so a dialog's iframes, radio groups and portaled popovers behave as before.
 */
function wrapTabFromBuiltInClose(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const popup = event.currentTarget;
  const target = event.target as HTMLElement;
  // A nested dialog's events bubble through React into this one; only this popup's own DOM counts.
  if (!popup.contains(target)) return;
  const close = popup.querySelector<HTMLElement>(`[${BUILT_IN_CLOSE_ATTRIBUTE}]`);
  if (!close) return;
  // The loop is [first control, ..., Close]. A dialog with no other control loops on Close alone.
  const first = firstTabStop(popup) ?? close;
  if (!event.shiftKey && target === close) {
    event.preventDefault();
    first.focus();
  } else if (event.shiftKey && (target === first || target === popup)) {
    event.preventDefault();
    close.focus();
  }
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Popup>,
  DialogContentProps
>(({ className, overlayClassName, children, showCloseButton = true, onKeyDown, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay className={overlayClassName} />
    <DialogPrimitive.Popup
      ref={ref}
      className={cn(
        // A grid item's implicit column is sized `auto`, whose minimum is
        // min-content, so one unbreakable string (URL, UUID, file path) sizes
        // the column past max-w-lg and every w-full child inherits that width.
        // Measured on /exhibitor/entries -> Add to calendar (MYK9-503): the
        // dialog stayed 448px while its button rendered 1253px. minmax(0,1fr)
        // caps the column at the dialog's own width, which also restores the
        // call site's `truncate` -- it was inert while the column was wider.
        // This is the canonical statement of that guard: AlertDialogContent
        // carries the same class and points here. Geometry coverage for both:
        // `src/test/e2e/dialogContainsLongContent.spec.ts`.
        // Card background + border + foreground text are the dialog default
        // (folded in from the former enhanced-dialog wrapper) so every dialog
        // gets proper light/dark surfaces without opting in through the barrel.
        'fixed left-[50%] top-[50%] z-50 grid grid-cols-[minmax(0,1fr)] w-full max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border border-border bg-card dark:bg-card text-foreground p-6 shadow-lg duration-200 data-[open]:animate-in data-[closed]:animate-out data-[closed]:fade-out-0 data-[open]:fade-in-0 data-[closed]:zoom-out-95 data-[open]:zoom-in-95 data-[closed]:slide-out-to-left-1/2 data-[closed]:slide-out-to-top-[48%] data-[open]:slide-in-from-left-1/2 data-[open]:slide-in-from-top-[48%] sm:rounded-lg',
        className
      )}
      onKeyDown={event => {
        onKeyDown?.(event);
        wrapTabFromBuiltInClose(event);
      }}
      {...props}
    >
      <OverlayStackMarker label="dialog" />
      {children}
      {/* p-3.5/-m-3.5: the padding carries a 44px touch target around the
          16px icon without moving it. */}
      {showCloseButton && (
        <DialogPrimitive.Close
          {...{ [BUILT_IN_CLOSE_ATTRIBUTE]: '' }}
          className="absolute right-4 top-4 p-3.5 -m-3.5 box-content rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[open]:bg-accent data-[open]:text-muted-foreground"
        >
          <X className="h-4 w-4" />
          <span className="sr-only">Close</span>
        </DialogPrimitive.Close>
      )}
    </DialogPrimitive.Popup>
  </DialogPortal>
));
DialogContent.displayName = 'DialogContent';

const DialogHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn('flex flex-col space-y-1.5 text-center text-foreground sm:text-left', className)}
    {...props}
  />
);
DialogHeader.displayName = 'DialogHeader';

const DialogFooter = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn('flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2', className)}
    {...props}
  />
);
DialogFooter.displayName = 'DialogFooter';

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn('text-lg font-semibold leading-none tracking-tight text-foreground', className)}
    {...props}
  />
));
DialogTitle.displayName = 'DialogTitle';

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn('text-sm text-muted-foreground', className)}
    {...props}
  />
));
DialogDescription.displayName = 'DialogDescription';

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogTrigger,
  DialogClose,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
};

// Add a default export for Dialog
export default Dialog;
