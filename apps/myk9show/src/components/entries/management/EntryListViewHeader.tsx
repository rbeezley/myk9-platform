import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { EntryFormsViewSwitch } from './EntryFormsViewSwitch';
import { ENTRY_LIST_LABELS } from './entryManagementViews';
import type {
  EntryManagementCockpitState,
  EntryManagementException,
} from './entryManagementCockpitParams';

/** Lists whose pane already renders its own heading; a second one would read twice. */
const PANE_HAS_OWN_TITLE: ReadonlySet<EntryManagementException> = new Set([
  'pulls',
  'move-ups',
  'registration-needed',
]);

/**
 * The row above an Entries view. The forms, the Check-in desk and the Waitlist are a persistent
 * set (`EntryFormsViewSwitch`, MYK9-3588, MYK9-3712; the desk draws its own, beside its
 * progress). The other lists, opened from the header Actions menu (Pulls, Move-ups, Registration
 * number needed; MYK9-1594), swap the whole pane, so this says which one you are in and the way
 * back. Panes that already carry a heading get only the way back.
 * The way back is a link to this same page with no list named: a real history entry, so the
 * browser's Back returns to the list.
 */
export function EntryListViewHeader({
  showId,
  state,
}: {
  showId: string;
  state: Pick<EntryManagementCockpitState, 'tab' | 'exception'>;
}) {
  if (state.tab === 'registrations') {
    return <EntryFormsViewSwitch showId={showId} current="forms" />;
  }
  if (state.tab !== 'exceptions' || state.exception === 'check-in') return null;
  if (state.exception === 'waitlist') {
    return <EntryFormsViewSwitch showId={showId} current="waitlist" />;
  }
  const { exception } = state;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {!PANE_HAS_OWN_TITLE.has(exception) && (
        <h2 className="text-xl font-semibold">{ENTRY_LIST_LABELS[exception]}</h2>
      )}
      <Button asChild variant="outline" className="min-h-11 gap-2">
        <Link to={{ search: '' }}>
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to entry forms
        </Link>
      </Button>
    </div>
  );
}
