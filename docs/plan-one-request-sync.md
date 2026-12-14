# One "what changed?" request per sync pass

> **Status:** Active

Linear: MYK9-3017. Parent plan: `plan-show-day-db-load.md` (generalises Phase 4 item 1, which shipped for entries as MYK9-1369 and was tuned by MYK9-3031). Evidence: the 2026-12-13/14 Micro step series (delta reads 28% of DB time; Micro passes at 50 users, fails at 100) and `pg_stat_statements` on production, read 2026-12-14.

## Problem

Every untargeted sync pass (60 s, or 3 to 5 min while realtime is up) runs one delta read per replicated table. Ten of them are plain base-table reads of the shape `SELECT … FROM <table> WHERE updated_at > since ORDER BY updated_at, id`:

`shows`, `trials`, `classes`, `dogs`, `dog_registrations`, `clubs`, `judge_assignments`, `armbands`, `waitlist_entries`, `paperwork_prints`.

(`entries` already asks its own per-show probe first; `people` is local-only and sends nothing.)

On a quiet pass almost all of them return nothing, yet each is a separate HTTP request, a PostgREST connection checkout, a role switch, a JWT parse and an RLS setup. Under load these are the reads that queue: in the latest stats `dogs` 833 calls at 180 ms mean, `dog_registrations` 722 at 172 ms, `waitlist_entries` 706 at 70 ms, `shows` 793 at 68 ms, `armbands` 586 at 84 ms (means inflated by CPU saturation; the idle cost is a few ms each).

## Design (recommended): a same-permissions probe

### The function

`public.replication_changes_since(p_watermarks jsonb) RETURNS jsonb`

- **`SECURITY INVOKER`**, `STABLE`, `SET search_path = ''`, PL/pgSQL.
- Input: `{"dogs": "<timestamptz>", "classes": "<timestamptz>", …}`, one key per table the device wants checked.
- For each known key, one fixed (non-dynamic) query: `EXISTS (SELECT 1 FROM public.<table> WHERE updated_at >= <watermark rounded up to the next ms>)`. Unknown keys and null or unparsable values answer `true`. The rounding is the one MYK9-1369 uses for JS millisecond watermarks.
- Output: `{"server_now": "<now()>", "changed": {"dogs": false, "classes": true, …}}`.
- Grants: `REVOKE ALL … FROM PUBLIC, anon`; `GRANT EXECUTE … TO authenticated`. Verified on the applied database with `pg_proc.proacl`.

### Why invoker, and the leak budget

Because the function runs as the caller, every `EXISTS` passes through the table's own RLS policy, the same policy the delta read uses. The answer is "does a row you can already read have `updated_at` after T?". The caller could get that by running the delta read themselves. **The function adds no new information: no ids, no counts, nothing about rows they cannot see.** It also restates no access rules, so nothing can drift when a policy changes, and it does not depend on the RLS helper work (MYK9-3032).

### Measured on production (2026-12-14)

Warm loops inside a rolled-back transaction, as a real exhibitor and a real secretary, with no row changed in the window:

| Check                                                                       | Exhibitor | Secretary |
| --------------------------------------------------------------------------- | --------- | --------- |
| Today's 10 delta reads, statement cost only (each re-planned, no HTTP)      | 16.9 ms   | 18.6 ms   |
| Invoker probe as a PL/pgSQL function (cached plans, as in production)       | 8.2 ms    | 7.3 ms    |
| Of that, `trials` + `classes` (their RLS runs before the `updated_at` test) | ~7 ms     | ~7.3 ms   |
| The other eight tables together                                             | ~2 ms     | ~2 ms     |
| Same ten checks with no RLS at all (table-wide), for comparison             | 0.87 ms   | 0.87 ms   |

So the probe roughly halves the database time of a quiet pass and replaces 10 requests with 1. The rest is the `trials` and `classes` policies, which build the caller's visible-show set once per statement before the timestamp filter gets a chance to rule every row out.

**Considered and dropped: a table-wide pre-check in a hidden definer helper.** It would cut a quiet probe to about 1 ms without telling the caller anything new. But the helper cannot live in `private`: signed-in users have no `USAGE` there, and `schema_security_invariants_test` section E pins that. Any other schema would be a new surface, and it would depend on a dashboard setting (exposed schemas) that a migration cannot pin. Not worth it for about 6 ms.

**Follow-up, measured separately:** an `updated_at` index on `trials` and `classes` lets the index condition rule out every row before RLS runs. `trials` is rarely written. On `classes`, the cost to weigh is that every update moves `updated_at`, so updates stop being HOT. That is its own `CONCURRENTLY` migration, only if the post-ship step series says the probe still matters.

### Why it is safe to skip a read (no missed rows)

