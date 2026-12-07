# Show Desk: scores a judge's device had refused

> **Status:** Active

Linear: MYK9-2017 (sub-issue of MYK9-2002, `docs/plan-judge-at-the-ring.md`, owner decision 6).

## Why

A refused score shows only on the judge's own phone, in Scores not sent. If the judge has left, nobody at the desk knows. Owner decision 2026-12-06: the judge's device sends a second call to report each refusal; `ringside_update_entry` stays untouched. Show Desk lists refused scores by dog, with the values, so the secretary can key them.

The "Before starting" re-check: the owner pulled the issue forward on 2026-12-06 and chose the shape, so it is wanted now.

## Shape

- **Device.** When the phone is online and its queue holds a refused score this sign-in saved (the newest version for the dog, still what the phone holds), it calls `report_refused_score` with the change id, the dog, the score and the judge's reason sentence. Once per change per app session; a report that does not reach the server is tried at the next queue read. The score and the queue are never touched.
- **Server.** `ringside_refused_scores`, one row per change. The caller needs a role at the show (the same people who can score there). Show, class and judge come from the server, only score columns are kept, and one caller can report at most 500 per show. No client reads the table directly.
- **Show Desk.** A "Scores refused on a judge's device" card, only when there is one: "2 scores from Pat Donovan's device were refused", then each dog with every saved score field (the words the judge's list uses) and why. **Key it in** opens the dog in the class's paper scoring; **Done** closes it.
- **Closing on its own.** A score a person saves for the dog after the report (the judge's Try again, a correction, the secretary keying it) closes it. A placement recalculation does not.

Not in scope: a score that never reached the server at all (still only on the phone), and alerts or pushes.

## Testing

- `supabase/tests/myk9_2017_refused_scores_test.sql`: who may report, list and close; server-resolved fields; one row per change; newest per dog; closing by a later score and by Done.
- Unit: the device's report call and its once-per-change rule; the Show Desk wording and grouping; the card renders, links and closes.
- After `db push` and a deploy: on the mock show, refuse a score on a judge's phone (for example a Qualified with no time from an old device, or a class reassigned to another judge) and check Show Desk lists it, Key it in opens the dog, and Try again on the phone clears it.
