import { cn } from '@/lib/utils';

import type { ShowMapStatusKind } from '../showMapTypes';

// Same tokens the rest of the app uses for done / live / waiting / out, so a status reads alike.
// The color is on a small mark only; the words stay plain (MYK9-2968: no filled pills).
const DOT_CLASS: Record<ShowMapStatusKind, string> = {
  complete: 'bg-success',
  active: 'bg-primary',
  attention: 'bg-warning',
  neutral: 'bg-muted-foreground/50',
  muted: 'bg-muted-foreground/30',
};

/**
 * An entry's status as plain words with a small colored mark (MYK9-2968). `outlined` is a status
 * still to happen (not checked in): a hollow mark and grey words.
 */
export function StatusPill({
  label,
  kind,
  outlined = false,
}: {
  label: string;
  kind: ShowMapStatusKind;
  outlined?: boolean;
}) {
  return (
    <span
      data-outlined={outlined || undefined}
      className={cn(
        'inline-flex items-center gap-1.5 whitespace-nowrap text-xs',
        outlined || kind === 'neutral' || kind === 'muted'
          ? 'text-muted-foreground'
          : 'font-medium text-foreground',
        kind === 'muted' && 'line-through decoration-1'
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          'h-2 w-2 shrink-0 rounded-full',
          outlined ? 'border border-muted-foreground/60' : DOT_CLASS[kind]
        )}
      />
      {label}
    </span>
  );
}
