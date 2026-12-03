import { personName } from '@/hooks/entryDisplayNames';
import type { ReportDbEntry, ReportEntry } from '@/lib/reports/types';

/**
 * MYK9-2723: the person the entry's money sits on, keyed and named by the same
 * person id, never by handler free text.
 *
 * - The entry form's `handler_id` wins; its name is the joined `registration.payer`.
 * - An entry with no form is its own payer: the id is `entries.handler_id`, the
 *   name is that handler's person row (`handler_person`).
 * - An entry that HAS a form whose payer could not be read (the enrollment read
 *   failed, e.g. offline) is not formless: it keeps the form as its key
 *   (`registration:<id>`) so one form's lines stay together, with no name.
 *
 * A missing person row yields the id with no name; the report then prints a
 * neutral label rather than guess one.
 */
export function resolveReportPayer(
  entry: ReportDbEntry
): Pick<ReportEntry, 'payerId' | 'payerName'> {
  const formPayerId = entry.registration?.handler_id ?? null;
  if (formPayerId) {
    const payerName = personName(entry.registration?.payer);
    return { payerId: formPayerId, ...(payerName ? { payerName } : {}) };
  }

  const formId = typeof entry.registration_id === 'string' ? entry.registration_id : null;
  if (formId) return { payerId: `registration:${formId}` };

  const ownHandlerId = typeof entry.handler_id === 'string' ? entry.handler_id : null;
  if (!ownHandlerId) return {};
  const payerName = personName({
    first_name: entry.handler_person?.first_name ?? null,
    last_name: entry.handler_person?.last_name ?? null,
  });
  return { payerId: ownHandlerId, ...(payerName ? { payerName } : {}) };
}
