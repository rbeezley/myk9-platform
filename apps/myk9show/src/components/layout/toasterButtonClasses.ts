/**
 * The full-size touch target for a button inside a toast (docs/INTENT.md: 44px floor).
 * A label may be a whole score (MYK9-3621), so it wraps and the button grows instead of
 * running off the screen; sonner's own styles hold buttons to one line at a fixed height.
 * AppToaster applies it to sonner's own action and cancel buttons; a notice that supplies its
 * own button elements (ToastButton) wears the same string, because sonner renders those as is.
 */
export const TOAST_BUTTON_CLASSES =
  '!h-auto !min-h-11 !max-w-full !shrink !whitespace-normal !px-4 !py-2 !text-left !text-sm';
