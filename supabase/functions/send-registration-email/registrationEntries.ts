export const REGISTRATION_ENTRIES_SELECT =
  'armband, entry_status, dog_id, class_id, dog:dogs(call_name), class:classes(name)' as const;

/** The secretary has accepted these (the statuses the app's getEntryStatusKind reads as accepted or past it). */
const ACCEPTED_STATUSES = new Set([
  'accepted',
  'confirmed',
  'paid',
  'scheduled',
  'move-up-requested',
  'checked-in',
  'at-gate',
  'in-ring',
  'competing',
  'completed',
]);

/** These will not run, so they have no number and none is coming. */
const REMOVED_STATUSES = new Set([
  'withdrawn',
  'cancelled',
  'not_accepted',
  'rejected',
  'promotion-expired',
  'scratched',
  'absent',
  'moved',
]);

interface RegistrationEntryRow {
  armband: string | null;
  entry_status?: string | null;
  dog_id?: string | null;
  class_id?: string | null;
  dog: { call_name: string | null } | null;
  class: { name: string | null } | null;
}

/**
 * The email rows; each class names its confirmed judge when `judgeByClass` has one (MYK9-1999).
 * An accepted entry takes its number from the dog's `armbands` row (`armbandByDog`): the receipt
 * is asked for before the number has been copied onto the entry rows (MYK9-3553). An entry still
 * waiting on the secretary shows no number.
 */
export function mapRegistrationEntries(
  entries: RegistrationEntryRow[],
  judgeByClass: ReadonlyMap<string, string> = new Map(),
  armbandByDog: ReadonlyMap<string, string> = new Map()
) {
  return entries.map(entry => {
    const status = entry.entry_status ?? '';
    const decision = ACCEPTED_STATUSES.has(status)
      ? ('accepted' as const)
      : REMOVED_STATUSES.has(status)
        ? ('removed' as const)
        : undefined;
    const armband =
      decision === 'accepted'
        ? (((entry.dog_id && armbandByDog.get(entry.dog_id)) || entry.armband) ?? undefined)
        : undefined;
    return {
      dogName: entry.dog?.call_name || 'Unknown',
      className: entry.class?.name || 'Unknown',
      armband,
      decision,
      judgeName: (entry.class_id && judgeByClass.get(entry.class_id)) || null,
    };
  });
}
