# myK9 Platform Intent Document

**Date:** 2026-03-02
**Purpose:** Define the emotional intent behind every screen, interaction, and decision in the myK9 platform. This document is a compass for new work, not a mandate to redesign what exists.

---

## 1. Platform Soul

> _"The software disappears so the dogs can shine."_

myK9 serves people who love dogs, not people who love software. Our users are dog people first. Many are retired, most are volunteers, and all of them do this because they love the sport. The technology should never compete with that. It should feel like a calm, competent helper that handles the logistics so humans can focus on the dogs.

**Platform personality:** Calm. Simple. Respectful of your time and your expertise.

**What myK9 is NOT:**

- **Not flashy or trendy** — no animations for the sake of animations
- **Not clever** — no jargon, no hidden features, no "power user" shortcuts that leave beginners behind
- **Not demanding** — never makes you feel stupid, never asks you to remember how something works

---

## 2. Role Intent Map

Each role has a single intent word that captures how the software should make them feel. Every feature, screen, and interaction for that role should reinforce this word.

### Trial Secretary — _"That was easy"_

The secretary carries the most stress. The software should absorb complexity, not add to it.

| Moment                 | Target Feeling                           | What This Means in Practice                                                                                                                                                                        |
| ---------------------- | ---------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Opening the dashboard  | "Calm and oriented"                      | A cross-show home — see every show, spot what needs attention across them, land in the right place. Operational work for a specific show lives inside that show's workbench, not on the dashboard. |
| Setting up a show      | "The software already knows what I need" | Smart defaults, clone from previous shows, minimal required fields                                                                                                                                 |
| Night before the trial | "Everything is handled"                  | A clear checklist view — green checks, not a wall of data                                                                                                                                          |
| Show day chaos         | "I can handle this"                      | Scratches, move-ups, and changes are calm one-tap operations, not multi-step wizards                                                                                                               |
| After the show         | "That went smoothly"                     | Results export and judge reports done in clicks, not hours                                                                                                                                         |

**Anti-patterns to avoid:** Confirmation dialogs for routine actions. Multi-step forms. Technical error messages. Anything that makes the user feel like they need to "learn the software."

#### The secretary's six phases (standing spec, 2026-10-20)

A secretary's work on one show runs in six phases. Each phase has one home in the workbench. A proposed page, tab, sheet, card or button must name the phase it serves and the home it lives in; if that home already does the job, the proposal is a link to it, not a second door. If it fits no phase, it is rejected. Audits and the orchestrate skill's verify-then-weigh gate check proposals against this table; do not re-derive it.

| Phase                    | What the secretary does                                                                | Home                                                                       |
| ------------------------ | -------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| The show itself          | Details, dates, venue, Wi-Fi, withdrawal policy, publishing, status, cancel and refund | The show wizard and the Edit show details panel; status pill in the header |
| Entries                  | Review, payment, waitlist, move-ups, pulls, late entries                               | Entries tab (one home for approve)                                         |
| The day                  | Schedule, start a class, check-in, people at the show, access codes, incidents         | Overview cockpit; tools open one at a time from the Actions menu           |
| A class, start to finish | Run order, scoring, complete, check, post, print                                       | Overview's focused class panel (paper scoring is its own page)             |
| Paperwork                | What to print today; the full library                                                  | Overview's class checklist for today; Reports for the library              |
| After                    | Judge initials once per judge per day, submit to the registry, close the show, money   | Finish tab (judge-day rows, Submit, Close); Financial Report in Reports    |

Source: `docs/ia-review-secretary-show-workbench.md` § Mental Model Check, and the owner decisions on MYK9-953, MYK9-959 and the 2026-10-20 review.

### Judge — _"Invisible technology"_

The judge's eyes should be on the dog, not the screen. Every interaction should be muscle-memory fast.

| Moment               | Target Feeling | What This Means in Practice                                                                                                                                       |
| -------------------- | -------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Starting a class     | "I'm ready"    | One tap to begin, entry list already loaded, timer ready                                                                                                          |
| Scoring a dog        | "Tap and done" | Largest possible touch targets, minimal scrolling, instant feedback                                                                                               |
| Between dogs         | "What's next?" | After a save the app is back on the entry list with the saved score at the top; it never guesses who is next (dogs seldom enter in run order, MYK9-83, MYK9-2012) |
| Correcting a mistake | "Easy fix"     | Undo is obvious and immediate, not buried in a menu                                                                                                               |

