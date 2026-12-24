/**
 * PresenceStack — Phase 1 of docs/plan-show-presence.md.
 *
 * An overlapping avatar cluster showing who is currently present in a show.
 * Renders nothing when no one is present. Reuses the shared Avatar primitive.
 */

import { cn } from '@/lib/utils';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import type { ShowPresence } from './types';
import { presenceInitials } from './presenceFormat';

export interface PresenceStackProps {
  present: ShowPresence[];
  /** Max avatars before collapsing into a "+N" chip. */
  max?: number;
  className?: string;
}

export function PresenceStack({ present, max = 4, className }: PresenceStackProps) {
  if (present.length === 0) return null;

  const shown = present.slice(0, max);
  const overflow = present.length - shown.length;
  const label = `${present.length} ${present.length === 1 ? 'person' : 'people'} here`;

  return (
    <div className={cn('flex items-center', className)} aria-label={label} data-presence>
      <div className="flex -space-x-2">
        {shown.map(p => (
          <Tooltip key={p.userId}>
            <TooltipTrigger asChild>
              <span className="inline-block rounded-full ring-2 ring-background">
                <Avatar className="h-7 w-7">
                  {p.avatarUrl && <AvatarImage src={p.avatarUrl} alt={p.name} />}
                  <AvatarFallback className="bg-primary text-primary-foreground text-xs font-medium">
                    {presenceInitials(p.name)}
                  </AvatarFallback>
                </Avatar>
              </span>
            </TooltipTrigger>
            <TooltipContent>
              <p className="font-medium">{p.name}</p>
              {p.role && <p className="text-xs text-muted-foreground capitalize">{p.role}</p>}
            </TooltipContent>
          </Tooltip>
        ))}
        {overflow > 0 && (
          <span
            title={`${overflow} more`}
            className="flex h-7 w-7 items-center justify-center rounded-full bg-muted text-muted-foreground text-xs font-medium ring-2 ring-background"
          >
            +{overflow}
          </span>
        )}
      </div>
    </div>
  );
}
