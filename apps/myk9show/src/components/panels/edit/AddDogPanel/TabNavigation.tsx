import React from 'react';
import { TabsList, TabsTrigger } from '@/components/ui/tabs';
import { CheckCircle, AlertCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

interface TabNavigationProps {
  /** The Essential tab holds the only required fields — a check means "done". */
  isBasicValid: boolean;
  /** Essential has a visible validation error (a refused Next or Add Dog); the only time it is red. */
  basicHasError?: boolean | undefined;
  /** Only a *started* (non-empty) registration set can be "complete" or
   *  "incomplete". Empty = untouched, no indicator. */
  hasRegistrations: boolean;
  isRegistrationValid: boolean;
  /**
   * Inline (MYK9-1081): below `sm` the three labels must fit a 375px slide-out,
   * so the decorative icons drop and the text steps down and may wrap. Measured
   * in Montserrat at 375px: the default strip overflows "Registration" by 3px
   * and "Optional details" by 15px into its neighbours; this fits with 5px spare.
   * MYK9-1121: the green check is then a corner badge below `sm`. In the row it
   * was a flex item that shrank to 2px at 375px and 0px at 320px, so the "done"
   * mark vanished exactly where the label already left no room for it. The label stays at `text-xs` (14px, the app's floor, INTENT.md); the
   * strip's columns flex instead so "Registration" fits a 320px strip.
   */
  compact?: boolean | undefined;
}

// The open tab is the heavy underline and bold dark text; the rest stay muted. Colour alone never
// marks it, and the brand terracotta is never the label colour, so it cannot read as an error
// (MYK9-2993). Overrides the shared trigger's pill (aria-selected:bg/text/shadow).
const TAB_TRIGGER_BASE = cn(
  'flex items-center justify-center gap-2 rounded-none border-b-[3px] border-transparent',
  'transition-colors duration-200',
  'aria-selected:border-primary aria-selected:bg-transparent aria-selected:font-bold',
  'aria-selected:text-foreground aria-selected:shadow-none'
);

const COMPACT_TRIGGER = cn(
  'relative gap-1 px-0 text-xs leading-tight whitespace-normal text-center',
  'min-[360px]:px-1',
  'sm:gap-2 sm:px-4 sm:text-sm'
);
// "Registration" is one unbreakable word, so its tab takes its width and the two
// that can wrap share the rest; equal thirds left it 4px short at 320px.
const COMPACT_STRIP = 'grid-cols-[auto_1fr_1fr] sm:grid-cols-3';
const COMPACT_CHECK = 'absolute right-0.5 top-0 h-3 w-3 sm:static sm:h-4 sm:w-4';

export const TabNavigation: React.FC<TabNavigationProps> = ({
  isBasicValid,
  basicHasError = false,
  hasRegistrations,
  isRegistrationValid,
  compact = false,
}) => {
  // A green check reads as "this section is done". Only show it where "done"
  // is meaningful: the required Essential tab, and a registration the user has
  // actually started and completed. The Optional tab never earns a check —
  // there is nothing there to complete (4.E: no false "complete" on untouched
  // tabs). Red only flags a *started-but-incomplete* registration.
  const showRegistrationCheck = hasRegistrations && isRegistrationValid;
  const showRegistrationError = hasRegistrations && !isRegistrationValid;
  const trigger = cn(TAB_TRIGGER_BASE, compact && COMPACT_TRIGGER);
  const check = cn(
    'text-emerald-500 animate-in zoom-in-0 duration-200',
    compact ? COMPACT_CHECK : 'h-4 w-4'
  );
  return (
    <TabsList
      className={cn(
        'grid w-full grid-cols-3 gap-0 rounded-none border-b border-border bg-transparent p-0',
        compact && COMPACT_STRIP
      )}
    >
      <TabsTrigger
        value="registration"
        className={cn(
          trigger,
          showRegistrationError && 'text-destructive aria-selected:text-destructive'
        )}
      >
        <span>Registration</span>
        {showRegistrationCheck && <CheckCircle className={check} aria-hidden />}
        {showRegistrationCheck && <span className="sr-only">complete</span>}
      </TabsTrigger>
      <TabsTrigger
        value="basic"
        className={cn(trigger, basicHasError && 'text-destructive aria-selected:text-destructive')}
      >
        {basicHasError && <AlertCircle className="h-4 w-4 shrink-0" aria-hidden />}
        <span>Essential</span>
        {basicHasError && <span className="sr-only">needs attention</span>}
        {isBasicValid && !basicHasError && <CheckCircle className={check} aria-hidden />}
        {isBasicValid && !basicHasError && <span className="sr-only">complete</span>}
      </TabsTrigger>
      <TabsTrigger value="optional" className={trigger}>
        <span>Optional details</span>
      </TabsTrigger>
    </TabsList>
  );
};
