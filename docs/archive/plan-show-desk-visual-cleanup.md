# Show Desk visual cleanup: fewer boxes, one main action, color only when it means something

> **Status:** Complete

Tracking: MYK9-2968. Owner approved the mockup on 2026-12-12; the approval comment on the issue holds the pattern rules and every decision. This plan turns them into code. It is a visual pass: no workflow, data or permission changes, no new page and no second checklist.

## Rules being applied (from the approval comment)

1. Fewer boxes: one white work surface on the ivory page, hairline dividers between rows, no card inside a card.
2. Color only when it means something: red blocks, amber warns (and the in-ring dot), green is done, terracotta is the one main action, links, the current step and the selected edge, grey is routine.
3. Type: 24/600 class name, 15-16/600 row titles, 14 body, 13 details, 12 caps for group labels; armbands are bold ink numbers in the entries table.
4. One spacing scale, 44px phone and 40px desktop targets.
5. One main action per section.

## Phases (one branch, one PR, one commit per phase)

### Phase 1: class list

- `TrialGroupCard` gets a `flat` variant for the cockpit: no card border or shadow, a heading row and a hairline under it. Ringside keeps the card (MYK9-1739).
- `CockpitScheduleRow`: rows lose their card border and read as divided rows. Selected = tint plus a 3px terracotta left edge. The status badge pill becomes plain words, colored only when the state means something (done green, cancelled red, the rest ink or grey).
- `ClassProgressBar` takes an optional fill class; the cockpit draws the scored part green. Ringside keeps terracotta.

### Phase 2: focused class panel

- Header: drop the visible Edit class button (owner, 2026-12-12); Edit class stays first in the ··· menu.
- `ClassStepBar`: a 7-segment bar under the summary whose segments match "x of 7" (the paperwork pair shares one bracketed label), labels worded by state (Not reached / Current / Done table in the approval comment). The detailed step list stays closed by default. The Next action becomes the one filled button.
- `InRingTile`: one tinted line instead of a bordered box.
- Entries table: armbands as bold ink numbers (an `ArmbandBadge` `plain` variant, not ad-hoc text).

### Phase 3: page lines

- Needs attention: collapsed by default at every width, blockers named in the summary line, the choice remembered for the session; routine kinds (preparation, closeout, administrative) grey, active work amber, blockers red.
- Header Actions button: outline instead of a filled label (app-wide header).

Also in this PR, after the owner saw the first pass (2026-12-12, "finish"): the waitlist offer moved inside the open Needs attention strip, which is one folded line across the top; the publishing requirements fold to one amber line on every day; pending payments and entries are grey preparation items, not red blockers; the schedule heading is one compact row; trial headings say classes done and running; the class header shows the trial as a grey fact; In ring is one line with the amber dot; the handler rides under the dog and place hides on a phone; and the class check-in question waits behind an amber "N not checked in" button in the class header, so the entries keep the window (MYK9-1989). On a laptop the class's next step is one tinted line above the entries (owner, 2026-12-12: the checklist leads, as in the mockup): the small checklist bar, the count, the next step and its button, the dog in the ring, and Show steps, which also opens the print records. Five whole entry rows show at 1280x800 and six at 1440x900; the MYK9-1989 spec now checks those counts and that the next step leads.

Design pass after the Codex critique (owner, 2026-12-12: "one line done properly, with six visible entry rows at 1280x800", responsive by workspace, not screen width): the checklist is one line (`Checklist N of 7 done`, the dots, the next action's button, `Steps`) when the class panel is narrower than 600px or the window is shorter than 1000px, and the full labelled bar with a "Next" line and its detail otherwise (`checklistLayout.ts`). Opening the steps lists them as plain rows with no boxes; in the full form the button moves up beside Hide steps and the "Next" words go, since the NEXT row says it. Entry rows are 49px (compact cells, a 44px menu button), statuses are plain text with a small dot, Place hides and cells tighten when the entries section is narrow (a container query), and the breed/handler line truncates, so the Result column never clips with the Shows list open. The pinned class header is two lines (name and controls; status, judge, times and trial in grey). Class rows are two or three short lines with the judge and times in one grey line; the selected class has a terracotta left accent; the Filter sits beside the schedule heading; and the waitlist offer is a link in the attention line, not a pill. The MYK9-1989 spec now requires six whole rows at both 1280x800 and 1440x900. The phone entries table still scrolls sideways; that is MYK9-2969 (mobile).

## Testing

- Unit: update the tests that pin the old classes (`CockpitScheduleRow`, `ClassStepBar`, `inRingTile`, `CockpitAttentionStrip`, `SecretaryCockpitFocusedClass.compact`, `AppHeader.headerActions`); add tests for the step-segment model and the state labels, the flat trial header and the session-remembered attention choice.
- `pnpm typecheck`, `pnpm lint`, the app suite once with `--sequence.shuffle`.
- e2e: update `showDeskEntriesAboveFold.spec.ts` for the removed Edit class button (reach it through the ··· menu).
- Browser: Show Desk at 1440x820, 1280x800 and 375 with seeded data; at least 6 entry rows visible on the laptop sizes; screenshots on the issue.
