import React from 'react';
import { Plus } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface DogsListHeadingProps {
  title: string;
  /** The page's one h1. Beside an open dog the h1 lives in the detail pane, so the list's title is text. */
  asH1: boolean;
  /** The existing Add Dog action; omitted when the viewer cannot add dogs. */
  onAddDog: (() => void) | undefined;
  /** A list-pane control that sits beside Add Dog. */
  extra?: React.ReactNode;
}

/** The list's own title, with Add Dog beside it, so the page opens on what it is and its main action. */
export const DogsListHeading: React.FC<DogsListHeadingProps> = ({
  title,
  asH1,
  onAddDog,
  extra,
}) => {
  const Title = asH1 ? 'h1' : 'p';
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <Title className="m-0 text-2xl font-semibold text-foreground">{title}</Title>
      <div className="flex flex-wrap items-center gap-1">
        {extra}
        {onAddDog && (
          <Button className="h-11 shrink-0" onClick={onAddDog}>
            <Plus className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Add Dog
          </Button>
        )}
      </div>
    </div>
  );
};
