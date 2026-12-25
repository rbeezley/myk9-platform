import { cva } from 'class-variance-authority';

/**
 * Button variants using class-variance-authority
 * Apple-inspired styling with myK9 Platform design tokens
 */
export const buttonVariants = cva(
  // Base button styling
  [
    // Layout and spacing
    'inline-flex items-center justify-center gap-2',
    'whitespace-nowrap',
    'font-medium', // 500 weight - matches myK9Q
    'text-sm',

    // Border radius - matches myK9Q (0.5rem = 8px)
    'rounded-lg',

    // Focus states — canonical ring (contrast-verified --ring token)
    'focus-visible:outline-none',
    'focus-visible:ring-2',
    'focus-visible:ring-ring',
    'focus-visible:ring-offset-2',

    // Transitions - matches myK9Q (150ms ease-out)
    'transition-all duration-150 ease-out',

    // Hover: subtle lift effect - matches myK9Q
    'hover:-translate-y-[1px]',
    'active:translate-y-0',

    // Disabled states
    'disabled:pointer-events-none',
    'disabled:opacity-50',
    'disabled:translate-y-0',

    // Icon handling
    '[&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
  ].join(' '),
  {
    variants: {
      variant: {
        // Primary button - uses accent color from CSS variables (teal by default)
        default: 'bg-primary text-primary-foreground hover:opacity-90',
        // Destructive action
        destructive: 'bg-destructive text-destructive-foreground hover:opacity-90',
        // Success (accept/approve actions)
        success: 'bg-success text-success-foreground hover:bg-success/90',
        // Warning (waitlist/caution actions)
        warning: 'bg-warning text-warning-foreground hover:bg-warning/90',
        // Outline button: the secondary action. A bordered card surface, never a
        // grey fill, which reads as disabled (MYK9-3592).
        outline: 'border border-border bg-card text-card-foreground hover:bg-muted',
        // Secondary button - muted background
        secondary: 'bg-muted text-muted-foreground hover:bg-muted/80',
        // Ghost button
        ghost: 'hover:bg-muted hover:text-accent-foreground',
        // Link button
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        // Sizes matching myK9Q spacing tokens
        // 44px: docs/INTENT.md § 3's floor. It was h-10 (40px) until MYK9-643,
        // which measured every show-wizard control, the dashboard's primary
        // actions and the Reports pickers at 40px because they all take this
        // default.
        default: 'h-11 px-6 py-2',
        // 32px, BELOW the 44px floor docs/INTENT.md § 3 sets for every role and
        // every screen. Permitted only in dense data grids and scoring surfaces
        // where a 44px control would genuinely break the layout, and never for a
        // primary or destructive action, or the only route to one.
        //
        // "Compact areas" was the whole of this comment until 2026-09-01, and it
        // was not a rule anyone could apply: 317 files had adopted `sm`, including
        // an account-page action, a public call to action and admin list links.
        // If this is not a scoresheet or a conflict resolver, use `touch`.
        sm: 'h-8 px-4 text-xs',
        lg: 'h-11 px-8 text-base', // Full touch compliance (44px)
        // Frequent actions keep a 44px floor and grow to 48px on tablet.
        touch: 'min-h-11 px-4 py-2 sm:min-h-12',
        xl: 'h-14 px-8 text-lg', // Tall action bar buttons
        icon: 'h-10 w-10', // Square touch target
        'icon-lg': 'h-11 w-11 min-w-[44px] min-h-[44px]', // Accessible 44px touch target
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  }
);
