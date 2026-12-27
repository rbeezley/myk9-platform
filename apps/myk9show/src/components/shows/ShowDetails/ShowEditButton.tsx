import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SHOW_EDIT_LABEL } from '@/components/shows/showEditRoutes';

/**
 * The one visible way into the show's settings, beside the show's name on every management tab
 * (MYK9-3656, owner 2026-12-27; this replaces the menu item and the Details tab's button).
 */
// INTENT: a new secretary must not have to open a menu to find judges, fees, limits or the premium.
export function ShowEditButton({ onClick }: { onClick: () => void }) {
  return (
    <Button type="button" size="touch" className="gap-2 max-sm:w-full" onClick={onClick}>
      <Pencil className="h-4 w-4" aria-hidden="true" />
      {SHOW_EDIT_LABEL}
    </Button>
  );
}
