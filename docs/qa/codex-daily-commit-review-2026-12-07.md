# Codex daily commit review — 2026-12-07

## Window and baseline

Reviewed all 61 frozen commits. Zero remain unreviewed. The window starts at the December 6 cursor, `b3bb252e1656ada495435936d3c11dc29ad684e2` (2026-12-06 at 05:31:34 UTC, exclusive), and ends at `1d829bd78edc5b09567effb71e5238359c0e1e09` (2026-12-07 at 04:44:47 UTC, inclusive). The window is contiguous with the preceding report. Report path `docs/qa/codex-daily-commit-review-2026-12-07.md`.

## Review and verification

Across focused suites, 533 test executions passed, including the migration preview, waitlist and entry-review components, cart and checkout checks, replication, payout monitoring, and guide checks. All 410 changed TypeScript and TSX files checked at the frozen target parsed without syntax diagnostics. The frozen-window diff passed `git diff --check`. Isolated checks reproduced the waitlist confirmation, guide-evidence, and premium appendix findings below.

A broader run reported 32 failures. `pnpm qa:dist-fresh` confirmed stale local builds for core, replication, ringside, secretary, and supabase, so that run could not establish a regression verdict. This attempt did not replay browser journeys, applied SQL, physical printing, or external-service behavior.

## P1 / High

**MYK9-1952 · New · A trial name can stop AKC premium PDF generation.** Product defect. Source: codex. Detecting task `nightly-commit-review`. First and last seen December 7, 2026, one run. Confidence high. Existing owner Richard Beezley. Affects secretaries using AKC Scent Work premium preview, download and publishing on any viewport. Exhibitors depend on the resulting public PDF.

