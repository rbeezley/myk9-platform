# Plan: draw the cold class list before enrichment finishes

> **Status:** Complete

Tracking: MYK9-3000 (split from MYK9-2907; trials prefetch shipped in PR 5182). Design-first: no code until the owner approves the decisions below.

## Goal

On a cold device, class rows reach the replica after one round trip. Judge names, hide counts, time limits and visibility fill in afterward. Nothing acts on a class whose rule, visibility or hide count is still unknown.

## Today

`ReplicatedClassesSync.fetchRemoteRows` fetches class rows, then `enrichClassRows` runs trials, then visibility, hide counts, time limits and judges, and only then returns rows to the sync engine, which writes them. The class list stays empty until all of that finishes.

## Why PR 5087 failed (what the design must answer)

Codex found three flaws in an overlay that wrote raw rows first and enriched later:

1. **Scoring read an unfinished class.** `useAtShowScoresheet` snapshots the class once, so a sheet opened early kept an uncapped time limit for the whole run.
2. **The overlay could land before its base row.** A lookup finishing before the warm rows committed was dropped, and the watermark advanced with no retry.
3. **Another tab could win.** A per-instance counter did not see a newer row written by a second tab, so a stale answer overwrote it.

## Design

### 1. A saved per-class pending marker

- New field `enrichmentPending?: true` on `ReplicatedClass`, stored with the row in IndexedDB. Absent means ready.
- Phase A writes the raw rows with `enrichmentPending: true`, in the sync engine's normal write (one row write, one commit). Rows already enriched on this device keep their saved enrichment and are not marked pending unless their lookup inputs changed (the existing `signatureOf` fields).
- Phase B resolves enrichment as today (cache, MYK9-1451 behavior unchanged) and settles each class with one transactional write that clears the marker.

### 2. Settling is one guarded write (answers flaws 2 and 3)

`settleClassEnrichment(id, resolvedFrom, enrichment)` runs inside a single IndexedDB transaction and applies only when:

- the saved row exists (a missing row is not dropped silently: its id stays in the pending list below), and
- the saved row's `updated_at` and enrichment signature equal what the lookup read (`resolvedFrom`).

A second tab or a newer sync that changed the row fails the check, so the answer is discarded and the class stays pending for the next pass. Settling also sets the judge fields together, never one at a time.

### 3. Pending classes are retried by id

Pending class ids are read from the replica, not from memory. Every sync (like `owedHideCountClassIds`, MYK9-1458) re-enriches pending classes even when the class itself did not change, so a failed or dropped lookup retries and the watermark can advance safely. A failed hide-count lookup keeps today's behavior: saved counts survive, the class stays owed (MYK9-1451).

### 4. One gate that every acting surface reads (answers flaw 1)

One helper, `isClassEnrichmentReady(cls)`, in `features/at-show`:

| Surface                                                                                            | Pending class                                                                                                                       |
| -------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Class cards, run order, entry list, results                                                        | Drawn normally; judge name shows "Judge TBD", hide count and time limit show a quiet placeholder.                                   |
| Scoresheet (`useAtShowScoresheet`, `useMaxTimeGate`)                                               | Does not open; shows "Getting class rules..." and opens by itself when the class settles (it reads the class reactively, not once). |
| Check-in controls (`atShowDataAdapter` `selfCheckin`, which today defaults to `true` when unknown) | Self check-in hidden until settled; staff check-in unaffected.                                                                      |
| Hide-count dependent fields                                                                        | Hidden until settled.                                                                                                               |

Pending never reads as "off" or "no rule": it is its own state.

### 5. Out of scope

- Persisting the in-memory enrichment cache in IndexedDB (MYK9-2918 role-downgrade key fix is a related, separate change).
- Any change to what is looked up or how.

## Decisions for the owner

1. **Scoresheet while pending:** wait and open itself (recommended), or open with a visible "rules loading" banner and block scoring until settled.
2. **Staff check-in while pending:** unaffected (recommended), or blocked too.
3. **Scope:** one PR with marker, guarded settle, retry and the gate (recommended; the parts are not safe separately), or stop here and keep today's behavior (the ~one saved round trip from PR 5182 is already live).

## Phases

1. Marker field, guarded settle and pending retry in the replication layer, with tests for the three PR 5087 flaws (lookup before base row, second-tab write, failed lookup retry).
2. The gate helper, wired into scoresheet, max-time gate and check-in adapter, with tests that a pending class never opens a scoresheet or shows self check-in.
3. **Testing phase:** shuffled replication suite; an e2e cold-device walk with the enrichment RPCs delayed (class list appears first, scoresheet waits then opens, check-in appears after); `pnpm qa:review-tier`, then the independent review gate (show-day core, so independent review applies).

## Risks

- Show-day core path; the first attempt convergence-stopped after three Codex rounds. The guarded settle is the part to review hardest.
- A permanently failing lookup leaves a class pending, so its scoresheet never opens. Mitigation: after repeated failures, fall back to the saved enrichment if any, else show a clear "rules unavailable, retry" message rather than guessing.
