# Offline "Mark class complete": no false "changed somewhere else" warning

> **Status:** Complete

MYK9-3796. Written after PR 6194 was parked (2026-12-30). Richard chose to build it, showing **Completed**, on 2026-12-31.

## The problem

A judge scores the last dog with no signal, taps **Mark class complete**, and reconnects. The phone
can ask which change to keep. Both sides mean the same thing. No data is lost, but the question
reads as if the scores might be thrown away.

## Why it happens (read from the code on main, not re-run)

- The server completes a class itself from its entries (`refresh_class_scoring_state`). While some
  of the phone's scores have arrived and some have not, it says `in_progress`.
- The tap also queues a class write, `status = completed` (`MarkClassCompleteOffer` →
  `updateClassStatus`).
- A download that lands in that gap sees: before = not started, phone = completed, server =
  in progress. `reconcileDirtyRemoteRow` reads three different values as a disagreement.
- The upload itself would have been fine: `ringside_update_class` accepts a stale write whose
  values already match the row.

For a class whose status nobody set by hand (`status_source = 'derived'`), the queued write adds
nothing. The server will reach the same answer from the scores.

## Why the earlier attempt failed

PR 6194 went through four designs, each with Codex findings.

| Design | What it did                                                                 | What broke it                                                                                   |
| ------ | --------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| 1      | Hid the conflict when the server looked behind the phone's scores           | A score reset or a dog added elsewhere looks the same                                           |
| 2      | Let the class compare rule accept `in_progress`                             | A dog added mid-class could be closed over                                                      |
| 3      | Queued the completion behind the scores and let the upload decide           | A reopened class could be closed without asking; later status changes could overtake it         |
| 4      | Did not send the completion, but saved "completed" on the phone's class row | A discarded score left the class reading complete; the local save could undo a hide-count scrub |

Designs 1 to 3 kept the queued write and tried to guess, afterwards, why the server said
`in_progress`. The row does not record why, so every guess had a case that broke it. Design 4 was
right to drop the write and wrong to store the answer.

## The approach: send nothing, store nothing, work it out on screen

A class is **finished on this phone** when all of these hold:

1. Its status was not set by hand, and it is not cancelled.
2. Every expected dog has a result (`isExpectedEntry`, `isAccountedFor`).
3. At least one of its score writes is still waiting to be sent. Refused scores do not count.

While that is true:

- No class write is queued. The check sits in `buildRingsideReplication().updateClassStatus`, so
  the button and **Class Options → Status → Completed** both follow it.
- Ringside screens show the state Richard picks (below), computed each time they read. The class
  row on the phone is not changed.
- The button is not offered.

This is the rule the app already follows elsewhere: a laptop shows a class it finished offline from
its entries (`useLaptopClassLifecycles`, MYK9-3162), and judge initials wait behind the scores and
never write the completion (MYK9-3728).

What it removes from the earlier problems: with no class write there is nothing to conflict, no
ordering against later status changes, and no reopened class to overwrite. With nothing stored, a
discarded score puts the class back by itself and the hide counts are never rewritten.

A class whose status **was** set by hand is sent as today, because the server will not complete it
from scores.

## What changes for the judge

- **Decision for Richard:** before the scores are sent, the class reads either _Completed_ (with
  "Scores still to send") or _In progress_ (with "Completes when the scores are sent").
- The second acceptance criterion changes in one case. If someone reopens the class or adds a dog
  while the phone is offline, there is no queued completion to ask about: the class just shows as
  not complete after reconnecting. Every other conflict prompts as before.

## Build

1. Failing test first: offline last score, then Mark class complete, then a download that reads
   `in_progress`. Expect no conflict. Also assert no class write is queued.
2. A new module beside `markClassComplete.ts` for the rule. It needs a pending-only version of
   `queuedWriteIdsForClass`, which today includes refused scores.
3. Use it in the capability adapter, the offer, and the class view model. `atShowDataAdapter.ts`
   is already over 500 lines, so the logic goes in the new module.
4. Cover the gap after the scores upload and before the class row downloads again, so the screen
   does not flick back to _In progress_. Re-read that class row when its last score is sent.
5. Confirm a passcode judge's phone has `statusSource` on its class rows.

No migration, no server change, no change to `@myk9/replication`.

## Testing

- The test in step 1, then: status set by hand (still sent); a dog with no result (still sent, as
  today); a refused then discarded score (class reads not complete); a dog added while offline.
- `pnpm typecheck`, `pnpm lint`, related tests, shuffled once.
- Browser walk of the issue's four steps on a phone, which PR 6194 never had.
- Codex review. The same convergence rule applies: a second finding on this path stops the work and
  comes back to Richard.

## Not covered

A judge who sets a status by hand offline (briefing, break) and then scores the class follows the
same rules as today.

## As built

- Step 1's failing test asserts that no class write is queued; without that write there is nothing
  for a download to conflict with.
- `withDeviceFinish` counts all of the class's unsent scores and needs none refused, so no
  pending-only version of `queuedWriteIdsForClass` was needed.
- A class card that reads Completed with scores still unsent now shows **Completed** rather than
  **Offline Scoring**, with the "N scores not sent yet" line above it.
- Step 4 was dropped (owner decision 2027-01-01). Holding Completed across the upload needed a
  remembered state that drew two further findings, so nothing is remembered: after the scores
  upload, the class may read In progress, and offer Mark class complete again, until the phone
  downloads the class row. Ringside score uploads already schedule that download.
