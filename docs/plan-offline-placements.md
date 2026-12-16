# Offline placements and coin flips: one laptop places a class with no internet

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

## What it does

1. **Overlay on read.** `getReplicatedSecretaryEntriesForShow` (the one read Show Desk, Results, reports and result labels share) replaces `final_placement`, `placement_tie` and `placement_tiebreak` with the device's own for a class that, with no connection, holds a score not yet sent, has a coin flip waiting, or has a snapshot waiting for the server. A class is placed only once every dog it still owes a run is accounted for, as `refresh_class_scoring_state` does; until then its placements are blank. Everything else shows the server's placements untouched. Printed sheets and labels (`reads.ts`) get the same overlay, so a sheet never disagrees with the screen.
2. **Coin flip offline.** The flip is kept in `localStorage` with the scores it was judged against and shown at once. A changed score voids it, as the server does.
3. **On reconnect** (`reconcileLocalPlacements`): wait until the device has no unsent change; send each flip once (`set_class_tie_order`), after dropping any order whose scores changed since it was recorded (a notice says so); only the server's own refusal (MK016/MK017) voids a flip, any other failure keeps it and waits; download the show; compare the server's placements, dog by dog in both directions, with the snapshot of what the laptop showed. The server wins on screen. A difference, or a flip the server refused, becomes a notice in the class panel naming the class and the dogs, kept until dismissed. Nothing is overwritten silently on a sheet already printed.
   Restructured after review round 2 (convergence rule): one reconciler per show owns its own retry timer, so a screen unmounting never strands it; each tie order is sent and settled on its own; the snapshot freezes once the laptop is online; the store records the signed-in account and another account neither sees nor sends it; the download waits for any sync already running.
   Codex round (9 findings) added: the store fails closed (no signed-in account known, or another account's work waiting: nothing is saved, and notices are neither shown nor dismissed by another account); a flip the laptop cannot keep says so instead of "saved"; an online flip retires any queued order for the same dogs; every cached report and printed-sheet read is invalidated when placements change; Release waits while a flip or comparison is queued for the class; reconnecting waits for failed or dirty scores too, and downloads fresh scores before checking a queued flip; the ranking-key read runs offline; a class whose show, class or trial could not be read here is not placed at all.
   Codex round 2 added: Release waits on queued placement work but the reconnect step waits only on unsent scores (two separate checks, so it cannot wait on its own queue); each online flip group retires its queued order as it is saved; a class whose rule is unreadable shows no placements; a write the laptop cannot keep hides the placements and says why, and reconnecting retries unsaved cleanup; offline-save refusals have mapped messages.
   Codex round 3 added: an online coin flip and the reconnect pass run one after the other per show (a lock), and the reconnect pass checks each order is still queued right before sending it; an order an online flip replaced is never sent again this session even if its removal could not be written (the secretary is told); "no account signed in" has its own message.
   Codex round 4 added: every queued flip save has its own id (re-recording the same order later is a new save); an order an online flip replaced disappears from the overlay, the Release gate and reconnecting at once, and its removal from storage is retried until written; a cleanup failure is reported even when a later group is then refused.
4. **Unchanged:** Post still needs a connection and says so.

## Known approximations

- The server clears a recorded flip whenever a score in the class changes; the device keeps a server-recorded flip until the server's answer arrives. The comparison in step 3 reports the difference.
- A dog scored on another device that the laptop never received cannot be seen; the comparison reports it after reconnecting.

## Testing

- Parity: `placementRuleParity.test.ts` and the SQL test (behavioral SQL tests run only in CI).
- Overlay, snapshot, flip voiding: `applyLocalPlacements.test.ts`; the entries read with the network off: `secretaryReadReplication.localPlacements.test.ts`.
- Reconnect: `reconcileLocalPlacements.test.ts` (waits for unsent changes, flips sent once and first, difference notice, refused flip, failed download, a flip kept after a network error, a flip dropped after a score change, a notice that survives a failed download).
- Coin flip: `useRecordCoinFlip.test.tsx` (offline keeps the flip, sends nothing), dialog and Show Desk bar tests.
- `verify:offline` on a real laptop (cold reload offline, a whole class typed in, placed and printed, then reconnect): recorded on MYK9-3130 by the owner's device walk, which MYK9-3133 owns.

## Review round 6 (Codex): replay after a closed tab

The retirement record lives in tab-session storage, so if an online correction's cleanup write failed and the app was closed and reopened, the old queued flip could come back. Instead of another storage record, reconciliation now checks myK9Show first: a queued flip is sent only when every dog in it is still shown as tied and waiting for a flip. Otherwise it is dropped with a notice ("already has a different result"). This covers any replay path, not only this one.

## Review round 7 (Codex): offline corrections of a recorded flip

The round 6 check dropped every queued order whose tie myK9Show had already decided, which also threw away a legitimate offline correction and warned falsely on unchanged groups. Each queued order now carries a baseline: the order myK9Show held when the flip was first recorded here (null for a tie still waiting). On reconnect: tie still waiting, send; myK9Show already holds the queued order, settle quietly; myK9Show still holds the baseline, send the correction; anything else, report a conflict and send nothing.
