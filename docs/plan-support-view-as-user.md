# Support: "see what they see" read-only view (MYK9-2399)

> **Status:** Active

Tracking: MYK9-2399 (related: MYK9-1208 step-up auth)

## Goal

When Julieanne, Laura or an exhibitor writes in with "it doesn't look right", the operator opens
the app as that person sees it, read-only, from their support ticket. No screenshot round-trip.

Owner decision already recorded (2026-11-25): yes, read-only, enforced on the server, every
session logged, and the person told on their ticket ("I looked at your screen to help").

## Non-goals

Acting on the person's behalf, editing their data, seeing card details (the app holds none;
Stripe does), live screen-sharing of their actual device, and any club-secretary use (operator
only, see Open choices).

## Duplication question

Does this duplicate an existing page? No: no surface shows another person's view. Entry points
are links on two existing pages (`SupportTicketThread` on the Support Inbox ticket, and the admin
user record via `useDeepLinkedUser`), not new pages. The only new screens are the banner and a
small "start viewing" confirm sheet.

## What exists on main today (checked 2026-12-23, `f254c4b6`)

- `admin:impersonate_user` is in `app_permissions` and `auth-types.ts`; nothing checks it.
  `AuditEventType.IMPERSONATE_START/END` exist in `audit-types.ts`, unused.
- Step-up auth (MYK9-1208/1461): `_shared/stepUpReauth.ts` reads the `amr` reauth time from the
  caller's JWT, 300 s window; client `StepUpReauthDialog` + `stepUpFetch`. Reuse as-is.
- `support_tickets(owner_id, show_id, ...)`, `support_ticket_messages(is_from_operator,
is_private_note, ...)`: the ticket note is an ordinary operator message, not a new table.
- No audit table fits (`permission_audit_log` is role changes); the old 2025
  `apps/myk9show/supabase/migrations` impersonation table was never applied to the unified project.
- Prod is Postgres 17.6. `authenticator` has no `pgrst.db_pre_request` yet. 506 of 576 public
  functions are SECURITY DEFINER, so grants alone cannot make the view read-only: a definer
  function writes with its owner's rights.
- The app reads through `@myk9/replication` into IndexedDB (`DatabaseManager`, `idb`), plus about
  60 `supabase.auth.getUser/getSession` call sites, two Realtime channels (live signal, show
  presence) and push registration.

## Design

### Where the token lives: a server-side read proxy (recommended)

A new edge function `support-view-proxy` holds the session. The operator's browser never receives
a token for the person. The viewer's Supabase client is pointed at
`/functions/v1/support-view-proxy` as its base URL and sends the operator's own JWT plus the
session id. For each request the proxy:

1. verifies the operator's JWT and that the session row is theirs, live and unexpired;
2. allows only `GET`/`HEAD` on `/rest/v1/<table>` and `POST /rest/v1/rpc/<fn>` for functions on a
   reviewed read allowlist; everything else (auth, storage, functions, realtime, other methods)
   is refused with 403 `support_view_read_only`;
3. forwards to PostgREST with a 5-minute token it mints for the person: `sub` = person,
   `role` = `support_viewer`, `support_view_sid` = session id;
4. strips `Prefer: return=*`/`tx=commit` style headers that could ask for writes.

Why not hand the browser a minted token: GoTrue would accept it on `/auth/v1/user` (email or
password change), Storage and Realtime do not run PostgREST's pre-request hook, and a leaked token
is the person's account for its lifetime. The proxy removes those surfaces instead of guarding
each one. Cost: every read takes one extra hop (about 50-150 ms) and counts as an edge invocation;
a support session is a few hundred requests.

### Read-only in the database (second layer, independent of the proxy)

Migration (its own PR, `db-push` rules):

- `CREATE ROLE support_viewer NOLOGIN; GRANT authenticated TO support_viewer; GRANT support_viewer
TO authenticator;` It inherits `authenticated` so every existing `TO authenticated` RLS policy
  and `auth.uid()` read behaves exactly as for the person.
- `public.support_view_pre_request()` set as `pgrst.db_pre_request`: when the JWT role is
  `support_viewer` it (a) checks the `support_view_sid` row is live, else raises, and (b) runs
  `set transaction_read_only = on`. That stops writes in SECURITY DEFINER functions too. For every
  other role it returns at once (one `current_setting` read; measure, it runs on every request).
