/**
 * MYK9-3408: the desk's receipt for a mailed entry filed into a random draw. Nothing is entered
 * or paid yet, so it lists what went in and leaves the exits to the wizard's `ReceiptExits`.
 */
import { Link } from 'react-router-dom';
import { CheckCircle } from 'lucide-react';
import { useDogStoreCompat } from '@/hooks/useDogStoreCompat';
import { useClassStoreCompat } from '@/hooks/useClassStoreCompat';
import { useTrialStore } from '@/store/trialStore';
import { getDogDisplayName } from '@/types/dog-types';
import { getEntryManagementHref } from '@/features/entry-operations/entryAttentionRoutes';
import { DESK_DRAW_FILED_MESSAGE } from '@/features/registration/submitEntryDrawRequests';
import type { HandledDraftClass } from '@/hooks/pruneFiledDogsFromDraft';

export interface DrawFiledReceiptProps {
  showId: string;
  filed: HandledDraftClass[];
}

export function DrawFiledReceipt({ showId, filed }: DrawFiledReceiptProps) {
  const { dogs } = useDogStoreCompat();
  const { classes = [] } = useClassStoreCompat();
  const trials = useTrialStore(s => s.trials);

  const lines = filed.map(({ dogId, classId }) => {
    const dog = dogs.find(d => d.id === dogId);
    const cls = classes.find(c => c.id === classId);
    // Two trials can offer a class of the same name (MYK9-832), so name the trial too.
    const trial = trials.find(t => t.id === cls?.trialId);
    return {
      key: `${dogId}:${classId}`,
      dog: dog ? getDogDisplayName(dog) : 'Dog',
      className: [trial?.name, cls?.className || 'Class'].filter(Boolean).join(' · '),
    };
  });

  return (
    <div className="space-y-6">
      <div className="py-6 text-center">
        <CheckCircle className="mx-auto mb-4 h-16 w-16 text-success" />
        <h2 className="mb-2 text-2xl font-bold">Mailed entry is in the draw</h2>
        <p role="status" className="mx-auto max-w-prose text-muted-foreground">
          {DESK_DRAW_FILED_MESSAGE}
        </p>
      </div>
      <ul className="divide-y divide-border rounded-md border border-border">
        {lines.map(line => (
          <li key={line.key} className="flex flex-wrap justify-between gap-2 px-4 py-3 text-sm">
            <span className="font-medium">{line.dog}</span>
            <span className="text-muted-foreground">{line.className}</span>
          </li>
        ))}
      </ul>
      <Link
        to={getEntryManagementHref({ showId, tab: 'waitlist' })}
        // MYK9-1973: every wizard link opens in a new tab, so the receipt stays put.
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex min-h-11 items-center text-sm font-medium underline underline-offset-4"
      >
        View requests on the Waitlist tab
      </Link>
    </div>
  );
}
