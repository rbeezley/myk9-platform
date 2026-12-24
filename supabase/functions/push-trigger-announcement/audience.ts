import type { SupabaseClient } from 'npm:@supabase/supabase-js@2.49.1';

import type { EntryAudienceRow, RolePersonRow } from '../_shared/entryAudience.ts';
import { assertAudienceQuerySucceeded } from '../_shared/fanoutErrors.ts';
import { applyActiveRoleValidity } from '../_shared/roleValidity.ts';

// PostgREST silently caps every response at max_rows (supabase/config.toml:
// 1000), so one unpaged read left every entry past it without a push
// (MYK9-3453). Paging stops only on an EMPTY page, so a lower server cap still
// reads every row, and the id cursor cannot skip rows when entries change
// between pages.
const PAGE_SIZE = 1000;

interface PageResult {
  data: unknown;
  error: { message: string } | null;
}

async function readAllById<Row>(
  label: string,
  fetchPage: (afterId: string | null) => PromiseLike<PageResult>
): Promise<Row[]> {
  const rows: Row[] = [];
  let cursor: string | null = null;
  for (;;) {
    const { data, error } = await fetchPage(cursor);
    if (error) {
      console.error(`push-trigger-announcement: ${label} query failed`, error.message);
    }
    assertAudienceQuerySucceeded(error);
    const page = (data ?? []) as Array<Row & { id: string }>;
    if (page.length === 0) return rows;
    const lastId = page[page.length - 1].id;
    // A cursor that does not move would page forever; refuse rather than guess.
    if (typeof lastId !== 'string' || (cursor !== null && lastId <= cursor)) {
      assertAudienceQuerySucceeded(new Error(`${label} cursor did not advance`));
    }
    rows.push(...page);
    cursor = lastId;
  }
}

/**
 * Accounts to notify for a show-wide announcement: everyone on a live entry
 * (owner, co-owner, handler, matching send-targeted-message) plus everyone
 * holding an active role on the show, minus the author.
 */
export async function resolveAnnouncementAudience(
  supabase: SupabaseClient,
  showId: string,
  authorId: string
): Promise<string[]> {
  const [exhibitors, officials] = await Promise.all([
    readAllById<EntryAudienceRow>('exhibitor', afterId => {
      let query = supabase
        .from('entries')
        .select(
          'id, dog:dogs(owner:people!owner_id(auth_user_id), co_owner:people!co_owner_id(auth_user_id)), handler:people!handler_id(auth_user_id)'
        )
        .eq('show_id', showId)
        .is('deleted_at', null)
        .not('entry_status', 'in', '("withdrawn","scratched","absent")');
      if (afterId !== null) query = query.gt('id', afterId);
      return query.order('id', { ascending: true }).limit(PAGE_SIZE);
    }),
    readAllById<RolePersonRow>('official', afterId => {
      let query = applyActiveRoleValidity(
        supabase.from('user_roles').select('id, person:people!user_id(auth_user_id)')
      ).eq('show_id', showId);
      if (afterId !== null) query = query.gt('id', afterId);
      return query.order('id', { ascending: true }).limit(PAGE_SIZE);
    }),
  ]);

  const audience = new Set<string>();
  for (const entry of exhibitors) {
    for (const authUserId of [
      entry.dog?.owner?.auth_user_id,
      entry.dog?.co_owner?.auth_user_id,
      entry.handler?.auth_user_id,
    ]) {
      if (authUserId) audience.add(authUserId);
    }
  }
  for (const role of officials) {
    const authUserId = role.person?.auth_user_id;
    if (authUserId) audience.add(authUserId);
  }
  audience.delete(authorId);
  return [...audience];
}
