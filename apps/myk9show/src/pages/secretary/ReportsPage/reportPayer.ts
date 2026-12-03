import { personName } from '@/hooks/entryDisplayNames';
import type { ReportDbEntry, ReportEntry } from '@/lib/reports/types';

/**
 * MYK9-2723: the person the entry's money sits on. The entry form's
 * `handler_id` wins; only an entry that truly has no form is its own payer.
 * Resolved by id, so two people with the same name stay apart and a handler who
 * is not the payer never gets a section.
 *
 * An entry that HAS a form whose payer could not be read (the enrollment read
 * failed, e.g. offline) is NOT formless: crediting its handler would split one
 * payer's money across several people. It keeps the form's id as its grouping
 * key (`registration:<id>`), so the same form's lines stay together, and prints under a
 * neutral label until the payer is known.
 */
export function resolveReportPayer(
  entry: ReportDbEntry,
  handlerName: string
): Pick<ReportEntry, 'payerId' | 'payerName'> {
  const ownHandlerId = typeof entry.handler_id === 'string' ? entry.handler_id : null;
  const formPayerId = entry.registration?.handler_id ?? null;
  const formId = typeof entry.registration_id === 'string' ? entry.registration_id : null;

  if (formPayerId) {
    const payerName =
      personName(entry.registration?.payer) ?? (formPayerId === ownHandlerId ? handlerName : null);
    return { payerId: formPayerId, ...(payerName ? { payerName } : {}) };
  }
  if (formId) return { payerId: `registration:${formId}` };

  return {
    ...(ownHandlerId ? { payerId: ownHandlerId } : {}),
    ...(handlerName ? { payerName: handlerName } : {}),
  };
}
