import React from 'react';
import { Button } from '@/components/ui/button';
import { TabsList } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

/*
 * MYK9-3296: which dog is being entered must stay on screen. With several dogs the one-line
 * heading pins and leads back to the dog buttons; the buttons scroll away, so any number of
 * them never covers the classes.
 */
export function ClassStepHeading({
  dogName,
  onSwitchDog,
}: {
  dogName: string;
  /** Null with one dog: there is nothing to switch to. */
  onSwitchDog: (() => void) | null;
}) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-3',
        onSwitchDog && 'sticky top-[var(--registration-header-height,0px)] z-30 bg-background'
      )}
    >
      <h3 className="min-w-0 break-words text-lg font-semibold">Classes for {dogName}</h3>
      {onSwitchDog && (
        <Button type="button" variant="link" className="h-auto min-h-11 px-0" onClick={onSwitchDog}>
          Switch dog
        </Button>
      )}
    </div>
  );
}

export const DogSwitcher = React.forwardRef<HTMLDivElement, { children: React.ReactNode }>(
  function DogSwitcher({ children }, ref) {
    return (
      <div ref={ref} className="scroll-mt-[var(--registration-header-height,0px)] py-2">
        <p className="mb-1 text-sm text-muted-foreground">Choosing for</p>
        <TabsList
          aria-label="Choosing classes for"
          className="flex h-auto flex-wrap justify-start gap-2 border-0 bg-transparent p-0"
        >
          {children}
        </TabsList>
      </div>
    );
  }
);
