# Health check runbooks

One section per System health check that is fixed outside the app. System health
(`/admin/health`) shows a red or amber row. Find the check key in the row, then
read its section here. For the grants checks (`anon_grants`, `applied_acl_grants`,
`public_schema_create_acl`) go to [`START-HERE.md`](START-HERE.md) instead.

> Audience: the operator (site admin). These steps use service-role SQL. Do not
> publish this page to the public help site.

The five checks:

| Check key                     | Section                                                     |
| ----------------------------- | ----------------------------------------------------------- |
| `background_jobs`             | [background_jobs](#background_jobs)                         |
| `migrations`                  | [migrations](#migrations)                                   |
| `class_results_push`          | [class_results_push](#class_results_push)                   |
| `platform_settings_singleton` | [platform_settings_singleton](#platform_settings_singleton) |
| `probe`                       | [probe](#probe)                                             |

## Before you start

- **Run now.** The System health page has a "Run now" button. It runs
  `cron-health-check` once and writes a fresh snapshot. Use it to confirm every
  fix below. Its source line then reads `cron-health-check (Run now)`.
- **Run the CLI as `bash scripts/supabase.sh <args>`**, never bare `supabase`.
  Details: the [`deploy`](../../.claude/skills/deploy/SKILL.md) skill.
- **Reading cron state.** Use psql connected as `postgres` (pooler URL from
  Supabase Dashboard, Settings, Database), or the Supabase MCP in read-only
  mode. See [`go-live-runbook.md`](go-live-runbook.md) for the psql habit.
- **Pushes and deploys need the owner.** `supabase db push` and
  `supabase functions deploy` always wait for the owner's go-ahead.
- **Project ref:** `sojmvhhwsjxmfistvzbe`.

---

## background_jobs

Row label: **Background jobs**.

### What red or amber means

Some scheduled pg_cron job, other than the nightly payout job, is unhealthy. The
detail names the jobs, for example `2 of 14 failing: daily-health-check, ...`.

- **Red** means a job is not active, or its last run failed.
- **Amber** means a job is scheduled but has no run recorded, or its last run is
  overdue. Overdue is more than 26 hours ago.

A green job here only means the cron ran and sent its request. For jobs that call
an edge function over HTTP, a 4xx or 5xx from the function does not turn this red.

### Likely causes

- The job was unscheduled or switched off (`active` is false).
- The job's SQL raised an error. The message is in
  `cron.job_run_details.return_message`.
- A Vault secret the job reads is missing or differs from the edge function's
  secret. The function then answers 401, which this check cannot see.
- A migration dropped or renamed something the job calls.
- A new job has not run yet (amber, resolves itself after its first run).

### Fix

1. Read the job state. Replace nothing; this is read-only:

   ```sql
   select j.jobname, j.schedule, j.active,
          d.status, d.start_time, d.end_time, left(d.return_message, 200) as message
   from cron.job j
   left join lateral (
     select * from cron.job_run_details r
     where r.jobid = j.jobid
     order by r.start_time desc limit 1
   ) d on true
   order by j.jobname;
   ```

2. Match the job named in the System health detail.
3. **Job inactive or missing.** The schedule lives in a migration. Find it with
   `grep -rln "<jobname>" supabase/migrations`. Fix it with a new migration
   through the [`db-push`](../../.claude/skills/db-push/SKILL.md) skill. Never
   edit an applied migration.
4. **Last run failed.** Read the `message`. Fix the SQL or the missing object in
   a new migration. If the message mentions a Vault secret, go to step 5.
5. **Secrets.** Several functions need the Vault secret and the edge function
   secret to match: `payout_cron_secret`, `cron_secret` / `CRON_SECRET`,
   `push_webhook_secret`. Check parity before touching code. See the
   [`deploy`](../../.claude/skills/deploy/SKILL.md) skill, "Fail-closed secret
   couplings", and [`stripe-platform-setup.md`](stripe-platform-setup.md) for the
   payout secret.
6. **Edge function behind the job.** If the job dispatches a function, check it
   is deployed and current:

   ```bash
   bash scripts/supabase.sh functions list --remote=sojmvhhwsjxmfistvzbe
   ```

   Redeploy per the [`deploy`](../../.claude/skills/deploy/SKILL.md) skill, with
   the owner's go-ahead.

### Confirm it worked

1. Wait for the job's next run, or fix and re-run the cron SQL by hand if the
   owner agrees.
2. Re-run the query in step 1. The job shows `active = true` and status
   `succeeded` with a recent `end_time`.
3. On System health press **Run now**. The row reads `N jobs healthy`.

---

## migrations

Row label: **Migrations**.

### What red or amber means

This check is a proxy, not a full comparison. It reports the newest migration
version applied in the live database and how many are applied. It goes amber with
`no applied migration found` when it cannot read any. It never compares the
database with the repo, so a green row does not prove the database is up to date.

### Likely causes

- A migration merged to `main` but nobody ran `db push`. Merge is not deploy.
- The probe could not read `supabase_migrations.schema_migrations`.
- The version shown on the page is older than the newest file in
  `supabase/migrations/`.

### Fix

1. See what the live database has and what the repo has:

   ```bash
   bash scripts/supabase.sh migration list --remote
   ```

   A row with a local version and no remote version is not applied.

2. Confirm the project link, then push from the worktree linked to Supabase,
   never from an unmerged branch:

   ```bash
   cat supabase/.temp/project-ref
   ```

   Expected: `sojmvhhwsjxmfistvzbe`. Then follow
   [`db-push`](../../.claude/skills/db-push/SKILL.md), "Pushing Migrations". The
   command it gives is:

   ```bash
   source supabase/.env && bash scripts/supabase.sh db push --remote --yes --password "$SUPABASE_DB_PASSWORD"
   ```

   Add `--include-all` only if the CLI reports "out of order" errors. Wait for the
   owner's go-ahead before `--yes`.

3. If the push fails, read "Common Errors" in the `db-push` skill. Do not edit an
   applied migration. Write a new one.
4. After the push, run the ACL checks from `db-push` "Step 3" for any migration
   that created a table or changed access.

### Confirm it worked

1. `bash scripts/supabase.sh migration list --remote` shows local and remote
   columns matching.
2. On System health press **Run now**. The row reads `latest <timestamp> (N applied)`
   and the timestamp is the newest file in `supabase/migrations/`.

---

## class_results_push

Row label: **Results Posted pushes**.

### What red means

A class is owed a "Results Posted" push notification and it has not been
delivered. The check goes red, naming the classes, when:

- a push is still `pending` 20 minutes after it was queued;
- a push ran out of attempts and is `failed` (five attempts, then failed);
- the `class-results-push-retry` cron is missing, not active, last failed, or has
  not succeeded in 15 minutes.

It goes amber with `class_results_push_health was not reported` (or failed, or
returned an unreadable count) when the probe could not read the facts.

### Likely causes

- The `class-results-push-retry` cron was never scheduled. Its migration only
  schedules it when the Vault secret `push_webhook_secret` exists. Without it, no
  job retries and none sweeps up classes that became due without a queued row.
- `push_webhook_secret` in Vault does not match the edge function's secret, so
  `push-trigger-scoring` refuses the call.
- `push-trigger-scoring` or `send-push-notification` is not deployed or is
  failing. See `last_error` on the row.
- The push provider rejected the send for the recipients.

### Fix

Check the cron first. It retries, prunes rows whose class is no longer due, and
queues missed classes.

1. Cron state:

   ```sql
   select j.jobid, j.active, j.schedule,
          d.status, d.end_time, left(d.return_message, 200) as message
   from cron.job j
   left join lateral (
     select * from cron.job_run_details r
     where r.jobid = j.jobid order by r.start_time desc limit 1
   ) d on true
   where j.jobname = 'class-results-push-retry';
   ```

   No row means it is not scheduled. Confirm the Vault secret exists:

   ```sql
   select name from vault.decrypted_secrets
   where name in ('push_webhook_secret', 'edge_function_base_url');
   ```

   If `push_webhook_secret` is missing, create it, set the same value as the
   function secret, then re-run the `cron.schedule` call from
   `supabase/migrations/20260925194700_myk9_737_class_results_push.sql`
   (section 6 of that file) through a new migration with
   [`db-push`](../../.claude/skills/db-push/SKILL.md). Do not edit the old file.

2. Read what is stuck. The table is in the `private` schema, so use psql as
   `postgres`:

   ```sql
   select class_id, status, attempts, last_attempt_at, left(last_error, 200) as last_error
   from private.class_results_push
   where status in ('pending', 'failed')
   order by created_at;
   ```

3. Read the `push-trigger-scoring` logs (Supabase MCP `get_logs` for edge
   functions, or Dashboard, Edge Functions, `push-trigger-scoring`, Logs). Fix the
   cause the log names. Redeploy the function per the
   [`deploy`](../../.claude/skills/deploy/SKILL.md) skill if it is behind `main`.
   The function lives in `supabase/functions/push-trigger-scoring`, so use the
   root-level command:

   ```bash
   bash scripts/supabase.sh functions deploy push-trigger-scoring --remote=sojmvhhwsjxmfistvzbe --yes --no-verify-jwt
   ```

   Wait for the owner's go-ahead.

4. Once the cause is fixed, put each `failed` row back in the queue so the cron
   retries it:

   ```sql
   update private.class_results_push
   set status = 'pending', attempts = 0
   where class_id = '<class id from step 2>' and status = 'failed';
   ```

   Do this one class at a time. Pushes are at-least-once, so a retry never
   re-sends to people already notified for that row.

### Confirm it worked

1. Within about five minutes the cron runs. Re-run the query in step 2. The rows
   are `sent` or gone.
2. On System health press **Run now**. The row reads OK.

---

## platform_settings_singleton

Row label: **Platform settings row**.

### What red means

The `public.platform_settings` table must hold exactly one row. It is red when:

- it has no row (`counter_value: 0`);
- it holds more than one row;
- the runner could not read it. This is red, not amber, on purpose: checkout
  makes the same read, so being unable to read is the outage.

With no row, checkout (`stripe-checkout`), the exhibitor entry wizard and the show
publish gate (`enforce_show_publish_gate()`) all fail closed. Exhibitors cannot
pay and clubs cannot publish.

### Likely causes

- The row was deleted. Since migration
  `20260926025100_myk9_781_block_platform_settings_removal.sql`, DELETE and
  TRUNCATE are refused for every role (error code `MK781`). A missing row means
  something disabled those triggers, or the table was dropped and recreated.
- A reseed or restore replaced the table.
- The read failed for another reason (service role key wrong, PostgREST down).
  The detail then starts with `could not read platform_settings`.

### Fix

An UPDATE cannot recreate a missing row. You must INSERT it. Do not guess the
values. They drive real money.

1. Find the live values first. Sources, in order: the fee settings on
   `/admin/payouts` (it is the admin surface for these values, but it needs the
   row to exist, so it may be empty), the most recent backup (see
   [`nightly-backup-recovery.md`](nightly-backup-recovery.md)), and the owner.
   You need `platform_fee_percent`, `platform_fee_flat_cents`,
   `platform_fee_min_cents` and `stripe_livemode`. Ask the owner if any is unknown.
   `stripe_livemode` must match the Stripe key mode; see the column comment from
   migration `20260916003500_enforce_show_publish_gate.sql`.
2. Connect with psql as `postgres` and insert the one row. The write guard allows
   a site admin or `service_role`, so use `service_role` the way the guard's own
   comment says:

   ```sql
   begin;
   set local role service_role;
   insert into public.platform_settings
     (id, platform_fee_percent, platform_fee_flat_cents, platform_fee_min_cents, stripe_livemode)
   values (true, <percent>, <flat cents>, <min cents>, <true or false>);
   commit;
   ```

   If the insert is refused, stop and ask the owner. Do not disable a trigger.

3. If the check says more than one row, the primary key `id boolean` should make
   that impossible. Treat it as a damaged table and escalate to the owner.
4. Find out what removed the row. Check whether the MYK9-781 triggers are still
   enabled:

   ```sql
   select tgname, tgenabled from pg_trigger
   where tgrelid = 'public.platform_settings'::regclass and not tgisinternal;
   ```

   `trg_block_platform_settings_delete` and `trg_block_platform_settings_truncate`
   should read `A` (always). If they are gone or changed, the fix is a reviewed
   migration, not a hand edit.

### Confirm it worked

1. ```sql
   select * from public.platform_settings;
   ```

   One row, with the values you inserted.

2. On System health press **Run now**. The row reads `platform_settings holds its
one row`.
3. Spot check that the entry wizard cart shows the platform fee again.

---

## probe

Row label: **Health probe**.

### What red means

The health runner itself failed, so no other row is trustworthy. The detail is
`system_health_probe returned no facts`. The runner `cron-health-check` calls the
database function `system_health_probe()`, shapes what it returns into checks, and
stores them. When the function returns nothing usable, this one red row is
written instead of the real checks.

If the whole board is stale (older than 26 hours) with no `probe` row, the runner
did not run at all. That is a related but different failure. Check the crons below.

### Likely causes

- `cron-health-check` is not deployed, or an old copy is deployed.
- `system_health_probe()` is missing, errored, or lost `EXECUTE` for
  `service_role`. A migration that rebuilds it must keep that grant.
- The probe SQL raised an error, for example a column it reads was renamed.
- The `daily-health-check` or `continuous-health-check` cron is inactive or
  failing. They run at 07:00 UTC and every five minutes.

### Fix

1. Check the crons:

   ```sql
   select j.jobname, j.active, j.schedule,
          d.status, d.end_time, left(d.return_message, 200) as message
   from cron.job j
   left join lateral (
     select * from cron.job_run_details r
     where r.jobid = j.jobid order by r.start_time desc limit 1
   ) d on true
   where j.jobname in ('daily-health-check', 'continuous-health-check',
                       'daily-health-snapshot-watchdog');
   ```

2. Check the function exists and `service_role` can run it:

   ```sql
   select p.oid::regprocedure,
          has_function_privilege('service_role', p.oid, 'execute') as service_role_can_run
   from pg_proc p
   where p.proname = 'system_health_probe';
   ```

   If it is missing or `service_role_can_run` is false, fix it with a new
   migration through [`db-push`](../../.claude/skills/db-push/SKILL.md). The last
   definition and its grants are in
   `supabase/migrations/20261119041300_myk9_2170_payout_brake.sql`.

3. Read the runner logs (Supabase MCP `get_logs` for edge functions). Look for
   `cron-health-check` errors.
4. Check the function is deployed and current. It lives in
   `apps/myk9show/supabase/functions/cron-health-check`, so deploy with the
   workdir form:

   ```bash
   bash scripts/supabase.sh functions list --remote=sojmvhhwsjxmfistvzbe
   bash scripts/supabase.sh functions deploy cron-health-check --workdir apps/myk9show --remote=sojmvhhwsjxmfistvzbe --yes --no-verify-jwt
   ```

   Run the second line only with the owner's go-ahead.

5. Remember: other rows can be wrong while this one is red. Do not clear any other
   check until this one is green.

### Confirm it worked

1. On System health press **Run now**. The `probe` row disappears and the full set
   of checks returns.
2. The Environment card shows source `cron-health-check (Run now)` and a fresh time.
3. Wait for the next five-minute run. The board stays fresh with no `probe` row.
