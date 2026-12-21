import { ChevronDown, Printer } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import type { SyncableTrial } from '@/store/trial-store-types';

import { trialLabelOf } from './buildResultsClassRows';

// The chooser's label may wrap at 320 px (it measured 349 px on one line), so it never pushes the
// page sideways; it keeps the 44 px floor and the chevron stays visible beside the last line.
const CHOOSER_CLASS = 'h-auto min-h-11 max-w-full gap-2 whitespace-normal py-2 text-left';

/**
 * The after-show packet on Finish (MYK9-3249): one control. One trial keeps the direct button; with
 * several, the button opens a labelled choice of trial, and each choice opens the existing packet
 * flow for exactly that trial.
 */
export function AfterShowPacketControl({
  trials,
  onOpen,
}: {
  trials: readonly SyncableTrial[];
  onOpen: (trialId: string) => void;
}) {
  if (trials.length === 0) return null;
  if (trials.length === 1) {
    const [only] = trials;
    return (
      <Button
        type="button"
        variant="outline"
        className="min-h-11 gap-2"
        onClick={() => onOpen(only!.id)}
      >
        <Printer className="h-4 w-4" aria-hidden="true" />
        After-show packet
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild nativeButton>
        <Button type="button" variant="outline" className={CHOOSER_CLASS}>
          <Printer className="h-4 w-4" aria-hidden="true" />
          <span className="min-w-0">After-show packet: choose trial</span>
          <ChevronDown className="h-4 w-4" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64">
        {trials.map(trial => (
          <DropdownMenuItem key={trial.id} className="min-h-11" onClick={() => onOpen(trial.id)}>
            {`After-show packet: ${trialLabelOf(trial)}`}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
