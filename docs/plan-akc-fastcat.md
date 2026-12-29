# AKC Fast CAT support

> **Status:** Active

Planning only. Nothing here is built. FastCAT stays hidden from the trial type list
(MYK9-3502) until the owner starts the work, and the start is held until scent work has
launched and the Julieanne rehearsal testing is done.

Read against `main` at `114e1a4e` and AKC's rules as downloaded on 2026-12-27.

## Sources

| Source                                                                                                                                                                                                                                                                              | Use                              |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| [Coursing Ability Test and Fast CAT Regulations](https://images.akc.org/pdf/rulebooks/REFCAT.pdf), amended October 2022, with the January 1, 2026 insert.                                                                                                                           | The rules                        |
| [Fast CAT E-Results Template](https://www.akc.org/sports/coursing/fast-cat/e-results-template/)                                                                                                                                                                                     | Results file                     |
| Club premiums with the official Lure Coursing entry form: [Jackson OTC, March 2026](https://jotc.org/wp-content/uploads/2025/12/2026-Mar-FastCat-Premium.pdf), [Northern Flyway GRC, July 2026](https://nfgrc.com/wp-content/uploads/2026/04/NFGRC-Fast-Cat-Premium-Final-2026.pdf) | Agreement text, how clubs run it |

Re-check all three before building; a newer insert can change fees or rules.

## What the rules say

| Topic                  | Rule                                                                                                                                                                                                                                                                                                                                                                                                   |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Test                   | Pass/fail 100-yard dash, one dog at a time (ch. 4 §1). No levels, no placements.                                                                                                                                                                                                                                                                                                                       |
| Officials              | No judge. A Huntmaster (16 or older) runs the field (ch. 2 §5).                                                                                                                                                                                                                                                                                                                                        |
| Timing                 | Break-the-beam electronic timer, to 1/100 second; two stopwatches averaged as backup (ch. 4 §2D).                                                                                                                                                                                                                                                                                                      |
| MPH                    | 204.545 / time, rounded to the hundredth after calculating (ch. 4 §5).                                                                                                                                                                                                                                                                                                                                 |
| Points                 | MPH x handicap by withers height: 18" and up 1.0; 12" to under 18" 1.5; under 12" 2.0 (ch. 4 §6). Not rounded to a whole number.                                                                                                                                                                                                                                                                       |
| Titles                 | BCAT 150, DCAT 500, FCAT 1,000, then FCAT2 and up every 500 (ch. 4 §7).                                                                                                                                                                                                                                                                                                                                |
| Eligibility            | 12 months old; AKC, FSS, PAL, Canine Partners (mixed breeds) or an accepted foreign number. No bitches in season (ch. 1 §2).                                                                                                                                                                                                                                                                           |
| Entries                | Official AKC entry form, one per dog per test; advance, day-of or both; optional numeric limit with optional stand-by dogs (ch. 2 §15). A dog enters once per event number.                                                                                                                                                                                                                            |
| Events                 | A test has its own event number and is one day. At most two a day and 12 a year per club (ch. 2 §3). Two a day may run concurrently or one after the other; the premium says which.                                                                                                                                                                                                                    |
| Roll call health check | An inspection committee of at least two club members of the event committee checks each entry for lameness, fitness and females in season, before any wraps go on, and measures height if needed (ch. 2 §7). A dog found lame or unfit, or in season, may not run and its fee is refunded in full (ch. 2 §11); the owner may report it before or at roll call. Scratches and no-shows forfeit the fee. |
| Premium list           | Officers, event committee (5 or more), chair, secretary, vet on call, hours, closing, fees, limit, run-out length, drag or loop, lure type, surface, fencing, ribbons, AKC permission statement and logo, and the official entry form (ch. 2 §8).                                                                                                                                                      |
| Results                | Due at AKC within 7 days: Secretary's Report, qualifier sheets, $4.50 event service fee per entry including scratches (ch. 2 §19 insert). $25 late, plus $5 a day.                                                                                                                                                                                                                                     |
| Ribbons                | Light blue for each dog that completes the dash (ch. 4 §9).                                                                                                                                                                                                                                                                                                                                            |

The e-results template takes, per **qualified** dog only: registration number, dog name,
handicap, time; it works out MPH and points. The club emails a CSV to
`performanceresults@akc.org` with the Secretary's Report.

## Is it the simplest next sport?

Yes for scoring, no for "nothing to work out". Simpler than Rally or Obedience: no judge,
classes, scoresheet points or placements, and results are a short CSV. But it differs
from scent work where the app assumes scent work: there is no judge, many entries arrive
on the day, a dog often runs twice in a day, and it has its own entry agreement, premium
items and roll call. NACSW would still be less work, for a narrower audience.

## Where the app stands

| Area               | Today                                                                                                                                                                                                                                          |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Score sheet        | `AKCFastCatLiveScoresheet.tsx` exists, unused. Uses handicap 2.0 for every dog (MYK9-3470), rounds points to a whole number, shows MPH to one decimal, and is built around an app stopwatch, not a beam timer.                                 |
| Points storage     | `entries.points_earned` is `INTEGER`; FastCAT points have decimals.                                                                                                                                                                            |
| Dog height         | `dogs.height` and `entries.jump_height` are free text for jump heights. Nothing holds a FastCAT handicap.                                                                                                                                      |
| Placements         | `recalculate_class_placements` ranks qualified entries. FastCAT must get none.                                                                                                                                                                 |
| Timed results      | `private.trial_type_is_timed` and `placementRule.ts` list scent sports only.                                                                                                                                                                   |
| Agreement          | One per organization: `Registry.exhibitorAgreement`, and `organization_agreements.organization` is `UNIQUE`. The Lure Coursing form adds a sentence the stored scent text lacks (the event veterinarian decides whether an injury is serious). |
| Premium rules      | `premiumSportRules`, required facts (AKC requires a judge) and `AKC_PREMIUM_SCOUTING_STATEMENT` are per registry.                                                                                                                              |
| Entry form         | `akcEntryFormAppendix.ts` fills the Scent Work form.                                                                                                                                                                                           |
| Minimum age        | One constant, `MIN_ENTRY_AGE_MONTHS = 6`.                                                                                                                                                                                                      |
| Results deadline   | `resultsDeadlineCoversTrialType` counts scent and nosework only.                                                                                                                                                                               |
| AKC results export | Skips non-scent entries (MYK9-2157).                                                                                                                                                                                                           |
| Reused as is       | Entries, payments, armbands, check-in, offline replication, one entry per dog per class, waitlist.                                                                                                                                             |

## Design

### 1. Sport rules become their own block (reused by Rally and Obedience)

Move what a sport's rulebook decides off `Registry` and onto `RegistrySport`: exhibitor
agreement, premium rules and statements, required premium facts, entry form, officials
needed, minimum age, event service fee, results deadline and submission kind. `Registry`
keeps identity: name, license wording, registration field.

`RegistrySport` is today shaped for scent work (levels and elements). Split it into a
common part (the list above) and a `family` part (`scent` or `timed-dash`), so FastCAT
does not fake a level.

Do this first, as a behaviour-preserving change for scent work, proven by unchanged
premium, agreement and entry form outputs. The `generate-premium` edge function needs the
same split. A migration adds `sport` to `organization_agreements`; the saved offline
agreement is keyed by organization and sport. A cart holding both sports asks for both
agreements.

### 2. FastCAT data

- A trial is one AKC test: trial type FastCAT, its own event number. No new event model.
- Dogs are divided into running blocks, which stand where classes stand in scent work
  (owner, 2026-12-27). A block is stored as a class in the trial, so run order, check-in,
  offline use and a dog limit come with it. AKC's glossary describes the same thing: a
  running order set into time blocks.
- A dog runs once per test (ch. 1 §2), so it sits in one block of a test. The existing
  one-entry-per-class rule does not cover that; add a one-per-trial rule for FastCAT.
- Course facts on the trial: run-out yards, drag or loop, lure type, surface, fencing,
  and for two tests a day, concurrent or consecutive.
- Handicap group on the dog (under 12", 12" to under 18", 18" and up, needs measuring),
  copied onto the entry and confirmed at roll call. The entry's copy is what scores, so
  editing the dog later never changes a past result.
- Store time and handicap. MPH and points come from one function in `@myk9/core`, used by
  the sheet, results, exhibitor pages and the CSV. `points_earned` stays unused for
  FastCAT, which avoids changing its type under the views that read it.

### 3. Secretary and exhibitor flow

- Setup: pick FastCAT in the wizard; add the blocks in place of classes; no judges step.
- Entry: height group, 12-month minimum, registration number, pick the tests.
- Roll call: one step per entry for check-in, health check and height. Mark passed, lame
  or unfit, or in season. A barred entry drops off the run list and queues a full refund
  for a person to approve, never automatic.
- Running: mark each dog's time and Q, NQ, Excused (counts as a scratch) or DQ.
- After: results by dog, e-results CSV, Secretary's Report counts (entries, scratches,
  fees at $4.50), 7-day deadline on Finish.

### Sighthound club awards

Some clubs list sighthounds separately from other breeds in their own special awards,
mainly so the other breeds have a chance (owner, 2026-12-27). AKC gives Fast CAT no
placements, so this is a club award only: show the fastest dogs as two lists, sighthounds
and all others (mixed breeds included), and record nothing on the entry. A club offering
it must explain it in the premium list (ch. 4 §9).

### Health check at roll call

- **Who records it:** the inspection committee's answer, entered by whoever works the roll
  call desk.
- **Once per run:** a dog is checked before each run, so a dog with two runs is checked
  twice (owner, 2026-12-27). The regulations say "each entry" and do not mention runs.
  Each entry is cleared on its own; there is no one-tap clearance for both.
- **Later in the day:** the Huntmaster tells the chair about a dog that looks lame and may
  excuse an unfit dog (ch. 2 §5, ch. 5 §1). An excused dog counts as a scratch, unlike
  one barred at roll call, so the two need separate marks.
- **AKC fee:** the $4.50 event service fee is not owed on an entry refunded in whole
  (ch. 2 §19 insert). An entry leaves the Secretary's Report fee total only once its full
  refund has completed, not when the dog is barred. Barred entries with a refund still
  waiting or failed stay in the total and are listed on the report screen.

### Not in the first version

Coursing Ability Test (CAT), title tracking beyond showing each run's points, a link to
beam-timer hardware, junior handler paperwork, printed ribbons.

## Owner decisions

| Question                                     | Answer                                                                                                                               |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| How do times get in from the timer?          | Decided (owner, 2026-12-27): one fast list at the timer table.                                                                       |
| How is running order handled?                | Decided (owner, 2026-12-27): dogs are divided into blocks and run when ready within one.                                             |
| Fast CAT in the same show as scent work?     | Decided (owner, 2026-12-27): first version is Fast CAT shows only.                                                                   |
| Who puts a dog in a block?                   | Decided (owner, 2026-12-27): the exhibitor picks at entry; the secretary can move dogs.                                              |
| What do screens call the pre-run inspection? | "Health check" (owner, 2026-12-29). AKC's "roll call" is where it happens.                                                           |
| Time keypad at the timer table?              | Phones use the built-in number pad with Save just above it; tablets use a drawn pad (owner, 2026-12-29). Typing 814 is 8.14 on both. |
| Save a time, or read it back first?          | Save at once, with Undo (owner, 2026-12-29).                                                                                         |
| Time for a dog with no roll call pass?       | Save it with a warning and flag it for the secretary (owner, 2026-12-29).                                                            |
| A flagged run nobody health-checked?         | The secretary chooses: send it to AKC with a note, or leave it out (owner, 2026-12-29).                                              |

Screen mockups: [`designs/fastcat/`](designs/fastcat/). Look and flow approved (owner, 2026-12-29).

## Build order

Each step is one PR and can be checked on its own. Migrations never share a batch.

1. Sport-rule split for scent work, no visible change (migration: agreement by sport).
2. Points function and handicap data, with MYK9-3470 fixed (migration: handicap, timed
   types, no placements). Closes the points bug while FastCAT is still hidden.
3. Setup and premium list, including the FastCAT required items and Lure Coursing entry
   form (migration: course facts).
4. Entry: height group, age rule, agreement, two tests a day.
5. Show day: roll call and time entry, offline.
6. Results: exhibitor view, CSV, Secretary's Report counts, deadline, closeout.
7. Turn it on: add FastCAT to `TRIAL_TYPES_BY_ORGANIZATION[AKC]`.

## Testing

- Value tests for MPH and points in all three handicap groups, including the rulebook
  examples (8.14 s gives 25.13 MPH; 9.09 s gives 22.50 MPH), and CSV rows checked
  against the AKC template's formulas.
- Characterization tests pinning scent work premium rules, agreement and entry form
  before step 1.
- Behavioral SQL tests: no placements for FastCAT, Qualified needs a time, grants and
  RLS on anything new.
- A browser walk of one test on a test club: set up, enter online and day-of, roll call,
  time runs offline, sync, export.

## Check before building

- Which breeds the club counts as sighthounds (start from AKC's lure coursing eligible
  breeds).
- Whether AKC rounds MPH before multiplying by the handicap. The regulation rounds MPH;
  the template's formula multiplies the unrounded figure. Ask CATFastCAT@akc.org or
  compare with a published result.
- Upload a sample CSV layout with AKC, or confirm it from a club that already files.
- That the app accepts Canine Partners (mixed breed) numbers at entry.
- Whether the target clubs hold a Fast CAT license; a club applies to AKC for one.
