/**
 * MYK9-3045: save how a show accepts entries. A permission refusal can come back as success with no
 * row changed, so exactly one updated row is the only thing that counts as saved.
 */
import { supabase } from '@/lib/supabase';
import type { EntryMethod } from './useWaitListSwitch';

export async function saveEntryMethod(showId: string, method: EntryMethod): Promise<void> {
  const { data: updated, error } = await supabase
    .from('shows')
    .update({ entry_method: method })
    .eq('id', showId)
    .select('id');
  if (error) throw error;
  if (updated?.length !== 1) throw new Error('The entry method was not saved');
}
