-- MYK9-3201: private operator notes on support tickets.
--
-- Until now every operator entry on a ticket was a reply: the ticket owner could
-- read it, and trg_notify_support_message emailed and pushed it to her. The
-- operator had nowhere to write a note to himself (what he checked, what he is
-- waiting on, which Linear issue the ticket became).
--
-- A private note is a support_ticket_messages row with is_private_note = true.
-- The database, not the screen, keeps it from the owner:
--   1. Only a site admin can see a note. The owner's select policy branch
--      excludes notes, so a direct PostgREST query never returns one.
--   2. Only an operator row can be a note (CHECK), and the owner's insert branch
--      requires is_private_note = false, so an owner cannot write one either.
--   3. The owner's update branch excludes notes (her client marks messages read
--      by update), and is_private_note can never change after insert, so a reply
--      cannot be turned into a note or a note into a reply.
--   4. trg_notify_support_message does not fire for a note, so a note sends no
--      email and no push to anyone. This holds with the deployed edge function
--      as it is: it is never called.
--
-- Not changed here, deliberately: public.support_triage_send_operator_reply.
-- Its guard refuses when any message is newer than the exhibitor message it
-- answers, notes included, so once the operator has written a note after the
-- exhibitor's latest message the triage run drafts but never auto-sends a canned
-- reply on that ticket. A human looking at a ticket outranks an automated answer.
--
-- Rollout: the column defaults to false, so every existing row and every client
-- that does not know the column keeps today's behaviour. The app and triage
-- changes that read or write the column ship in a later PR, after this push.

begin;

alter table public.support_ticket_messages
  add column if not exists is_private_note boolean not null default false;

alter table public.support_ticket_messages
  drop constraint if exists support_ticket_messages_private_note_is_operator;
alter table public.support_ticket_messages
  add constraint support_ticket_messages_private_note_is_operator
  check (not is_private_note or is_from_operator);

comment on column public.support_ticket_messages.is_private_note is
  'MYK9-3201: an operator-only note. Never visible to the ticket owner (RLS), never emailed or pushed (trg_notify_support_message skips it), never changes ticket status. Fixed at insert.';

-- 1. Select: site admins see everything; the owner sees her ticket's messages
--    except notes.
drop policy if exists "support_ticket_messages_select_owner_or_site_admin"
  on public.support_ticket_messages;
create policy "support_ticket_messages_select_owner_or_site_admin"
  on public.support_ticket_messages
  for select
  to authenticated
  using (
    (select public.is_site_admin())
    or (
      is_private_note = false
      and exists (
        select 1
        from public.support_tickets t
        where t.id = support_ticket_messages.ticket_id
          and t.owner_id = (select auth.uid())
      )
    )
  );

-- 2. Insert: the owner branch (from 20260706120000) now also states
--    is_private_note = false. The operator branch is unchanged, so a site admin
--    may insert a reply or a note.
drop policy if exists "support_ticket_messages_insert_owner_or_site_admin"
  on public.support_ticket_messages;
create policy "support_ticket_messages_insert_owner_or_site_admin"
  on public.support_ticket_messages
  for insert
  to authenticated
  with check (
    sender_id = (select auth.uid())
    and (
      (
        is_from_operator = false
        and is_private_note = false
        and exists (
          select 1
          from public.support_tickets t
          where t.id = support_ticket_messages.ticket_id
            and t.owner_id = (select auth.uid())
        )
      )
      or (
        is_from_operator = true
        and (select public.is_site_admin())
        and exists (
          select 1
          from public.support_tickets t
          where t.id = support_ticket_messages.ticket_id
        )
      )
    )
  );

-- 3. Update (marking read): the owner can no longer touch a note.
drop policy if exists "support_ticket_messages_update_owner_or_site_admin"
  on public.support_ticket_messages;
create policy "support_ticket_messages_update_owner_or_site_admin"
  on public.support_ticket_messages
  for update
  to authenticated
  using (
    (select public.is_site_admin())
    or (
      is_private_note = false
      and exists (
        select 1
        from public.support_tickets t
        where t.id = support_ticket_messages.ticket_id
          and t.owner_id = (select auth.uid())
      )
    )
  )
  with check (
    (select public.is_site_admin())
    or (
      is_private_note = false
      and exists (
        select 1
        from public.support_tickets t
        where t.id = support_ticket_messages.ticket_id
          and t.owner_id = (select auth.uid())
      )
    )
  );

-- is_private_note joins the columns no update may change. Body copied from the
-- only definition (20260705013523_support_tickets.sql), plus the new column.
create or replace function public.restrict_support_message_update_columns()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if old.ticket_id is distinct from new.ticket_id
    or old.sender_id is distinct from new.sender_id
    or old.body is distinct from new.body
    or old.is_from_operator is distinct from new.is_from_operator
    or old.is_private_note is distinct from new.is_private_note
    or old.created_at is distinct from new.created_at
  then
    raise exception 'Only read_at may be updated on support_ticket_messages';
  end if;

  return new;
end;
$$;

revoke all on function public.restrict_support_message_update_columns() from public, anon, authenticated;

-- 4. A note never reaches push-trigger-support-message.
drop trigger if exists trg_notify_support_message on public.support_ticket_messages;
create trigger trg_notify_support_message
  after insert on public.support_ticket_messages
  for each row
  when (not new.is_private_note)
  execute function public.notify_support_message();

notify pgrst, 'reload schema';

commit;