**Anti-patterns to avoid:** Small buttons on tablet. Loading spinners between entries. "Are you sure?" popups. Anything that breaks the rhythm of the ring.

The Score Confirmation dialog on every scoresheet is deliberate and is not the "Are you sure?" popup above: it is the read-back the judge copies onto the paper sheet (result in words, times, faults, any reason), so it must not be removed, skipped or auto-dismissed.

### Gate Steward — _"I've got this under control"_

The steward is the traffic controller. They need a clear, glanceable view of what's happening now.

| Moment                      | Target Feeling              | What This Means in Practice                               |
| --------------------------- | --------------------------- | --------------------------------------------------------- |
| Starting the day            | "I can see everything"      | Full class list with check-in status at a glance          |
| Calling dogs                | "I know exactly who's next" | Running order is obvious, scratches are visually distinct |
| Handling a scratch          | "One tap, done"             | Mark absent without navigating away from the list         |
| Coordinating with the judge | "We're in sync"             | Real-time status — both see the same thing                |

**Anti-patterns to avoid:** Requiring navigation to perform common actions. Information hidden behind tabs. Stale data that doesn't match what the judge sees.

### Exhibitor — _"This respects my time"_

Exhibitors interact with the platform before and after show day. Every touchpoint should be fast and frictionless.

| Moment              | Target Feeling               | What This Means in Practice                                        |
| ------------------- | ---------------------------- | ------------------------------------------------------------------ |
| Entering a show     | "That took 30 seconds"       | Pre-filled dog info, remembered preferences, minimal taps to enter |
| Checking schedule   | "I know where to be"         | Clear, simple view — ring, time, class. No clutter.                |
| Viewing results     | "There it is"                | Results appear quickly, easy to find their dog, shareable          |
| Managing their dogs | "Everything is in one place" | Dog profiles, entry history, title progress — no hunting           |

**Anti-patterns to avoid:** Long registration forms. Requiring re-entry of information the system already knows. Making an exhibitor hunt for their own results. Making the user feel like they're doing data entry.

**Results are private unless the exhibitor says otherwise** (owner, 2026-11-13; built in MYK9-969). An exhibitor always sees their own dogs' results. Anyone else, signed in or not, sees a result only when everyone on the entry (owner, co-owner, handler) has turned on "Show my results publicly" in their account and the club has not made the show private; otherwise they see "Private entry" in its place. "Easy to find" and "shareable" describe an exhibitor's own results and results they chose to make public. Never widen who can see a result to make a page simpler. A placed exhibitor is asked once, in context, whether to turn the setting on; nothing changes until they answer.

### Site Admin — _"The platform is healthy"_

The admin sees the big picture. Their experience should be about oversight, not micromanagement.

| Moment                 | Target Feeling            | What This Means in Practice                               |
| ---------------------- | ------------------------- | --------------------------------------------------------- |
| Opening the dashboard  | "Everything looks normal" | Key metrics at a glance, problems surfaced automatically  |
| Investigating an issue | "I can drill down"        | Clear path from summary to detail                         |
| Managing users/clubs   | "Standard operations"     | Bulk actions, search, filters — efficient for power users |

---

## 3. Design Guardrails

Universal rules that apply across every role and every screen.

### Accessibility First

Our users are not 25-year-old engineers. Many are retired, with varying levels of tech comfort and physical ability.

