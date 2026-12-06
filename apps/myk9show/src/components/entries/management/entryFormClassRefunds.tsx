import type { EntryManagementEntry } from '@/types/entry-management-types';
import { entryFormClassRefundLabels } from './entryFormClassRefundLabels';

/** MYK9-2828: under the form's "$30.00 refunded", which class each desk refund was for. */
export function EntryFormClassRefunds({ entries }: { entries: readonly EntryManagementEntry[] }) {
  const labels = entryFormClassRefundLabels(entries);
  if (labels.length === 0) return null;
  return (
    <ul className="text-xs text-muted-foreground" aria-label="Class refunds">
      {labels.map((label, index) => (
        <li key={`${index}:${label}`}>{label}</li>
      ))}
    </ul>
  );
}
