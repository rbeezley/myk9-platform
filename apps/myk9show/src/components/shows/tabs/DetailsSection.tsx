import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible/collapsible';

interface DetailsSectionProps {
  title: string;
  children: ReactNode;
}

/** One closed-by-default row of the exhibitor's Show Info tab. */
export function DetailsSection({ title, children }: DetailsSectionProps) {
  const [open, setOpen] = useState(false);

  return (
    <section className="border-b">
      <Collapsible open={open} onOpenChange={setOpen}>
        <h2 className="text-lg font-semibold text-foreground">
          <CollapsibleTrigger className="min-h-[44px] gap-3 text-left [&[data-panel-open]>svg]:rotate-180">
            {title}
            <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          </CollapsibleTrigger>
        </h2>
        <CollapsibleContent>{children}</CollapsibleContent>
      </Collapsible>
    </section>
  );
}