1. **The probe is a superset of the delta.** Each delta read is the same table under the same RLS, plus extra filters (`deleted_at IS NULL`, attended shows, past-show skip, scope). So "nothing changed" from the probe means the delta read would have returned nothing new.
2. **The buffer is respected.** The engine reads `updated_at > W − buffer` to catch rows that commit late with an older timestamp. The skip copies MYK9-1369's settled rule per table: skip only when the probe says unchanged and the last completed read of that table started, in server time, at or after `W + buffer`. Both values are server clock values. The device clock is never used.
3. **Anything uncertain reads.** A failed, missing or unparsable probe, a full sync (empty replica, account change, count mismatch, the 24 h self-heal), a never-synced table, or owed follow-up work (classes enrichment owed rows) all mean the table is read as today.
4. **Deletes and widened access are not detected by `updated_at` today either.** They stay on the existing count cadence (MYK9-1301, about every 10 min). The count still runs inside each table's sync on its own schedule, so the probe changes nothing there.

### Where it plugs in

- **Provider** (`ReplicationSyncProvider.triggerSync`, untargeted pass only): after the upload phase, ask each table for its probe watermark, send one probe, and pass each table its answer through `SyncOptions`. Scoped passes (realtime nudges for `entries`/`classes`/`paperwork_prints`) are unchanged.
- **Engine** (`syncReplicatedTable`): when the answer is "unchanged and settled" and the pass is not a full sync, it uses an empty row list instead of calling `adapter.fetchRemoteRows`. Everything else (count cadence, cleanup, watermark) behaves as for today's empty delta, which is already the normal quiet-pass result.
- **Adapters opt in** with a `changeProbeKey` and an optional `mustRead()` (armbands: an attended-shows backfill). A table that does not opt in is read as today.
- **Not probed: `classes` and `judge_assignments`** (Codex round 1 on the client PR). Their rows carry values derived from other tables (classes: visibility, hide count, time limit, judge name; judge assignments: the class and trial schedule). A change to a source table does not move their own `updated_at`, so "nothing changed" from the probe does not mean nothing to refresh. They read every pass as today. During a show `classes` changes with every score anyway.
- **Flag** `features.replicationChangeProbe`, default ON, so a rehearsal can A/B it and a regression is a flag flip.
- **Harness:** the G9 virtual readers send the same probe, as they mirror the real pass (Phase 1 rule). Split into its own PR after the client PR (a technical split within scope), and it lands before the next step-series run. Until then the rehearsal measures today's per-table reads.

### Expected effect (an estimate from the code, not measured)

Quiet pass: 10 delta requests become 1 probe, plus `entries`' own probe and whatever counts are due. While a show is scoring, `entries`, `classes` and `armbands` will usually answer "changed" and still read. The quiet tables (`dogs`, `dog_registrations`, `clubs`, `waitlist_entries`, `trials`, `shows`) will mostly skip; `classes` and `judge_assignments` always read (see above). The step series after this ships measures the real effect.

## Alternatives considered

- **Table-wide check (`SECURITY DEFINER`, ignores who can see what).** Slightly cheaper (no RLS at all). But it tells any signed-in user when anything changed anywhere on the platform, which is a new leak, and on a busy weekend with several shows the busy tables always answer "changed". The saving shrinks as more clubs join. Not recommended.
- **Restate each table's access rules inside one definer function.** This copies 10 RLS policies into one function, so it drifts whenever a policy changes, and it is the riskiest security review. Rejected.
- **A watermark table bumped by triggers.** It puts a row lock in every write, including ringside scoring (the OCC conflict storm the parent plan warns about). Rejected.
- **Fold `entries` into this probe.** `entries` reads a view with its own release rules and already has a tuned definer probe. It stays separate. Folding it in can be a follow-up once this one is measured.

## Delivery: two PRs

1. **Migration PR** (never batched): the function, grants, a written rollback (`DROP FUNCTION`; no previous definition exists), and behavioral SQL tests: per role (exhibitor, secretary, judge, steward, anon refused), a row the caller cannot see moving after T answers `false`, a visible row answers `true`, an unknown key answers `true`, and a mutation check (a definer variant fails a named assertion). `EXPLAIN` as a real user shows the timestamp filter runs before the RLS check. Independent review (Codex). `supabase db push` only on Richard's typed go after merge.
2. **Client PR**: provider probe, engine skip, adapter opt-ins, flag, harness mirror. Tests:
   - a quiet pass sends exactly one probe and no delta reads (pinned, as the issue asks);
   - an unsettled table still reads;
   - a probe error, 404 or garbage falls back to every per-table read;
   - a full sync never consults the probe;
   - a hard delete is still repaired on the count cadence;
   - the replication suites run shuffled six times (module-scope state).

   Merges after the migration is live; the flag is the kill switch.

Then one step-series run (owner-approved), compared against the 2026-12-14 Micro numbers.

## Open checks before code

- Done 2026-12-14 (table above). No `updated_at` index exists on any of the ten tables; see the follow-up above.
- Confirm each opted-in adapter's delta is a base-table read under RLS (the superset argument). The map above says yes for all ten.

## Non-goals

No change to cadence, scope, counts, who sees what, or the `entries` probe.
