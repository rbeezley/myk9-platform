/**
 * Find a class that is not on this device by its id (MYK9-2933).
 *
 * With `features.replicationSkipPastShows` on, a device leaves a completed show's trials and
 * classes out of its first sync. A saved scoring link to such a class lands on a device that
 * has never opened the show, so "the classes replica synced and the class is not there" no
 * longer proves the class does not exist. This asks the server which trial and show the class
 * belongs to and downloads that trial's scope.
 *
 * - `found`: the class's trial and classes were downloaded; read the local row again.
 * - `missing`: the server has no such class (or the skip is off, so the replica was complete).
 * - `unavailable`: offline or a request failed; the class may exist, so do not say it is gone.
 */
import { features } from '@/config/features';
import { supabaseScreen as supabase } from './supabaseBackground';
import { replicatedClassesTable, type ReplicatedClass } from './ReplicatedClassesTable';
import { replicatedTrialsTable } from './ReplicatedTrialsTable';

export type ClassHydration = 'found' | 'missing' | 'unavailable';

interface ClassParents {
  trial_id: string | null;
  trials: { show_id: string | null } | Array<{ show_id: string | null }> | null;
}

export async function hydrateClassScope(
  classId: string,
  online: boolean = typeof navigator === 'undefined' || navigator.onLine
): Promise<ClassHydration> {
  if (!features.replicationSkipPastShows) return 'missing';
  if (!online) return 'unavailable';
  try {
    const { data, error } = await supabase
      .from('classes')
      .select('trial_id, trials(show_id)')
      .eq('id', classId)
      .maybeSingle();
    if (error) return 'unavailable';
    const row = data as ClassParents | null;
    if (!row?.trial_id) return 'missing';
    const trial = Array.isArray(row.trials) ? row.trials[0] : row.trials;
    const showId = trial?.show_id;
    if (!showId) return 'unavailable';
    const trials = await replicatedTrialsTable.sync(showId);
    if (!trials.success) return 'unavailable';
    const classes = await replicatedClassesTable.sync(row.trial_id);
    return classes.success ? 'found' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}

/** The class from the device, or, when it is absent, from the server's trial scope (above). */
export async function getClassHydrating(
  classId: string
): Promise<{ cls: ReplicatedClass | null; hydration: ClassHydration }> {
  const local = await replicatedClassesTable.getClassById(classId);
  if (local) return { cls: local, hydration: 'found' };
  const hydration = await hydrateClassScope(classId);
  const cls = hydration === 'found' ? await replicatedClassesTable.getClassById(classId) : null;
  return { cls, hydration };
}
