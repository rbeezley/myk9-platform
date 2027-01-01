# Offline placements: one laptop places a class with no internet

> **Status:** Active

Linear: MYK9-3130 (part of the one-laptop show day, MYK9-3133). Owner decisions, 2026-12-16: at least one first-show venue has no usable internet at the secretary's table; placements worked out on the laptop carry no "not yet confirmed" mark on screen or on paper (they print as mySWT prints today); posting to exhibitors still needs a connection (MYK9-2693).

## Why

Typing a class's results in from paper scoresheets works offline, but the class gets no placements until the laptop reconnects. The faults-then-time rule runs only in the server's `recalculate_class_placements`, and a coin flip is a server call. A class that cannot be placed holds up ribbons and the printed results sheet.

## Does this duplicate an existing surface?

No new page, sheet or dialog. The placements show in Show Desk's focused class panel and everywhere else the entries are read. The coin flip uses the existing coin-flip dialog, which no longer refuses offline. `services/scoring/PlacementCalculatorService` claimed offline placement but only its own test imported it. It is deleted.

## One rule, two places (MYK9-2628)

The rule now exists on the device (`features/placements/placementRule.ts`, `rankClass`) as well as on the server. That is the cost of working offline, so it is guarded rather than trusted:

- One fixture file, `supabase/tests/fixtures/placement-rule/cases.json`, covers faults, time, exact ties, a recorded flip, a flip that is incomplete or repeated, a tie across 4th, a tie below 4th, withdrawn, absent and deleted dogs, a Qualified at exactly max time, timed and untimed disciplines, and nationals points.
- `placementRuleParity.test.ts` runs every case through `rankClass`. The SQL test `myk9_3130_placement_rule_parity_test.sql` embeds the same file and runs it through `recalculate_class_placements`. The TypeScript test fails when the embedded copy differs from the file, so the two cannot drift apart unnoticed.

## Offline coin flips (MYK9-3163, owner go 2026-12-31)

Built on the upload queue instead of the queue this plan cut, which answers the four things that sank it:

- **Durable, per account, survives a closed tab:** a flip is an ordinary queued write (`features/placements/queuedCoinFlips.ts`), owned and kept like a score. It is sent after the class's unsent scores and after any earlier flip of the class.
- **Correcting a recorded flip:** the correction is queued behind the first one. Nothing is removed or rewritten on the device.
- **Replay and stale flips:** `set_class_tie_order` takes `p_expected_ids`, the recorded order the secretary saw, and checks it under the class lock. Already recorded: no-op. Recorded differently: refused (MK021). Dogs no longer tied: refused (MK016).
- **Posted results:** a change to a recorded order of a posted class is refused (MK022), whoever posted it and whenever the flip was made.
- **Dead uplink:** a first online save that never reaches the server is queued instead of failing.
- **A refused flip** shows the failed-write notice, and the reconnect comparison names the dogs whose places differ.

While a flip waits, the overlay places the class with it and Post waits for the comparison. Deploy order: migration `20270101053700`, then the front end.

## What it does

1. **Overlay on read.** `getReplicatedSecretaryEntriesForShow` (the one read Show Desk, Results, reports and result labels share) replaces `final_placement`, `placement_tie` and `placement_tiebreak` with the device's own for a class that, with no connection, holds a score not yet sent, has a coin flip waiting, or has a snapshot waiting for the server. A class is placed only once every dog it still owes a run is accounted for, as `refresh_class_scoring_state` does; until then its placements are blank. Everything else shows the server's placements untouched. Printed sheets and labels (`reads.ts`) get the same overlay, so a sheet never disagrees with the screen.
2. **Coin flips** (online-only until MYK9-3163, above). Offline, an exact tie within 4th shows as tied and waiting for a flip until the secretary records it.
3. **On reconnect** (`reconcileLocalPlacements`): wait until the device has no unsent change, download the show, and compare the server's placements with the snapshot of what this laptop showed. A difference becomes a notice naming the class and dogs, kept until dismissed. The server stays the final word; posting stays online-only.
4. **Unchanged:** Post still needs a connection and says so.

## Known approximations

- The server clears a recorded flip whenever a score in the class changes; the device keeps a server-recorded flip until the server's answer arrives. The comparison reports the difference if any.
- A dog scored on another device that the laptop never received cannot be seen; the comparison reports it after reconnecting.

## Testing

- Parity: `placementRuleParity.test.ts` and the SQL test (behavioral SQL tests run only in CI).
- Overlay and snapshot: `applyLocalPlacements.test.ts`; the entries read with the network off: `secretaryReadReplication.localPlacements.test.ts`.
- Reconnect: `reconcileLocalPlacements.test.ts` (waits for unsent changes, difference notice, failed download keeps the snapshot, another account's work is left alone, cleanup failure waits).
- `verify:offline` on a real laptop (cold reload offline, a whole class typed in, placed and printed, then reconnect): recorded on MYK9-3130 by the owner's device walk, which MYK9-3133 owns.

## Review round 6 (Codex): replay after a closed tab

The retirement record lives in tab-session storage, so if an online correction's cleanup write failed and the app was closed and reopened, the old queued flip could come back. Instead of another storage record, reconciliation now checks myK9Show first: a queued flip is sent only when every dog in it is still shown as tied and waiting for a flip. Otherwise it is dropped with a notice ("already has a different result"). This covers any replay path, not only this one.

## Review round 7 (Codex): offline corrections of a recorded flip

The round 6 check dropped every queued order whose tie myK9Show had already decided, which also threw away a legitimate offline correction and warned falsely on unchanged groups. Each queued order now carries a baseline: the order myK9Show held when the flip was first recorded here (null for a tie still waiting). On reconnect: tie still waiting, send; myK9Show already holds the queued order, settle quietly; myK9Show still holds the baseline, send the correction; anything else, report a conflict and send nothing.

## Decision (Richard, 2026-12-16): ship without offline coin flips

Nine Codex rounds kept finding edges in the queued-flip code (account isolation, retiring a queued flip when an online flip replaces it, replay after a closed tab, correcting an already recorded flip). The last two need a database change: `set_class_tie_order` would have to check the expected previous order under the class lock. The queue was cut from this PR. Offline placing, the parity fixtures and the reconnect comparison stay. Offline coin flips move to a follow-up that adds the server-side expected-order check first.

## Review rounds 14 and 15 (Codex, whole-diff re-review after merging main)

Round 14 raised six findings. Two stay: a tie still waiting for a coin flip prints unplaced, never as a decided winner, and a class that is still incomplete records no snapshot. Four were tried and then backed out (Richard, 2026-12-17: trim to the clean version), because each fix opened new edges in round 15: a dead-uplink check beside `navigator.onLine`, per-class reconcile, notices tagged with their account, and naming server-only placed dogs. They move to a follow-up: failed score uploads must feed the reachability flag; per-class pending checks must include queued mutations with no cached row; untagged old notices need an owner stamp; print fingerprints must use the same tie projection as reports.
