import type { ClassStatusValue } from '@myk9/core';
import { StatusIcon } from '@/components/status';

interface StatusDotProps {
  status: ClassStatusValue;
  className?: string;
  /** Replaces the status's own accessible name (a past day's unscored class). */
  label?: string | undefined;
}

export function StatusDot({ status, className, label }: StatusDotProps) {
  if (label) {
    return (
      <span role="img" aria-label={label}>
        <StatusIcon family="class" status={status} size="sm" className={className} decorative />
      </span>
    );
  }
  return <StatusIcon family="class" status={status} size="sm" className={className} />;
}
