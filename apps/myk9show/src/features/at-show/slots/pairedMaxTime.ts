/**
 * A combined A & B card shows one max time, but each section saves its own (MYK9-2859).
 * Set Max Time writes both, so they normally agree; when they do not (set separately, or
 * one section never set) the card must say so instead of passing section A's time off as both.
 */
import type { ReplicatedClass } from '@/services/replication/ReplicatedClassesTable';
import { classTimeDisplay } from './classRequirementsFromClass';

/** "A 3:00 · B Not set" when the sections differ; null when they agree or B is unknown. */
export function differingSectionTimes(
  sectionA: ReplicatedClass | null,
  sectionB: ReplicatedClass | null,
  perArea: boolean
): string | null {
  if (!sectionA || !sectionB) return null;
  const a = classTimeDisplay(sectionA, perArea, '').value;
  const b = classTimeDisplay(sectionB, perArea, '').value;
  return a === b ? null : `A ${a} · B ${b}`;
}
