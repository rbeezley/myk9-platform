# Plan: give entry status one job (where the entry stands)

> **Status:** Active

Code read at origin/main 11993a9f; live database read with SELECT only, 2026-12-29.

## What is there now
`entries.entry_status` allows 19 words. The other facts already have their own columns:
money `payment_status`, `card_paid`; show day `check_in_status`, `is_in_ring`, `is_scored`, `result_status`;
class change `class_change_requested_at`, `class_change_target_class_id`, `class_change_reason`.
So the split needs **no new columns and no renames**. It is retiring words.

| Words | Who writes them today | Proposal |
|---|---|---|
| submitted, confirmed, waitlisted, pending-payment (offered), promotion-expired, not_accepted, withdrawn, scratched, moved | lifecycle paths | Keep (9) |
| paid | `create_online_paid_entry`, `_shared/entryFromCartItem.ts` | Write `submitted`; `payment_status='paid'` already says paid |
| no-status | column default | Default becomes `submitted` |
| draft, checked-in, at-gate, in-ring, competing, absent | no writer found | Retire |
| completed | secretary "Complete" via `mapStatusToDb`, unused `scoringMappers.ts`, seed data | Retire; `is_scored` says it |
| move-up-requested | `request_own_entry_class_change`, secretary paths | **Leave for now** (below) |

19 words become 10 before March. Live rows with a retired word: 5 `completed` (test data). History shows `paid` then `confirmed`, `withdrawn` or `waitlisted`.

**Why move-up-requested stays.** It is readable from `class_change_requested_at` with no loss (a request is only allowed
from `confirmed`), but about 35 app and function files and the show-day request queue test for it, and no known bug comes
from it. Cost is high, gain is low. Revisit after March.

**What this does not fix.** The December wait-list bugs (declined, withdrawn and expired offers, re-entry, late payment)
are about words that stay. They are being fixed separately: MYK9-3739, 3746, 3747, 3748, 3749.

## Steps
0. Now: the running fixes merge (PRs 6148, 6151, the 3746 / 3749 / 3748 work, 3758 to 3760). Build on their result.
1. Jan 2 to 9, test copy: isolated local Supabase stack with a scent work show (the March rehearsal walk). Capture "before" answers.
   Build steps 2 to 4 on the branch only. **Owner decides on about Jan 10.**
2. Jan 12, app and functions release: every reader accepts old and new (`submitted` + paid reads exactly as `paid` does today,
   including "Submitted. You're in"); nothing offers or writes a retired word. Works against the current database.
   Undo: redeploy the previous build and functions.
3. Jan 13, migration A: online-paid writes `submitted`; column default `submitted`; a first-firing BEFORE INSERT/UPDATE trigger
   translates a retired word instead of refusing it (`paid`, `no-status`, `draft` on insert to `submitted`; show-day words and
   `completed` keep the old status on update, `confirmed` on insert). It never touches money columns.
   Undo: a written and rehearsed reverse migration (drop trigger, restore function bodies and default).
4. Jan 13, migration B: backfill rows that hold a retired word, saving `(entry_id, old_word)` in a side table.
   Undo: restore from that table for rows not changed since.
5. After March: tighten the CHECK to 10 words and delete the dead lines in old readers. Undo: widen the CHECK.

Database cutoff is Mon Jan 18, 10 PM CT. Anything not proven by Jan 14 is dropped until April.

## Older devices with unsent offline changes
- They keep sending the words they know. The trigger translates; no write is refused and no forced update is needed.
- Queued edits send only changed columns (`changedEntryColumns`), so a queued check-in or score does not resend a status.
- Words they receive back are ones they already understand.
- A backfilled row gets a new version, so an unsent edit on that same row would be held as a conflict for the secretary,
  not lost. Backfill happens before entries open, when only test rows have retired words.
- To prove, not assume: a device whose write was translated picks up the stored word on its next sync.

## Proof (all must pass, else no-go)
1. Same answers: capacity and held spots per class, show counts, run order, access codes, money totals, report inputs and
   email recipient lists, before and after. Only differences listed in advance are allowed.
2. Scent work walk end to end (entry, online payment, mail-in, wait list offer, check-in, phone and desk scoring, posting,
   AKC forms, close show) passes before and after.
3. Old device: today's build goes offline, checks in, scores, accepts, pulls and adds an entry; migrations apply; it
   reconnects; every change lands and its screen shows the stored word.
4. Backfill queues no email or push (queue tables unchanged).
5. Both undo steps run on the test copy and the answers match "before".
6. A test fails if any code writes a retired word.
Both migrations take the independent (Codex) review.

## Doing nothing before March
Nothing is lost or wrong in stored data today that this would repair. What remains: nine dead or money words that screens and
SQL lists keep having to mention, and `paid` read as "accepted" by one classifier and "needs review" by another.
The cheap half of the benefit, with no migration: the test in proof 6, so no new code leans on those words.
Risk avoided: a change to a table with about 70 triggers, three weeks before entries open.

## Full split (separate place, reason, money and show-day fields; renamed words)
No-go before March. It rewrites what 74 database functions, 7 views and about 300 app files read, for facts that mostly
already have columns.

## Recommendation
Go on building the test copy. Lean go for the small version (19 to 10), only if all six proofs pass by Jan 14. No-go for
the full split. The case is tidiness and fewer future bugs, not a known bug that would hit Laura, so missing a date means drop it.

## Open questions for the reviewer
- Does anything count `paid` as accepted (`getEntryStatusKind`) in a way that changes a total or a list?
- Is there a writer of a retired word not listed here?

## Codex challenge, 2026-12-29 (gpt-6.3-astra, read-only, c27f47d3a): NO-GO before March. Accepted.
This supersedes the Recommendation above: no database change before March; only a test that stops new writers.
The steps above are NOT safe as written. A later attempt must first fix:
1. Translator: keeping the old word lets a status-only "completed"/"absent" write succeed (version bumps) and be lost.
   Reverse move-up copies a word between rows, so keeping the source's `moved` can lose an entry. Needs a per-word mapping for insert, update and backfill, NULL included.
2. Backfill: `completed`/`draft`/`no-status` to `confirmed`/`submitted` changes capacity (those words hold no spot);
   leaving `absent` clears the four refund-decision fields; to `confirmed` can assign armbands and make a row email-eligible.
3. Missed writers: `store/entry-store-helpers.ts` (defaults `draft`), `entryStore.recordResult` (`completed`), generic store updates,
   show map undo, `move_up_entry` / `reverse_move_up_entry`, `seed-demo.sql`. Current online-paid writer is in
   `20261204031700_myk9_2753` (`fulfill_cart_line` path); `buildEntryInsert` has no production caller.
4. Offline: the uploader reads back only id/version, so the device learns the stored word only on a later download; not guaranteed.
5. `paid` to `submitted` changes Show Map review actions, My Entries reassurance, raw counts and lists.
6. Undo does not restore trigger side effects; the translator would intercept the restore.
7. Extra proofs needed: per-word legacy write, at-capacity fixtures, refund-decision and email-lease rows, rollback with later edits.
Trigger must sort before `auto_assign_armband_on_accept_trigger`, not only before `entries_*`.
Smallest later step: retire `paid` alone, after telling it apart from submitted-and-paid.
