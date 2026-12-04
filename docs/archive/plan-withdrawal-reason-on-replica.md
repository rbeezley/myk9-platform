# Withdrawal reason code: read it from the device's own entry copy

> **Status:** Complete

Tracking: MYK9-2741 (split from MYK9-2712, PR #4760).

## The problem

Entry Management shows a secretary Withdraw as "Withdrawn · <reason> · refund per the premium" only when it knows the entry's `withdrawal_reason_code`. Today `secretaryReadReplication.ts` takes that code from an online side read (`postgrestGetSecretaryPullMetadataMap`, MYK9-632), not from the replicated row. Offline, or before a queued Withdraw has synced, the code is `null`. A withdrawal with empty notes then shows no reason, and the Pulls list's `classifyEntryRemoval` reads it as a secretary removal.

The same entry rows feed Reports. `catalogFields.ts` copies `withdrawal_reason_code` into each report entry, and `akcTrialSecretaryReportPolicy.ts` (`isExcludedRun`) uses it to decide whether a run is exempt from the fee. Since MYK9-2712 a secretary Withdraw stores the reason only as the code, so the text fallback does not catch it. An AKC Trial Secretary Report printed offline can therefore charge an in-season or judge-change withdrawal.

## Why it is built this way

The side read exists because the pull bookkeeping columns (`withdrawn_at`, `refund_decision`, `refund_decided_at`, `withdrawal_reason_code`) live on `entries`, and when MYK9-632 added the code, the view the replica mirrors did not carry them. The comment at `secretaryReadReplication.ts:332` still says so.

PR #4760 tried to choose between the side read and the local copy with a precedence rule. Codex reversed the rule in each of three rounds: the device copy when offline; then the server answer wins, including null; then a queued local change wins. With two sources there is no correct precedence.

## What changed underneath (verified 2026-12-03)

The premise that the replica cannot carry the code is no longer true:

- `view_authenticated_entry_results_replication` selects `entries.withdrawal_reason_code` (migration `20261116041700_myk9_2068_element_and_area5_time.sql`, and `20261108033700` before it). The live database has the column on both entry views (`pg_attribute`, checked 2026-12-03).
- The replica already stores and uploads it: `ReplicatedEntriesTable.mapper.ts` maps `withdrawalReasonCode` / `withdrawal_reason_code` and emits it only when the row carries it, so an old cached row never wipes a real code. The cold-read column list includes it (`ReplicatedEntriesTable.coldReadColumns.ts`).

**So no migration is needed.** The issue's proposed shape (one source, the device's copy) is available today.

## Proposed shape

1. In `secretaryReadReplication.ts`, read `withdrawal_reason_code` from the replicated row (`replicatedField(entry, 'withdrawalReasonCode', 'withdrawal_reason_code')`), the same way MYK9-1757 reads `check_in_pulled_by`. Stop applying the side read's code. Do the same in the PostgREST cold-store fallback (`secretaryPostgrest.ts`), which can select the column from the view directly.
2. Make sure the Withdraw and Accept-entry mutations write the code into the local replicated row (Withdraw sets it; Accept leaves it, as MYK9-2712 decided). If `changeSecretaryEntryStatus` does not already patch the local row, add it there, not in the read.
3. Drop `withdrawal_reason_code` from `postgrestGetSecretaryPullMetadataMap` and `SecretaryPullMetadata`. Keep the side read for `withdrawn_at`, `refund_decision` and `refund_decided_at`: those are not in the replication view, and `refund_decision` is server-authoritative on purpose (MYK9-2099: an unread decision is "unknown", never "undecided").
4. Correct the stale comment at `secretaryReadReplication.ts:332`.

No new UI, no new surface.

## Options weighed

| Option                                     | Effect                                                                                                                                                                                                                                | Cost                                                                              |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| **A. Read from the replica (recommended)** | One source for the code; an offline Withdraw shows its reason at once; an offline AKC Trial Secretary Report exempts correctly                                                                                                        | Client-only change, about 4 files; no migration, no `db push`                     |
| B. Do nothing                              | Wrong offline or before sync, whatever the notes say: an in-season withdrawal with notes such as "owner called" is charged, and a reinstated dog (Accept, so the side read omits its row) whose notes say "judge changed" is exempted | Fee errors both ways on the AKC Trial Secretary Report printed offline            |
| C. Delete the code and go back to text     | Removes the two-source problem                                                                                                                                                                                                        | Reverses MYK9-2712 days after it merged; the text heuristics are what it replaced |

## Testing phase

- Unit: a replicated row with `withdrawal_reason_code = 'in_season'` and no side-read metadata (offline) gives "Withdrawn · In season · refund per the premium" in Entry Management and is not classified as a secretary removal.
- Unit: a local Withdraw on an unsynced row carries the code into the read at once.
- Unit: the side-read map no longer carries the code, and `refund_decision_unknown` behaviour is unchanged when the side read fails.
- Unit: `isExcludedRun` exempts an offline in-season withdrawal built from a replicated row through `catalogFields.ts`.
- Update the tests that pin the old side-read contract: `secretaryPostgrest.test.ts` (around lines 81, 137 and 423: the select list, the map value and the cold-store merge) and `secretary.replication.test.ts` (around line 769: the metadata select). They now take the reason from the view and still take the refund decision from the metadata.
- Run the existing `secretaryReadReplication.enrichment.test.ts` and the MYK9-2712 tests unchanged.

## Decision needed

Approve A (build as above), or choose B or C.
