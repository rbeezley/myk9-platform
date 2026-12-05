/**
 * One requirement card (icon, label, value, note), shared by the rule's cards and the class's
 * time card so every Requirements view draws them the same way.
 */
import type React from 'react';
import { cn } from '@/lib/utils';

interface RequirementCardProps {
  icon: React.ReactNode;
  colorClass: string;
  label: string;
  value: string | number;
  subtitle?: string | undefined;
}

export function RequirementCard({
  icon,
  colorClass,
  label,
  value,
  subtitle,
}: RequirementCardProps) {
  return (
    <div className="rounded-lg border bg-card p-3 flex items-start gap-3">
      <div
        className={cn(
          'flex h-[30px] w-[30px] shrink-0 items-center justify-center rounded-lg',
          colorClass
        )}
      >
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-lg font-semibold leading-tight">{value}</p>
        {subtitle && <p className="text-sm text-muted-foreground">{subtitle}</p>}
      </div>
    </div>
  );
}