The trial editor accepts a nonempty name. In a local in-memory PDF fixture, the new appendix rendered `Lodz Trial`, but changing only the name to `Łódź Trial` threw `WinAnsi cannot encode "Ł" (0x0141)` during Helvetica width measurement. The shared premium renderer propagates the failure, so staging cannot publish a new PDF. Expected behavior is a readable, downloadable PDF for valid trial names. The historical org-forms fix remains verified in its original scope. Closure requires the official template and shared renderer to produce a valid PDF with unsupported WinAnsi characters in both the inline and continuation keys, while retaining readable trial rows, fees and first-page fillability. Repeat the acceptance print check on that build. [Width measurement](https://github.com/rbeezley/myk9-platform/blob/1d829bd78edc5b09567effb71e5238359c0e1e09/apps/myk9show/src/features/premium/akcEntryFormFill.ts#L79) · [Introducing PR](https://github.com/rbeezley/myk9-platform/pull/4976) · [Historical MYK9-846](https://linear.app/myk9-platform/issue/MYK9-846) · [MYK9-1952](https://linear.app/myk9-platform/issue/MYK9-1952#comment-9006e67b-6f12-4b20-b57d-61a5c4f8161c)

**MYK9-2846 · Unchanged · The Waitlist decision reports success without persisting.** Product defect. Source: codex. Detecting task `nightly-commit-review`. First and last seen December 7, 2026. This run independently corroborated the initial isolated walk from source, with one reproduced occurrence recorded. Confidence high. Remediation is claimed on PR #4989. Affects secretaries on the dashboard and Entry Forms at phone and laptop widths.

Both Waitlist and Pending map to `submitted`. The new dashboard card calls the same bulk status handler and decision-email step. Its browser spec asserts stored state for Accept and only toast and Undo for Waitlist. The secretary may believe the form left review and begin a decision email while no decision was persisted. Closure requires an isolated browser run proving a durable waitlist decision, removal from Review, restoration to `submitted` on Undo, and agreement between stored status and email wording. [Status mapping](https://github.com/rbeezley/myk9-platform/blob/1d829bd78edc5b09567effb71e5238359c0e1e09/apps/myk9show/src/utils/entryManagementUtils.ts#L164) · [Dashboard PR](https://github.com/rbeezley/myk9-platform/pull/4962) · [Browser spec PR](https://github.com/rbeezley/myk9-platform/pull/4982) · [MYK9-2846](https://linear.app/myk9-platform/issue/MYK9-2846#comment-cb0f780d-5c50-4d3e-a16a-9cd057e8c93a)

## P2 / Medium

**MYK9-2834 · New · Waitlist confirmation leaves Send offer enabled after connectivity drops.** Usability and recovery defect. Source: codex. Detecting task `nightly-commit-review`. First and last seen December 7, 2026, one run. Confidence high. Existing owner Richard Beezley. Affects secretaries offering a spot on Show Desk on a phone or laptop.

Open the confirmation online, then disconnect. The frozen component kept Send enabled and called the mocked offer service when clicked. The initial choice checks connection and show closure, but confirmation checks only whether a send is already in progress. No network request or email was sent in the check. The secretary can make an avoidable failed attempt at a time-sensitive action. Closure requires disabling Send with a reason and preserving Cancel after connection loss, proving zero offer calls while offline, and proving one deliberate call after reconnect. Keep the online, cancel and changed-dog controls. [Confirmation](https://github.com/rbeezley/myk9-platform/blob/1d829bd78edc5b09567effb71e5238359c0e1e09/apps/myk9show/src/features/show-map/cockpit/WaitlistSpotChoice.tsx#L116) · [Introducing PR](https://github.com/rbeezley/myk9-platform/pull/4973) · [Existing online browser proof](https://linear.app/myk9-platform/issue/MYK9-2844) · [MYK9-2834](https://linear.app/myk9-platform/issue/MYK9-2834#comment-f76952bf-3ded-4631-a087-eb433bcd8eca)

## P3 / Low

**MYK9-2415 · New · The guide checker accepts rendered evidence from the wrong role.** QA tooling defect. Source: codex. Detecting task `nightly-commit-review`. First and last seen December 7, 2026, one run. Confidence high. Existing owner Richard Beezley. Affects guide authors and exhibitors following quoted controls. Viewport independent.

The checker flattens role and screen provenance. An exhibitor guide fixture quoting **Open waitlist** counted as unwalked with no capture, then counted as confirmed with only a secretary capture, including with the committed secretary-only artifact. A separate DOM fixture showed that a missing requested dialog returns background text. Palette destination checks limit that second risk. Closure requires keeping secretary-only evidence out of the exhibitor result, confirming the quote with matching exhibitor evidence, and proving a missing dialog contributes no background labels. Recompute the affected baselines and keep the stale-record control. [Matching](https://github.com/rbeezley/myk9-platform/blob/1d829bd78edc5b09567effb71e5238359c0e1e09/scripts/qa/guide-ui-strings.ts#L234) · [Scoped capture](https://github.com/rbeezley/myk9-platform/blob/1d829bd78edc5b09567effb71e5238359c0e1e09/apps/myk9show/src/test/e2e-helpers/renderedText.ts#L38) · [Introducing PR](https://github.com/rbeezley/myk9-platform/pull/4979) · [MYK9-2415](https://linear.app/myk9-platform/issue/MYK9-2415#comment-5402d5a1-4404-4540-88ff-c9b0e5cec0cd)

**MYK9-2798 · Resolved · The migration preview finds a newer predecessor on a diverged base.** QA tooling defect. Source: codex. Detecting task `nightly-commit-review`. First seen December 6, last checked December 7, 2026, one occurrence with no recurrence. Confidence high. Existing owner Richard Beezley. Affects migration authors and reviewers. Viewport independent.

All 20 focused tests passed at the frozen target. The real-Git fixture reported the dropped line from the base-only predecessor, and the merged-base and latest-definition controls passed. This satisfies the previous report's closure proof and corroborates the existing Done verdict. [Fix PR](https://github.com/rbeezley/myk9-platform/pull/4939) · [MYK9-2798](https://linear.app/myk9-platform/issue/MYK9-2798#comment-7abe44bc-b475-4ebb-a1f6-25c51159cb1d)

## Counts and references

New 3, unchanged 1, resolved 1, duplicate 0, rejected 0, blocked 0. P0 0, P1 2, P2 1, P3 2. Evidence was posted on MYK9-1952, MYK9-2846, MYK9-2834, MYK9-2415, and MYK9-2798. No new Linear issues, application changes, or remediation PRs were needed from this review worker.

In-window follow-ups restored cold offline My Entries, fixed the migration preview's base-only lookup, and reverted the image renderer upgrade after the empty PNG regression. The renderer revert received source confirmation. The deployed image route was outside the runtime checks. [Offline My Entries](https://github.com/rbeezley/myk9-platform/pull/4977) · [Migration preview](https://github.com/rbeezley/myk9-platform/pull/4939) · [Image renderer revert](https://github.com/rbeezley/myk9-platform/pull/4975)

## Commit coverage ledger

- `cc888e7d560f60147d51536cb13bb76190d942b2` — Read the December 6 report, findings ledger and one-row cursor diff; its inclusive SHA equals the frozen December 7 exclusive boundary. Previous publication readback is recorded in memory.
- `046b089429d5d0a28ce8c67489b723dc3d3a608f` — Read both documentation hunks and checked that the lesson retains the head-pinned required Review gate and incident history.
- `48215f11143cadbbb56723dc42b3eec668b11db8` — Traced offer-only and mixed-entry grouping, settled money copy, row action exclusion and added no-card assertions. Focused Vitest batch started.
- `3690fa493ce3b84b21874db2cc691bc1acd458d3` — Verified ReplicatedEntriesTable.mapper maps run_order to runOrder and the IndexedDB reconnect check reads the mapped key. Browser replay not run.
- `27f63518fe70f86a2c9fb67261288644144f868b` — Read all nine skill/walk changes and verified both canonical source blobs exist. The later signed-out/router change is #4926.
- `b0919695b65cb434d71b720c730217f5fa9819c4` — Traced the client email payload, owner-derived recipient authorization, server show metadata, signature fallback and escaping. Focused app/edge batch passed, including template and name lookup.
- `ea7418082d67c114695966ce08e9806e1c47ef0a` — Traced finished boolean from unmasked view through replica and fallback, reset precedence and notification queue. Focused resultVisibility passed; applied SQL was not run.
- `e00ba146151a88cab86ec334819c5a5d08ade9b0` — Checked the text RPC return, existing admission and grants, deterministic ordering, and numeric-server compatibility in the client. Dog-index tests passed.
- `f555e83f340652779df81d170cae73c17c733701` — Traced placementTie from replica map through Show Desk, Results, and Ringside placement and podium rendering. Broader Vitest used stale built core and could not verify the new export.
- `e17b689aa0b1f9a9f4100078708240c9909d3a0d` — Reviewed one-class refund RPC admission, enrollment and entry locks, desk balance and class amount caps, ledger attribution and refusal copy. Compared follow-ups #4956 and #4967. Applied SQL not run.
- `3e58f694a6fcfd3d9d85dd34c1aae6496ed1e247` — Read router and anonymous policy references in the diff and verified root versus route-module discovery and signed-out check intent.
- `09ca846cc95352af23e74105e8172ae5a97de179` — Compared regenerated relationship entries for for_entry_id against the foreign key in 20261206052900 and checked the RPC type surface.
- `5dbaf17151a995aee6bd4cd2dbf191724ecaf0ad` — Read schedule card and trial group removal of the fee display and queried fee prop; checked that underlying class fee storage is untouched by the diff.
- `ed2b748d2c93cc9d53e75f7b593bb8ba127e8184` — Traced panel save/confirmation order, draft dirty tracking, sequencing for judge/scoring/status/time/stewards and failed draft retention. Focused app/edge batch passed.
- `a5cbf829931fae2af49694adab22e0ce580c92ae` — Read the initial capture helper, opt-in guide walk and CI split; traced scoped DOM reads and the committed evidence artifact to subsequent guide-check commits.
- `a256da62c0d802df16db082e7910bbecab54f6ee` — Read same-path precedence and base-only predecessor lookup. All 20 dropped-lines tests passed, including the diverged, merged-base and latest-definition controls for MYK9-2798.
- `9c674f2a01a5a7774268fba2d15669ce8ccd0e8b` — Traced canonical audience tabs, legacy link routing, warm/cold RBAC handling and signed-out public results. Compared consolidation in #4945 and #4961.
- `7a46c18a8e3dae3e66c22809ed22b68d6351934c` — Checked override and lockfile changes and tracked @vercel/og incompatibility through #4952, #4958 and #4975.
- `d5d43bd7555bbc9a5019d29fa331dff272df5813` — Traced Withdrawn accounting from shared predicates through My Shows, SQL triggers, stale-class completion and pre-mask view. Reviewed SQL controls; applied SQL was not run.
- `7a627016882ec4a659ff5636e48916c4c6c07da3` — Compared the close chip and action card readiness inputs, closed-state handling and updated tests. Focused showCloseoutStatus tests passed.
- `58a9ea1487651923c2f1ea45380c2f4417ecde39` — Traced eligible/locked class rows, existing desk mutation path, locally stored Undo check, partial returns, class scope and offline feedback; compared the later browser spec.
- `4324e8aad3a77e6cff9b8e069f430100710250e1` — Read the two-trial walk evidence, including isolated fixture, SQL setup substitutions, five findings and unexercised money and history paths; the chip fix is #4942.
- `921ec3e541a29d03b617b3062b5c23cf015fe944` — Compared pnpm override and lock resolution for fflate 0.7.5 and tracked the renderer's later pin.
- `b7e03c338f1e1f006d3f9eaa380240acf3fbaa2d` — Traced Details composition, preserved legacy hashes, trial rows, simplified tab IDs and own-entry surface. Cold offline regression addressed later in #4977.
- `6417d86b5c80dd51a53291e7281e658bf31b4464` — Read pulled/withdrawn exclusion guard and verified its controls keep ordinary nonqualifying labels.
- `36a949235a350f85aeeb6f68ec30fcb894245f91` — Traced indentation-based bullet splitting, preservation of numbered procedures and added matching cases.
- `9600a5b6ec73cd8e46b3113188e862850a7d6e74` — Checked class assignments supply registry-specific qualification hints and preserve the other reasons a judge may still be invalid.
- `d9096c0eda905da8ee33653dd50aa74b6d92615d` — Verified revert restores 0.11.1 across manifest/lock while retaining other overrides; compared later upgrade attempt and final revert.
- `eda0e942fd63d5d88d6b681192d0fc08e0d98459` — Traced numeric trial number from wizard save and add-trial allocation to edit field, cockpit order and report day numbering, including old names.
- `45e195de49e67ac1506c57a94231c8a5d23e1b02` — Traced normalized stored date-only prefixes and inclusive show-local comparison with first/last-day and adjacent-day controls.
- `96c11d8d15e93df1704e8a1d5d074a957a53e924` — Traced ledger entry IDs into live-refunded class labels in the entry form and Financial Report, including multi-trial display and ledger read failure handling.
- `fcc957e3105c2a2ccc97196afbcc2e4d356d458b` — Reviewed isolated-target fence, disposable cases/cleanup, online and offline Waiting assertions, and re-entry control. Browser replay not run.
- `1e71e14a51b99323dc80b9fb345f25ba9386af15` — Read the server-first design and rollout compatibility, reviewed its test phase and followed the DB, checkout and app commits at #4963/#4969/#4972.
- `dec25e6b4990437e695df45f18e89b7711e1287a` — Compared exhibitor/staff header slot wiring and preserved entry CTAs, closure message, dates and host link. Checked wrap and 44px intent in source.
- `690096c243d4afd7b1d659bcddcd8612b44c6c8e` — Read the Edge package patch and lock changes, then confirmed #4975 removed the 1.0.3 attempt after the empty-PNG regression.
- `1e8bf3642188d87f5625b8c5965b66cd797f88e4` — Compared video ID and duration in the guide and embed guard; generated AskQ asset refreshed in the same commit.
- `70039ca572726185a132940b3c12282e8425c0eb` — Read the revised two-trial walk: auto-completion, per-class posting, Finish return and clearing scores before deleting the disposable show.
- `81ae73ec9d673fb11ece9554409bcd71413fc283` — Reviewed trigger transition rows, cart lock and fresh subtotal snapshot, role-based total protection, backfill and registered concurrent insert proof. Applied SQL not run.
- `8fb377b9f25e263d673f7803afd65df8b274d921` — Traced dashboard pinning, form choice/payment gating, status and email reuse, and refresh on unmount. Waitlist persistence fails at the frozen target and is tracked in MYK9-2846.
- `763a81ab7a0c186846eef9596099d59eb1934cbe` — Traced moved-up row as withdrawal clock anchor, payment root as refund target, bounded ancestry checks and lookup failure handling.
- `89b1db113a3be2daa9d9742c6780b168aa8a7465` — Checked legacy optional checkout ID snapshot validation, set equality against priced rows and refusal before Stripe session creation.
- `3e59017bb7ce76dd5dd844c4719fe8de789726f5` — Traced token-checked atomic row/queue conflict choice, upload snapshot transaction and stale prompt refresh; reviewed rollback and ownership cases.
- `66602aaf1867aa434e604f332f71fd17f3702c1a` — Traced per-cart in-flight counts and stale-read revision guard, server-owned totals, wizard handoff and the item snapshot sent by cart checkout.
- `9ca844c23fe3d9e43149699dbb93fac7666ef1a0` — Reviewed same-show policy predicates, parent-move constraints and behavioral fixtures for role and reparent controls. Applied SQL not run.
- `4e6c055fb4d5db2be8ac6799ab7ce23c01be1c18` — Compared folded exhibitor tabs, unavailable-entry panel and narrowed manager outlet props across callers. Traced offline fix in #4977.
- `b0ea9d7180692aa3e1fa2e65ffe69b6b39d4209d` — Traced spot eligibility, confirmation binding to the waiting entry, shared promotion and notification path, and invalidation. After confirmation opens, Send offer checks busy only; see MYK9-2834 reconciliation.
- `f84e3555803b05daef4fc84264957de416bfb8f0` — Traced duplicate detection, original invoice association, no-charge handling, idempotent refund request RPC and operator-only approval workflow. Stripe and applied SQL not run.
- `6eff09b5a085b978465befb0cb2c297d3850958b` — Verified package and lock revert, patch removal and restored 0.11.1. Did not invoke the deployed image route.
- `795f9c18a8f5417e9d25b10e04ead00a9b7d56d9` — Traced AKC trial chunking, fee and event field rendering, overflow continuation, publish preview path and Headline judge layout; reviewed PDF test assertions.
- `a1ca0ef4848558f2f6c589bfddc950e85cbf61ca` — Traced offline paired person ID through own-replica selection and submitted-entry projection, with cold-load regression tests.
- `508114bb1523929c307bf4c912744f791ef57af6` — Reviewed online-only refused-score reporter, session-owned dead-letter selection, role-gated RPCs and Show Desk presentation/resolution. Applied SQL not run.
- `d1823fe29614e6715c08960ea2a55069717973ee` — Traced three publish/setup destinations, tab and focus query parsing, scoped control IDs and bounded scroll retry.
- `39e9eb2ee8116157211c613031752a0683303c45` — Traced per-chunk readonly reads and dirty-row refresh; verified the existing upload/version protection re-reads each row inside batchSet before writing.
- `3cadef4fc9496d4848aa0bfe575e56484f21cd8c` — Read hybrid guide matching and both ratchets. Executed source-only control and confirmed secretary-only records satisfy an exhibitor quote; tracked in MYK9-2415.
- `13e518c0255c03cdd9f012561e26c8f2c19f3b1d` — Read isolated fixture guard, show-local clock, exact picker and Undo assertions plus server count checks at laptop and phone widths. Browser not replayed.
- `2d9082899ce590bdd6539e9e4a9ff5643723e785` — Read isolated setup and restore, Not now, Cancel, offer persistence and deadline assertions. Existing MYK9-2844 reports passing native browser proof; offline-after-confirmation gap reconciled under MYK9-2834.
- `e5d0df2bc792238be2125abd289e21cf25188f2f` — Traced authenticated schedule marker, seeded singleton, stale finish guard, health pairing and dispatch grace. Focused payout and record tests passed; applied SQL and cron were not run.
- `8fdf46f945c2917125138020d19339cd001bbf7b` — Traced urgent alert routing, dedupe, one reconciliation page per new difference batch, dispute context lookup and payout uncertainty classification. Focused tests passed; no push or money movement executed.
- `c83cb20fcfdf7017320c4fb57fbddeff0271949f` — Reviewed palette open/settle/task capture, fail-before-write check, evidence record and cap changes. The scoped collector falls back to background on missing root, reproduced with a DOM fixture and captured in MYK9-2415.
- `57e33ff3b96d67efae206384c943a8bae02bc39e` — Verified isolated target fence, fixture restoration and paid/unpaid/offline plus Accept DB and Undo assertions. Waitlist toast-only proof explicitly defers stored status to MYK9-2846.
- `1d829bd78edc5b09567effb71e5238359c0e1e09` — Reviewed four directly visited route captures, destination-exclusive palette assertions and final evidence/ratchet changes. Guide tests passed; the secretary-only artifact lowered exhibitor counts, reconciled in MYK9-2415. Whole-window checks: 533 focused passing test executions, 410 TS/TSX files parsed, and git diff --check passed. Broader run had 32 failures and qa:dist-fresh confirmed five stale local builds; browser, applied SQL and external-services execution were not run. Premium appendix normal-input encoding failure was reproduced separately and filed to MYK9-1952.
