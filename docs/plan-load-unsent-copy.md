# Plan: load a saved copy of unsent work (scores and check-ins)

> **Status:** Active

Linear: MYK9-3169 (split from MYK9-3136; umbrella MYK9-3133). Owner decision, 2026-12-20: build **scores and check-ins only** before launch.

## Problem

Save (PR 5373) writes this account's unsent queue to a JSON file. Nothing reads it back. The first attempt wrote restored changes straight into the queue; the cached rows stayed clean, so conflicts never prompted, refused scores lost Try again, and offline edits did not show. Restore must go through the table's normal write path, which writes the cached row, base copy and queue entry together.

## Duplication question

Does this duplicate an existing surface? No. It adds a Load button next to Save in Account > Saved data (`UnsentCopyPanel`). No new page.

## Scope

In: changes in the file that are `entries` UPDATEs routed through `ringside_update_entry` whose columns are all in `RINGSIDE_RPC_COLUMNS` (check-in, run order, ring entry and exit, scoring and placement columns). That covers check-in, absent, run order, score save and placement.

Out: every other change kind (entry edits, late entries, class and handler changes, payments). Load tells her how many it skipped and that the file still holds them.

## Rules

1. Another account's file is refused (`file.accountId` must equal the signed-in account). Passcode sessions cannot load.
2. Each change replays through `ReplicatedEntriesTable.updateEntry(entryId, camelCaseFields)`, never the queue store. A column name is converted snake to camel with a reverse of `toSnakeCase`, pinned by a test against the entry mapper for every `RINGSIDE_RPC_COLUMNS` entry.
3. Idempotent: a change is skipped when the cached row already holds every value in it, so loading the same file twice, or after the changes already sent, queues nothing.
4. Order: file order (queue order). Two changes to one entry replay in order, so the last wins as it did on the day.
5. An entry missing from this device is hydrated by the existing write-path hydration. If it cannot be found it is counted as "could not load" with the entry id, not silently dropped.
6. Result line in plain words: "Loaded N changes. M were already here. K were not scores or check-ins and stay in the file. J could not be loaded."

## Phases (done in one PR)

1. Parser and validator for the file (format, version, account, shape). Pure, tested.
2. Replay function over the entries table, with the idempotence check.
3. Load button and result line in `UnsentCopyPanel`.
4. Testing: unit tests per rule above; one test that saves a copy, clears the queue and cached rows, loads, and checks the cached row, the queue entry and the conflict prompt path exist; same file twice queues nothing; other account refused. Then verify:offline on a device (shared with the MYK9-3133 walk).

## Review

Everyday PR tier with agy; Codex if it grows past a small diff.

## Restructure after Codex round 3 (Richard chose "safe-only", 2026-12-20)

An entry is restored only while it is exactly where the copy left it: no waiting local change, and the same server version the saved change was made against (a saved change with no version is refused). Otherwise it is left alone and listed by short entry id, with failed entries. The full saved column set goes on the RPC, so `is_scored` stays with a corrected score, and the saved columns already carry the ring-time and pull-source clears of the original write. Restoring an older copy over newer work is therefore impossible, and a copy never overwrites an edit that is still waiting to be sent.