- **Large touch targets** — minimum 44x44px, prefer 48x48px on tablet views
  - The floor is the rule. `Button`'s `sm` (32px) and `RowActionMenu`'s `sm`/`md`
    (32/36px) are the only sanctioned way below it, and they are permitted **only**
    in dense data grids and scoring surfaces — a scoresheet, a conflict resolver, a
    sync panel — where a 44px control would genuinely break the layout.
  - They are **never** permitted for a primary action, a destructive action, or any
    control that is the only route to one. A row-action menu is often the only way
    to reach delete or scratch on that row; shrinking it is exactly the case this
    rule exists to prevent.
  - Anything else — an action on a settings page, a public call to action, a link in
    an admin list — takes the floor, whatever it looks like next to its neighbours.
  - Writing this down is the point. Before 2026-09-01 the exception existed only as
    the comment `// "Compact areas"` on the variant, which nobody could enforce and
    317 files had quietly adopted. The measurement sweep
    (`MYK9_MEASUREMENT_SWEEP=1`) now reports every control below the floor, so a
    new sub-44px control on a non-dense surface shows up as a finding rather than
    passing review because it looked fine (MYK9-277).
- **High contrast text** — WCAG AA minimum, prefer AAA for primary content
- **Readable font sizes** — 16px body minimum, never below 14px for anything
  - In myK9Show, the `text-xs` Tailwind token is intentionally raised to 14px. It is the
    caption step and the absolute floor — secondary text only, never body copy.
  - Body copy is `text-sm`, which the app raises to 16px. From there the text range is
    geometric at 1.25 — 16 / 20 / 25 / 31 — so adjacent steps stay far enough apart to
    read as a hierarchy. (The 14px caption step sits below that ladder rather than on it:
    14→16 is only 1.14, which is why the ratio rule starts at `text-sm`.) Above `text-xl`
    the display range is deliberately **capped**
    (36 / 42 / 48 / 56 / 66) rather than continuing the ratio: `text-5xl` and `text-6xl` are
    the running clock on the live scoresheets, inside `overflow-hidden` cards, and a
    geometric top end clips a judge's scored time at phone width. The whole scale lives in
    one `fontSize` block in `apps/myk9show/tailwind.config.js`; change it there, never per
    component.
  - **The 16px floor is a rule about the body token, not a guarantee about any given page.**
    Raising `text-sm` does not move the ~1700 `text-xs` uses, so a real page still renders a
    mix of 14px and 16px. When you write new UI, `text-xs` is for captions, badges and
    metadata; anything a user reads as content belongs at `text-sm` or above. Existing
    `text-xs` that is really content (class fees, a dog's registered name) is worth moving
    up, one surface at a time.
  - `apps/myk9show/src/test/design/typeScale.test.ts` enforces this by compiling the real
    config and asserting computed styles rather than grepping the config text (MYK9-220).
    It covers the 13 `text-*` utilities — the ten the config declares plus `7xl`–`9xl`,
    which stay at Tailwind's defaults and are checked so a raised `6xl` cannot quietly
    overtake them. It cannot see **arbitrary values**: `text-[10px]` and friends are
    invisible to it, and 103 uses below the 14px floor exist today. Do not add more.
  - `text-5xl` and `text-6xl` additionally carry a hard px ceiling in that test, derived
    from the 287px scoresheet timer card. Re-measure that card before raising either.
  - Exception: print/export templates may use smaller fixed sizes when fitting official forms.
- **No hover-only interactions** — everything must work on touch devices
- **No gesture-only actions** — swipe is a shortcut, never the only way

### Calm Over Clever

- **No surprise animations** — motion is purposeful (showing state change), never decorative
- **No notification overload** — batch non-urgent updates, surface only what needs immediate attention
- **Error messages in plain English** — "We couldn't save that score. Tap to try again." Not "Error 409: Conflict."
- **No software jargon in the UI** — use dog show terminology (which users know), not technical terminology

### One Menu, One Glyph

Every overflow menu ("more actions") shows **sideways** three dots (⋯, `MoreHorizontal`), on every screen. Never upright dots. Use `RowActionMenu`, which draws them for you. A drag handle is not a menu and keeps its grip icon.

### Respect the Clock

- **Every common action completes in 1-2 taps** — if it takes 3+, redesign it
- **Smart defaults everywhere** — pre-fill what the system already knows
- **Remember user preferences** — last-used ring, preferred view, recent dogs
- **No dead ends** — every screen has an obvious next step or way back
- **Readiness chips land on the fix** — a readiness chip may only ship if its destination contains the affordance that clears it. If the destination only explains the problem, keep narrowing the route or add the clearing action to the existing destination surface.

### Dialog or Slide-Out: Decision vs Work

A **dialog** is for a decision. A **right slide-out panel** is for work or reference the user wants beside the page.

| Use a **dialog** when…                                              | Use a **slide-out** when…                                       |
| ------------------------------------------------------------------- | --------------------------------------------------------------- |
| The task is a decision: confirm, pick one thing, fill 1–3 fields    | The task is work or reference: a form, a card, a list, a log    |
| The user must answer before anything else, so blocking is the point | The user may want to see the page behind it                     |
| It ends in one tap                                                  | It is longer than about 4 fields or scrolls                     |
| It is destructive or irreversible (always a dialog)                 | It shows one entity's details the user opens, reads, and closes |

- **Quick tests:** can it be answered in under 10 seconds with a clear yes/no or pick (dialog)? Does the user need the page behind it (slide-out)? More than ~4 fields, or does it scroll (slide-out)? Destructive (dialog, even when a slide-out launched it)?
- **Never stack a dialog on a slide-out for a routine step.** A destructive confirm is the one exception.
- **Never use a slide-out for a one-field question** just because a slide-out is already open.
- **A slide-out holds one thing.** A panel opened from a menu row shows only the tool or record the user chose; the menu is the index, so the panel never repeats it as a list.

### Say Which Act Happened: Withdraw vs Pull

An exhibitor leaving a class does one of exactly two things, and the app must never tell them one and store the other (MYK9-632).

| Act          | When                                                 | Stored `entry_status` | Reason                                                        | Who decides the refund                               |
| ------------ | ---------------------------------------------------- | --------------------- | ------------------------------------------------------------- | ---------------------------------------------------- |
| **Withdraw** | A recognised reason the rulebook names               | `withdrawn`           | `withdrawal_reason_code` — `in_season` or `judge_change` ONLY | The premium's rules, confirmed by the show secretary |
| **Pull**     | Anything else — the exhibitor has decided not to run | `scratched`           | none, by definition                                           | The club, on the secretary's reconciliation surface  |

- **Neither act moves money** (owner decision 2026-09-17). Both are available on a **paid** entry, and both write exactly two things: the status and the reason code. No refund column, no Stripe call, no platform-balance movement. The exhibitor's click RECORDS what happened; the secretary confirms the refund afterwards. The old "This entry is paid — request a refund instead of withdrawing" refusal read as caution and behaved as a trap: it left a paid exhibitor with no honest way to say they were not coming, and it kept their row out of the only queue where the decision gets made.
- **A paid removal must stay REACHABLE.** Both acts land in the secretary's reconciliation queue while paid online and undecided, with the same Issue refund / Deny refund controls. A withdrawal appears there only when it carries a reason code — every secretary-side removal lands in `withdrawn` too, and sweeping those in would invent an obligation nobody agreed to.
- **The copy says who decides, never how much.** "Refund per the premium's rules; the show secretary confirms it." The app holds neither the premium nor the club's processing fee, so any sentence naming an amount is a promise the secretary would have to break.
- **The reason list is a rulebook fact, not an app constant.** AKC and UKC recognise both reasons; ASCA shows offer judge change only, because bitches in season may compete; ASCA's scent rules name no judge-change rule, so ASCA copy never cites one. UKC also requires a vet certificate. It lives in `@/features/registries/withdrawalPolicy.ts`.
- **The AKC 30-minute cutoff is real, recorded, and NOT enforced.** AKC expects a withdrawal at least 30 minutes before the first class of the day. The app cannot evaluate that clock: `classes.start_time` is populated on 1 of 35 live classes and there is no class-date column at all, so the instant does not exist to compare against. The minutes live on `cutoffMinutesBeforeFirstClass` in `@/features/registries/withdrawalPolicy.ts` as DATA with no consumer — so wiring it later is a call site, not a schema change — and the expectation is stated as guidance on the In season reason rather than gating an action on a guess. **Open for the owner:** either the schedule gains a reliable per-class start instant, or the cutoff stays advisory.
- **"Scratch" and "Pull" are the same act, and the word is Pull.** The stored value keeps its `scratched` spelling — the reconciliation surface keys on it — and no rendered surface says "scratch" to anyone. Where a pre-show pull and a day-of pull sit on the same card, the day-of one says **pulled at the show**: one word for one act, two announceable strings for two moments.
- **The dialog may name what she PAID, never what she will GET** (MYK9-2001). Before she confirms, the chooser shows the entry's own recorded fee and, on an online payment, the order's recorded service fee ("Entry fee $30.00: the secretary decides on a refund. Service fee $2.10: not refunded."). A paid amount is a recorded fact; a refund amount is a promise the secretary would have to break. The service fee is charged once per order, so its figure is shown only when the order paid for this one entry. A check or cash entry has no service fee line, and neither has an entry paid another way (a group payment, credit) unless a card charge for it carried one. The email keeps the same rule: "you're out" names the dog and classes, says the trial secretary will decide whether to issue a refund, and promises no amount and no date. After the club has been paid, it says only "The club will contact you about a refund." (MYK9-1953 is undecided). The outcome email is MYK9-2249.
- **A pull is never promised as unrefundable.** The copy says refunds for a pull are at the club's discretion, and the secretary's Issue refund / Deny refund is what makes that true. Once a decision exists, the row reports the DECISION ("refund issued" / "refund denied") instead of still offering one.
- **A `withdrawn` row with no reason code says nothing about money.** That state is a secretary Decline/Reject, or a row written before this rule existed — not an exhibitor's act. It is excluded from the refund queue, so no surface may advertise a refund for it.
- **The failure path speaks in the verb of the act.** An exhibitor who clicked Pull is never told to "try withdrawing again".
- **Both tiers write the act.** A secretary using the same chooser writes `scratched` for a Pull and `withdrawn` + the code for a Withdraw, through the lifecycle path their RLS admits. Routing both to one transition is how a manager's Pull became a withdrawal the Pull tab could not see.
- **Day-of ringside pull is a different column.** `check_in_status = 'pulled'` at `/at-show` is untouched by this rule.

### Offline Is Normal, Not Broken

- **Never show "No internet" as an error** — show it as a quiet status indicator
- **Local saves are instant** — the user never waits for a network round trip
- **Sync is background and silent** — no progress bars, no "syncing..." modals
- **Conflicts resolve calmly** — when sync conflicts occur, present clear choices, not technical diffs

---

## 4. The Litmus Test

Before shipping any feature, ask:

1. **Could my mom use this?** — If it requires explanation, simplify it.
2. **Does it match the role's intent word?** — Secretary: "easy." Judge: "invisible." Steward: "in control." Exhibitor: "respects my time."
3. **What happens with no internet?** — If the answer is "it breaks," redesign it.
4. **How many taps?** — If a common action takes more than 2, reduce it.
5. **What does the error state look like?** — If it would stress someone out on show day, rewrite it.
6. **Is the text big enough to read outdoors on a tablet?** — If you have to squint, increase it.

---

## 5. Protecting Intent From Erosion

Every optimization — even a reasonable one — can sand off the emotional layer if the builder doesn't know _why_ something was done that way. This is "intent erosion": the software gets functionally better but emotionally flatter, one perfectly reasonable change at a time.

### The `// INTENT:` Comment Convention

When code encodes a deliberate UX or brand decision that might look wrong, unnecessary, or ripe for "improvement," mark it:

```typescript
// INTENT: Judges redirect to /exhibitor/dashboard (not /judge/dashboard)
// because the judge dashboard isn't ready for production yet.
// When it is, update this AND the judge onboarding flow.
navigate('/exhibitor/dashboard', { replace: true });

// INTENT: The southern-style greeting in the support agent is intentional
// brand voice, not informal tone. Do not "professionalize" it.
const greeting = "Hey there! How can I help y'all today?";

// INTENT: This 200ms delay before showing the score confirmation is
// deliberate. It prevents judges from accidentally double-tapping
// through scores. Do not remove as a "performance optimization."
await delay(200);
```

Use `// INTENT:` when:

- A design choice looks like a bug or oversight but isn't
- Removing or "fixing" something would break the emotional experience
- A trade-off was made deliberately (slower but calmer, less efficient but simpler)
- The _why_ behind a decision matters more than the _what_

### Put Intent in the Builder's Path

This document is referenced in `CLAUDE.md` so that AI tools building on this codebase encounter it before making UX-facing changes. When onboarding new developers, point them here before they start changing things.

---

## 6. App Boundary: one platform, ringside at `/at-show`

**Decision (2026-03-14, re-anchored 2026-07): myK9Show is the complete platform. Ringside scoring lives inside it at `/at-show`.**

> **(2026-07: myK9Q absorbed into `/at-show`; section re-anchored.)** The monorepo `apps/myk9q` app has been **deleted** — its ringside scoring role was absorbed into myK9Show's `/at-show` surface and the shared `@myk9/*` ringside packages. Do not rebuild `apps/myk9q` or wire links to it. (The separate legacy production app at myk9q.com lives in its own repo and is untouched by this monorepo; it is not the `/at-show` experience described here.) The intent below is preserved verbatim in spirit — every ringside quality now attaches to `/at-show`.

myK9Show is the end-to-end system for every role and every moment — before, during, and after the show. Everything a user needs is available in myK9Show. The `/at-show` surface within it is purpose-built for ringside use: judges scoring dogs and gate stewards managing ring flow, where offline capability and tablet-optimized touch targets are critical.

### myK9Show — "The complete platform"

The full end-to-end system for all users across all phases of a show.

- Discover, browse, and enter shows
- Manage dog profiles, career history, and title progress
- Show-day experience: check-in, run order, notifications, live results
- Secretary show management and day-of operations
- Judge assignments and scheduling
- Club management
- Spectator features: TV display, announcements, public results
- Admin oversight and analytics

### `/at-show` — "Ringside scoring"

The lightweight, offline-capable ringside experience inside myK9Show, purpose-built for in-ring use on tablets.

- Judge scoring interface (large touch targets, muscle-memory fast, "invisible" to the judge)
- Gate steward run management
- Full offline support via IndexedDB replication (critical for venues with poor connectivity)
- Optimized for tablet in landscape orientation at ringside

### Relationship

Ringside is not a separate app — it is a mode of myK9Show reached at `/at-show`, gated to judges and stewards with active ringside access:

- One codebase, one Supabase project, one auth session — no re-login, no cross-app hop
- myK9Show is the primary experience for all users; `/at-show` is the focused ringside surface judges and stewards drop into at the ring
- Exhibitors, secretaries, spectators, and admins do their work in the main app; they never need the ringside surface

**Guidelines for new features:**

- Build it in myK9Show — it is the complete platform
- Ringside scoring / gate-steward functionality that requires offline support and tablet-optimized touch targets belongs in the `/at-show` surface, not a new app
- Do NOT fragment ringside back into a standalone app — if an exhibitor needs show-day info, build it in the main myK9Show surfaces

### In-App Navigation

**Into ringside (`/at-show`):**

- Judge assignment → "Open Ringside Scoring" (only for judges/stewards with active ringside access)
- Bare `/at-show` → smart landing (anonymous → sign-in / passcode; authed → auto-jump or ringside home)

**Out of ringside, back to the main surfaces:**

- Show details → "Enter this show" (registration wizard)
- Profile → exhibitor dashboard
- Results → career results history
- Dog view → dog profiles

**Implementation rules:**

- Navigation stays in-app (same origin, same session) — no external-app tab hop
- Ringside access has two gates: the `shows.unified_ringside_enabled` flag and access (passcode overrides RBAC)
- URLs are environment-aware (staging vs production) via shared config

---

## How to Use This Document

- **New features:** Check against the role intent map and design guardrails before building.
- **Existing features:** When touching a screen for other reasons, check alignment and improve incrementally.
- **Design disagreements:** Use the role's intent word and the litmus test as tiebreakers.
- **Code reviews:** Flag anything that violates the guardrails.
- **Before refactoring UX code:** Read the relevant role section. Ask whether the change preserves the target feeling.
- **When something looks "wrong":** Check for `// INTENT:` comments before "fixing" it.

This is a living document. Update it as we learn more about our users.
