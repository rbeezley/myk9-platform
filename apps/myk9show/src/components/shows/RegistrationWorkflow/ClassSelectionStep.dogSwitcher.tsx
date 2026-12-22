import React from 'react';
import { Button } from '@/components/ui/button';
import { TabsList } from '@/components/ui/tabs';
import { cn } from '@/lib/utils';

/*
 * MYK9-3296: which dog is being entered must stay on screen. A tall screen pins the dog
 * buttons; a short one (a small phone, or large text) pins the heading instead, with a way
 * back to the buttons, so the two never take the space together.
 */
const BELOW_HEADER = 'top-[var(--registration-header-height,0px)]';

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
        onSwitchDog &&
          `[@media(max-height:700px)]:sticky [@media(max-height:700px)]:z-30 [@media(max-height:700px)]:bg-background ${BELOW_HEADER}`
      )}
    >
      <h3 className="min-w-0 break-words text-lg font-semibold">Classes for {dogName}</h3>
      {onSwitchDog && (
        <Button
          type="button"
          variant="link"
          className="h-auto min-h-11 px-0 [@media(min-height:701px)]:hidden"
          onClick={onSwitchDog}
        >
          Switch dog
        </Button>
      )}
    </div>
  );
}

export const DogSwitcher = React.forwardRef<HTMLDivElement, { children: React.ReactNode }>(
  function DogSwitcher({ children }, ref) {
    return (
      <div
        ref={ref}
        className={cn(
          'bg-background py-2 [@media(min-height:701px)]:sticky [@media(min-height:701px)]:z-30',
          BELOW_HEADER
        )}
      >
        <p className="mb-1 text-sm text-muted-foreground">Choosing for</p>
        <TabsList
          aria-label="Choosing classes for"
          className="flex h-auto max-h-[25dvh] flex-wrap justify-start gap-2 overflow-y-auto border-0 bg-transparent p-0"
        >
          {children}
        </TabsList>
      </div>
    );
  }
);
