import { personName } from '@/hooks/entryDisplayNames';
import type { ReportDbEntry, ReportEntry } from '@/lib/reports/types';

/**
 * MYK9-2723: the person the entry's money sits on. The entry form's
 * `handler_id` wins; an entry with no form is its own payer. Resolved by id, so
 * two people with the same name stay apart and a handler who is not the payer
 * never gets a section.
 */
export function resolveReportPayer(
  entry: ReportDbEntry,
  handlerName: string
): Pick<ReportEntry, 'payerId' | 'payerName'> {
  const ownHandlerId = typeof entry.handler_id === 'string' ? entry.handler_id : null;
  const formPayerId = entry.registration?.handler_id ?? null;
  const payerId = formPayerId ?? ownHandlerId;
  const payerName =
    (formPayerId ? personName(entry.registration?.payer) : null) ??
    (!formPayerId || formPayerId === ownHandlerId ? handlerName : null);
  return {
    ...(payerId ? { payerId } : {}),
    ...(payerName ? { payerName } : {}),
  };
}
