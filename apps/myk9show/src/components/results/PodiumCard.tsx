import { Card } from '@/components/ui/card';
import { PodiumPosition } from './PodiumPosition';
import type { Placement } from '@/hooks/queries/useShowResults';

interface PodiumCardProps {
  classTitle: string;
  /** Set only when the show has more than one trial (MYK9-3517). */
  trialName?: string | undefined;
  placements: Placement[];
  /** Posted but not yet initialled by the judge (MYK9-2709). */
  isPreliminary?: boolean | undefined;
}

export function PodiumCard({ classTitle, trialName, placements, isPreliminary }: PodiumCardProps) {
  return (
    <Card className="overflow-hidden">
      <div className="flex items-baseline justify-between gap-2 border-b bg-muted/40 px-4 py-2.5">
        <div>
          <h3 className="celebration-serif text-base">{classTitle}</h3>
          {trialName && <p className="text-xs text-muted-foreground">{trialName}</p>}
        </div>
        {isPreliminary && <span className="text-xs text-muted-foreground">preliminary</span>}
      </div>
      <div className="grid grid-cols-2 gap-4 p-4 sm:grid-cols-4 sm:items-end">
        {placements.map(p => (
          <PodiumPosition
            key={p.placement}
            placement={p.placement}
            handlerName={p.handlerName}
            dogName={p.dogName}
            breed={p.breed}
            armband={p.armband}
            isPrivate={p.isPrivate}
          />
        ))}
      </div>
    </Card>
  );
}
