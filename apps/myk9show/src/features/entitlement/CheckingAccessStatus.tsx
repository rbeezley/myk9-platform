import { Loader2 } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The neutral "checking" line a paid surface shows while the `premium_included`
 * switch is unknown (MYK9-2598): no plans, no billing, and no redirect.
 */
export function CheckingAccessStatus({ label, className }: { label: string; className?: string }) {
  return (
    <div
      role="status"
      aria-label={label}
      className={cn(
        'flex min-h-[50vh] items-center justify-center gap-2 text-sm text-muted-foreground',
        className
      )}
    >
      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
      <span>Checking your access…</span>
    </div>
  );
}
