import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible/collapsible';
import { EXHIBITOR_SECTION_SCROLL_CLASS } from '@/components/shows/ShowDetails/showStickyLayout';

interface DetailsSectionProps {
  title: string;
  /** When given, a link to `#id` opens the section and scrolls to it. */
  id?: string;
  /** Start open: the Schedule tab's sections are what the tab is for. */
  defaultOpen?: boolean;
  children: ReactNode;
}

/** One foldable row of the exhibitor's Schedule and Show Info tabs, closed unless asked. */
export function DetailsSection({ title, id, defaultOpen = false, children }: DetailsSectionProps) {
  const { hash, key } = useLocation();
  const [open, setOpen] = useState(defaultOpen);
  const section = useRef<HTMLElement>(null);
  // Opening is a response to the navigation (a new `key`), not to the render, so it can be closed.
  const [openedFor, setOpenedFor] = useState<string | null>(null);
  const isTarget = !!id && hash === `#${id}`;
  if (isTarget && openedFor !== key) {
    setOpenedFor(key);
    setOpen(true);
  }
  useEffect(() => {
    if (isTarget) section.current?.scrollIntoView({ block: 'start' });
  }, [isTarget, key]);

  return (
    <section ref={section} id={id} className={`${EXHIBITOR_SECTION_SCROLL_CLASS} border-b`}>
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
