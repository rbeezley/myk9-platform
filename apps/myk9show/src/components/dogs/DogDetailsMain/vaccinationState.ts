import { parseHealthDate } from '@/components/dogs/DogDetails/HealthRecords/healthDateOnly';
import type { VaccinationRecord } from '@/types/health';

export type VaccinationState = 'Current' | 'Expiring soon' | 'Expired';

/** The window the health records already call "due soon". */
const SOON_DAYS = 30;

/** A vaccine is good through its expiry day. Dates are calendar days, never UTC instants. */
export function vaccinationState(expirationDate: string, now: Date): VaccinationState {
  const expires = parseHealthDate(expirationDate);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (expires < today) return 'Expired';
  const soon = new Date(today.getFullYear(), today.getMonth(), today.getDate() + SOON_DAYS);
  return expires <= soon ? 'Expiring soon' : 'Current';
}

/** One row per vaccine: a replaced shot must not read as an expired one. */
export function latestByVaccine(records: VaccinationRecord[]): VaccinationRecord[] {
  const latest = new Map<string, VaccinationRecord>();
  const order = (r: VaccinationRecord) => `${r.expiration_date ?? ''}|${r.date_given}`;
  for (const record of records) {
    const key = record.vaccine_name.trim().toLowerCase();
    const held = latest.get(key);
    if (!held || order(record) > order(held)) latest.set(key, record);
  }
  return [...latest.values()].sort((a, b) => a.vaccine_name.localeCompare(b.vaccine_name));
}
