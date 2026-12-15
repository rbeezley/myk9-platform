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
}

/** Visible, enabled tab stops inside the dialog, in DOM order. */
function tabStopsIn(popup: HTMLElement): HTMLElement[] {
  return Array.from(
    popup.querySelectorAll<HTMLElement>(
      'a[href], button, input, select, textarea, [tabindex]:not([tabindex="-1"])'
    )
  ).filter(
    el =>
      !el.hasAttribute('disabled') &&
      el.tabIndex >= 0 &&
      !el.closest('[hidden],[inert]') &&
      getComputedStyle(el).display !== 'none' &&
      getComputedStyle(el).visibility !== 'hidden'
  );
}

/**
 * Wraps Tab and Shift+Tab at the dialog's ends (MYK9-3117). Base UI's end focus guard let focus
 * fall to a bare SPAN and then <body> before wrapping, so a keyboard user left the dialog for a
 * moment. Only the key events the dialog's own DOM raised count: a popup rendered in a portal
 * bubbles through React but is not inside this popup.
 */
function wrapTabAtEnds(event: React.KeyboardEvent<HTMLElement>) {
  if (event.key !== 'Tab' || event.defaultPrevented) return;
  const popup = event.currentTarget;
  const target = event.target as Node;
  if (!popup.contains(target)) return;
  const stops = tabStopsIn(popup);
  const first = stops[0];
  const last = stops[stops.length - 1];
  if (!first || !last) return;
  if (!event.shiftKey && target === last) {
    event.preventDefault();
    first.focus();
  } else if (event.shiftKey && target === first) {
    event.preventDefault();
    last.focus();
  }
}

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Popup>,
  DialogContentProps
>(({ className, children, showCloseButton = true, onKeyDown, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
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
        wrapTabAtEnds(event);
      }}
      {...props}
    >
      <OverlayStackMarker label="dialog" />
      {children}
      {/* p-3.5/-m-3.5: the padding carries a 44px touch target around the
          16px icon without moving it. */}
      {showCloseButton && (
        <DialogPrimitive.Close className="absolute right-4 top-4 p-3.5 -m-3.5 box-content rounded-sm opacity-70 ring-offset-background transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2 disabled:pointer-events-none data-[open]:bg-accent data-[open]:text-muted-foreground">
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
