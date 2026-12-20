import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { NEUTRAL_STATUS_CHIP } from '@/components/ui/statusChip';

/**
 * Shared look of the Details tab (MYK9-3253): modest headings, natural-height panels split by
 * simple dividers, and status words that stay readable on the dark card.
 */
export const DETAILS_SECTION_HEADING = 'text-base font-semibold';
export const DETAILS_PANEL =
  'divide-y divide-border rounded-xl border bg-card text-card-foreground shadow-sm';
export const DETAILS_SUBHEADING = 'text-sm font-semibold';
export const DETAILS_LINK =
  'inline-flex min-h-11 items-center gap-2 text-sm font-medium text-primary underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring';

const CHIP_BASE = 'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium';
const PUBLISHED_CHIP =
  'border-border bg-[color:var(--chip-green-bg)] text-[color:var(--chip-green-fg)]';
const NOT_PUBLISHED_CHIP =
  'border-border bg-[color:var(--chip-amber-bg)] text-[color:var(--chip-amber-fg)]';

/** "Published" or "Not published", said the same way on every Details row. */
export function PublishStateChip({ published }: { published: boolean }) {
  return (
    <span className={cn(CHIP_BASE, published ? PUBLISHED_CHIP : NOT_PUBLISHED_CHIP)}>
      {published ? 'Published' : 'Not published'}
    </span>
  );
}

/** A noninteractive label (a payment method, a page style): theme-aware, never a white pill. */
export function DetailsLabel({ children }: { children: ReactNode }) {
  return <span className={cn(CHIP_BASE, 'rounded-md', NEUTRAL_STATUS_CHIP)}>{children}</span>;
}
