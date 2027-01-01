import React from 'react';
import { cn } from '@/lib/utils';

/** One way to start a show (MYK9-3040). Grayed when it cannot be used yet, saying why. */
export const StartOption: React.FC<{
  title: string;
  children: React.ReactNode;
  disabled?: boolean;
  action?: React.ReactNode;
}> = ({ title, children, disabled = false, action }) => (
  <div
    className={cn('space-y-3 rounded-2xl border border-border p-5', disabled && 'bg-muted/40')}
    aria-disabled={disabled || undefined}
  >
    <h3
      className={cn(
        'text-base font-semibold',
        disabled ? 'text-muted-foreground' : 'text-foreground'
      )}
    >
      {title}
    </h3>
    <p className="text-sm text-muted-foreground">{children}</p>
    {action}
  </div>
);
