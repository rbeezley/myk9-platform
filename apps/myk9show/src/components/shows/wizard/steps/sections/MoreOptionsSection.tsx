import React from 'react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { ChevronDown, HelpCircle } from 'lucide-react';
import type { ShowDraft } from '@/store/wizardStore';
interface MoreOptionsSectionProps {
  show: ShowDraft;
  onUpdate: (patch: Partial<ShowDraft>) => void;
}

/* ------------------------------------------------------------------ */
/*  More options — starting armband number.                            */
/*  It ships with a sensible default (armband 100), so it is           */
/*  collapsed by default: a first-time secretary can ignore it,        */
/*  and an experienced one can open and change it.                     */
/* ------------------------------------------------------------------ */

export const MoreOptionsSection: React.FC<MoreOptionsSectionProps> = ({ show, onUpdate }) => (
  <div className="border-t border-border">
    <Collapsible defaultOpen={false}>
      <CollapsibleTrigger className="text-foreground">
        <span className="flex items-center gap-2 text-sm">
          More options
          <span className="font-normal text-muted-foreground">Starting armband number</span>
        </span>
        <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="show-starting-armband" className="flex items-center gap-1.5">
              Starting Armband Number
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <HelpCircle className="h-3.5 w-3.5 text-muted-foreground cursor-help" />
                  </TooltipTrigger>
                  <TooltipContent side="top" className="max-w-xs">
                    <p>
                      First dog registered will receive this armband number. Subsequent dogs get
                      sequential numbers.
                    </p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </Label>
            <Input
              id="show-starting-armband"
              type="number"
              min={1}
              value={show.startingArmbandNumber ?? 100}
              onChange={e =>
                onUpdate({
                  startingArmbandNumber: parseInt(e.target.value, 10) || 100,
                })
              }
              className="border border-border bg-input rounded-md"
            />
          </div>
        </div>
      </CollapsibleContent>
    </Collapsible>
  </div>
);