- Restrictive deny policies `FOR INSERT, UPDATE, DELETE TO support_viewer USING (false)` on
  `storage.objects` and `realtime.messages`, in case a token ever reaches those services.
- `support_view_sessions(id, operator_id, viewed_user_id, ticket_id, reason, started_at,
expires_at, ended_at, end_reason, request_count)`, RLS: site admins read; no client writes
  (`REVOKE ALL ... FROM anon, authenticated`); rows written only by the edge functions.

### Starting and ending

`support-view-start` (edge function): caller has `admin:impersonate_user`; step-up reauth within
300 s; ticket id required and the ticket's `owner_id` is the person (see Open choices); creates
the session (15 min, renewable once with another step-up); posts the ticket note as an operator
message; returns the session id. `support-view-end` stamps `ended_at`. Expiry is enforced by the
proxy and by the pre-request hook, not by the client.

### The viewer in the app

A route `/support/view/:sessionId` opens in a new tab and boots the app in viewer mode before any
provider mounts:

- Supabase client built against the proxy; `auth.getUser/getSession` answered from the session
  (the person's id, name, roles as read through the proxy), so the ~60 call sites need no edits.
- Replication opens a per-session IndexedDB name and deletes it on exit or expiry; the operator's
  own offline store is untouched. `MutationManager` refuses every enqueue with "Read-only view".
- No Realtime channels, presence, push registration, peak-user heartbeat, preference writes,
  service-worker install or "last seen" stamps. Data refreshes on a Refresh button.
- Banner on every screen: "Viewing as <name>, read-only. Ends 3:45 PM. [Exit]". Save/submit
  buttons stay visible (so the operator sees what the person sees) but show a "Read-only view"
  toast instead of acting.
- Hidden: Account security (password, sign-in methods, step-up), Stripe customer portal links.

Nothing touches the person's devices: their IndexedDB, push subscriptions and sessions are never
read or written.

## Open choices for Richard

1. Who can use it: operator (site admin) only [recommended], or also club secretaries for
   their own exhibitors.
2. Where it starts: only from a support ticket [recommended; the note needs a ticket], or also
   from the admin user record with a typed reason.
3. The ticket note: posted automatically when viewing starts [recommended], or written by the
   operator.
4. Session length: 15 minutes, renew once [recommended].

## PR split

1. **Migration**: role, pre-request hook, restrictive policies, `support_view_sessions`, SQL
   behavioral tests (writes refused in a definer function, expired sid refused, other roles
   unaffected). Codex + `security-audit` diff. `db push` needs Richard's typed words.
2. **Edge functions**: `support-view-start`, `-end`, `-proxy` with method/path/RPC allowlist and
   tests. Codex + `security-audit`. `functions deploy` needs Richard's typed words.
3. **Viewer mode in the app**: route, boot flag, auth shim, per-session store, write refusal,
   banner, ticket and user-record links. Codex review.

## Testing

- SQL tests (CI): as `support_viewer`, INSERT/UPDATE/DELETE on a public table, a SECURITY DEFINER
  writer RPC, and `storage.objects` all fail; reads match the person's; an ended/expired sid fails;
  `authenticated` requests unaffected.
- Edge tests: every non-allowlisted path and method returns 403; operator without permission or
  without recent step-up refused; another operator's session refused.
- Unit: viewer boot never opens the operator's IndexedDB; enqueue refused; no channel created.
- Playwright on staging: open a seeded exhibitor's ticket, start viewing, walk My Shows, the show
  page and the entry wizard, try Save, exit; then confirm zero rows changed for that person and the
  ticket note is present.
- Measure the pre-request hook's cost on an ordinary request before and after.

## Phase 0 checks before code

- Minting: confirm the project's JWT signing setup (legacy secret vs signing keys). If signing
  keys, import an ES256 key as standby and rotate; the private key lives only as an edge secret.
- Confirm PostgREST on this project honours `pgrst.db_pre_request` set on `authenticator` and that
  `set transaction_read_only = on` inside it blocks a definer function's write (staging).
- List RPCs the exhibitor and secretary home screens call on boot; that list is the proxy
  allowlist, and any that write (heartbeats) are skipped in viewer mode.
