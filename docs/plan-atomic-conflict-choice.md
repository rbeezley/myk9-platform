# Atomic conflict choice: a choice never lands on a row that changed

> **Status:** Active

Tracking: MYK9-2357 (option B of the 2026-12-01 convergence stop, un-parked 2026-12-06). Earlier attempts: #4604 (split out), #4678 (closed). This plan answers every Codex finding on both.

## Problem

"Keep my change" and "Keep the other change" are several steps today, each in its own IndexedDB transaction, with awaits (the queue owner lookup) between them:

- **Keep the other change** deletes the queued writes, then reads the row and lays the server copy over it.
- **Keep my change** reads the row, strips server-won fields from the queue, rebases the queue, then releases the row.

A ringside edit, or a newer conflict from a sync, can land in any of those gaps. The release then writes an older value over the newer edit, or a stale prompt deletes a score the judge just saved. The uploader has the same gap: it reads a queued write, then the row, in two transactions, so it can send a write the person just discarded.

## Design

**1. The prompt carries its identity.** A prompt is the stored conflict plus the row as it is now: `localData` is the row's current data, `localVersion` is the row's current `version`. Its token is `{ localVersion, detectedAt, remoteServerVersion }`. `getConflictedRows()` builds prompts this way, so a reopened or re-surfaced prompt is always current. A local edit to a row in conflict raises the prompt again with the new values, so the open notice follows the judge's edit instead of going stale (the round-3 finding on #4604).

**2. One transaction decides and writes.** New `commitConflictChoice` in `packages/replication/src/core/`:

1. Before the transaction: resolve the queue owner (`requireLocalQueueOwnerUserId`, local, works offline). Nothing else is awaited after this.
2. One `readwrite` transaction over `replicated_tables` and `pending_mutations`, raw IndexedDB with every write issued from a read's success callback (the `rewriteQueuedMutations` pattern), so it cannot auto-commit part way.
3. Read the row. Refuse, writing nothing, unless it is in conflict, its token matches the prompt's, and it belongs to the queue owner.
4. Read the owner's queued writes for the row and apply the choice:
   - **Keep the other change:** delete them, put the server copy.
   - **Keep my change:** merge from the row read in step 3, strip server-won fields (delete writes left empty), rebase UPDATEs onto the server version with the rebuilt payload, put the released row.
5. Return true (saved) or false (refused). A refusal leaves both stores exactly as they were.

`resolveReplicationConflict(id, choice, { expected })` calls it; the old multi-step `clearConflict` path goes. Sending (`sendRowNow`) runs after the commit and stays separate: a send failure is the queue's own "could not be sent" notice, never a reopened conflict.

**3. The uploader reads the queued write and its row in one readonly transaction**, so it sees the state before the choice (row in conflict: skip) or after (write gone or rebased), never a mix.

**4. One notice per row, open until its choice is saved.** The notice is keyed by table and row, so every raise for a row (sync, sign-in replay, held-conflicts list, local edit) updates the same notice in place. Its buttons are our own `ToastButton`s, as on the failed-write notice (MYK9-2359), so Sonner never closes it on a click: it stays mounted with both buttons off while the choice runs. That removes the Sonner exit-animation finding on #4678. After the choice:

- saved: the notice closes, but only if it still shows the prompt that was answered; a newer prompt that arrived meanwhile stays open.
- refused or failed: the notice shows the row's current prompt, with one line: "That changed again while you were choosing, so nothing was saved. Please choose again." A row no longer in conflict closes the notice.

The handler moves out of `ReplicationSyncProvider.tsx` into its own module.

## Non-goals

No change to conflict detection, the copy of the prompt itself, the held-conflicts list UI, or the failed-write notice (MYK9-2359).

## Testing

- **Replication package (fake IndexedDB, the real transaction boundary):** an edit lands while the owner lookup is pending, then the choice runs: refused, both stores untouched, for both choices. A replacement conflict with the same row version arrives in that gap: refused, queue untouched. An edit that lands after the commit builds on the released row. Matching token: each choice commits row and queue together. Uploader: a write discarded by the choice is never sent.
- **App:** two dispatches for one row give one notice; a stale choice reopens the current prompt on a new notice; a replacement arriving during the choice is not dismissed; a local edit updates the open notice.
- Whole app suite shuffled once, replication package suite, typecheck, lint, quality ratchet.
