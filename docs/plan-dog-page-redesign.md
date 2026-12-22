# Dog page redesign (Design D)

> **Status:** Active

Tracking: MYK9-3358 (phase 1). Design approved by Richard, 2026-12-22: canvas `https://claude.ai/artifact/ETq7EmPKb32C1od2tdN3ox`, boards `D-*`. Gap analysis by Richard, same day, against `main` at 9731a2d052.

## Goal

A better looking dog page. A presentation redesign: business logic, permissions, registration management, result release rules, offline behaviour, old links and the entry workflow stay.

## Rules for every phase

- Reuse the existing components and hooks. No new page.
- Every feature is free (owner, 2026-12-22; `premium_included` is on, MYK9-2598). No locked or upgrade states in the design, and all three career numbers show to everyone. The dormant subscription code stays as it is.
- Permissions come from `dogViewerAccess` and `useCanEditDog`, never from new role checks.
- Never strip titles out of a registered name, never compute a lifetime number from the recent activity list, never read an empty or failed query as "new dog".
- No emojis; drawn icons.
- Phases 1 to 3 add no migration.

## Phases

| Phase | Scope                                                                                 | Issue     |
| ----- | ------------------------------------------------------------------------------------- | --------- |
| 1     | Portrait header, About details, layout that follows the pane width, hide the dog list | MYK9-3358 |
| 2     | Tabs Overview, Shows, Titles, Records; old links kept                                 | MYK9-3361 |
| 3     | Overview: next show, recent results, new, retired, deceased and secretary states      | MYK9-3362 |
| 4     | Career numbers, progress rings, title trails (scent sports only)                      | MYK9-3363 |
| 5     | Agility and Rally title definitions                                                   | MYK9-3364 |

MYK9-3360 (a platform qualifying run counts toward AKC, UKC and ASCA titles at once) is fixed before phase 4.

## Phase 1

- **Header** (`DogHero`): large portrait, call name, registered name exactly as recorded, sex and status badges (status stays the control that changes it), camera button, Enter a show (moved from the rail; not for a secretary). No Edit button: Edit dog stays in the header Actions menu (owner, 2026-12-22, keeping the 2026-10-01 rule), so design D's button is not built. Delete stays inside the edit panel.
- **No photo:** large initial over a light paw watermark.
- **About** (`DogIdentityRail`): breed, born, color, height, weight, microchip, registrations, owner or primary contact. Beside the content when the page has room, below it when it does not. Room is measured on the page's own width, not the window.
- **Dog list:** a Hide list button on wide screens, using `MasterDetailLayout`'s `listHidden`; the choice is remembered.
- **Not in phase 1:** title chips and career numbers (phase 4), tab changes (phase 2), Overview content (phase 3).

## Phase 2

- **Tabs:** Overview, Shows, Titles, Records. Shows stacks Upcoming shows and Results, each with its own Add external button. Titles shows title progress and achievements, with a Statistics button in place of a second tab row.
- **Old links:** `section=career` and the `tab=` ids open the same content in its new tab.

## Phase 3

- **Overview:** Next show (one card per show, naming the day when it runs several), then recent results. View entry lands on that show in My Shows.
- **New dog:** the welcome list appears only after a verified read with no entry rows at all.
- **Retired and deceased:** a note or memorial, View show history in place of Enter a show, Last results. Entries still on the books stay listed.
- **Secretary:** read-only vaccinations, newest shot of each vaccine, state in words. The old vaccinations-only mode of the health records is removed.

## Facts checked, 2026-12-22 (read only)

- Live `sport_titles`: AKC Scent Work 49, UKC Nosework 45, ASCA Scent Detection 40. Nothing for Agility or Rally.
- Live rows: `achievements` 0, `manual_results` 2, `vaccinations` 0, dogs 66, with a photo 2.
- `vaccinations_select`: platform admin, owner or co-owner, or the trial secretary of a show the dog is entered in. `people_select`: own row, or a show manager or secretary.
- UKC Nosework asks for element passes at two different trials; the title engine counts passes only (noted on MYK9-3360, not verified in the app).

## Phase 4

Gold title list: recorded achievements, with registry and date (owner, 2026-12-22). myK9's own count is labelled as its own.

Header numbers. Each shows a dash until its read has answered, never a zero:

- **Qualifying runs:** qualified results of shows run in myK9 that the secretary has posted, plus qualified results added by hand. Full history, not the recent list.
- **Titles earned:** the number of recorded achievements. Nothing the title engine computes is added.
- **Shows entered:** distinct shows with an entry that stands (not deleted, withdrawn, scratched or turned down, and not waiting for a spot), upcoming ones included. A dog pulled on show day still entered. Read only from a verified online answer.

Anyone but the primary owner reads "Counts cover only what your account can see": hand-added results are private to whoever added them, and co-owners and show staff read part of the history.

- **Header:** recorded titles as chips under the actions.
- **Overview:** rings for the three element or elite titles closest to done, from the title engine.
- **Titles:** one trail per element the dog has something recorded on, with the runs behind a chosen step; elite, level and champion titles listed under it with what is still needed. Only sports with seeded titles can appear.
- **Counting rules are the engine's** and are not changed here (MYK9-3387, MYK9-3388).

## Testing

- Component tests for the header: viewer gates (owner, secretary, no right to change the dog), no photo, status control, Enter a show keeps the dog context.
- Existing `DogDetailsMain` tests stay green.
- Real browser at 320, 375, 390, 430, 1024 and 1440 px: no horizontal overflow, text at least 14px, controls at least 44px, long registered name, landscape, portrait and square photos.
- Related tests, typecheck and lint locally; CI runs the full suite on the PR (owner, 2026-12-22).
