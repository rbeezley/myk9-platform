# Codex daily commit review — 2026-12-06

## Window and baseline

Reviewed all 99 frozen commits. Zero remain unreviewed. The window runs from the December 4 cursor, `d54fb85381ab423cd665377c0328e706df9d0e0e` (2026-12-04 at 04:30:48 UTC, exclusive), through `b3bb252e1656ada495435936d3c11dc29ad684e2` (December 6 at 05:31:34 UTC, inclusive). The window is contiguous with the preceding report. Report path `docs/qa/codex-daily-commit-review-2026-12-06.md`.

## Review and verification

249 focused tests passed across 16 files on the local checkout, which differed from the frozen target by the final test-only commit. The focused checks covered results release and printing, the launcher, operator alerts, financial reporting, club account boundaries, offline authentication, Undo, run order, favorites, and edge helpers. The PR watcher self-test passed. The TypeScript parser found zero syntax diagnostics in 605 changed files present at the frozen target. The audit also ran the isolated Git fixture and GFM rendering checks described below. Browser journeys, applied SQL, load behavior, and external-service behavior received source review only. The final reconnect browser spec was reviewed from its frozen Git blob.

## P3 / Low

**MYK9-2798 · New finding on the existing issue · The dropped-function-lines preview misses a newer definition on the target branch.** QA tooling defect. Source: codex. Detecting task `nightly-commit-review`. First and last observed December 6, 2026, one run. Confidence high. Existing owner Richard Beezley. Affects migration authors and reviewers running the standalone preview or `pnpm qa:review-tier --base origin/main` from a diverged feature branch. Viewport does not apply.

In an isolated Git fixture, the common ancestor defined a function with `SELECT 1;`, the target branch redefined it with `SELECT 2;`, and the feature branch added a later migration copied from the common ancestor. The preview compared against `001_original.sql` and printed no dropped lines. After merging the target branch into the fixture feature branch, the same preview reported the missing `SELECT 2;`. The collector gets added paths from `base...HEAD` and reads predecessor definitions only from `HEAD`. A reviewer can therefore miss a reverted function change. No database or deployed product defect was observed. Closure requires a diverged-branch fixture that reports the dropped line before the target branch is merged, plus passing controls for a merged base and for a recreation from the latest definition. Review-tier behavior stays informational. [Collector at the frozen target](https://github.com/rbeezley/myk9-platform/blob/b3bb252e1656ada495435936d3c11dc29ad684e2/scripts/qa/function-dropped-lines.ts#L279) · [Introducing PR](https://github.com/rbeezley/myk9-platform/pull/4909) · [MYK9-2798](https://linear.app/myk9-platform/issue/MYK9-2798#comment-caf8eb58-68e5-438e-9e81-9c9c4ba76165)

**NCR-2026-12-04-01 / MYK9-2787 · Resolved · The plan index renders as a table again.** Documentation defect. Source: codex. Detecting task `nightly-commit-review`. First observed December 5, last checked December 6, 2026. One occurrence, with no recurrence in this run. Confidence high. Affects contributors using the documentation index at any viewport.

The GFM-to-HTML check reproduced the misplaced List Toolkit row on the prior boundary and verified that it and subsequent rows render inside the plan table at the frozen target. The stray branch text and nested quotations are gone. The prior headings and intervening link additions are present. The only pre-regression destination removed was the Results Tab Redesign plan, now in the archive. PR #4906 supplied the fix, and the rendering and link comparison supplied closure proof for this review. The Linear status was left for the owner to disposition. [Index at the frozen target](https://github.com/rbeezley/myk9-platform/blob/b3bb252e1656ada495435936d3c11dc29ad684e2/docs/README.md#L115) · [Restoration PR](https://github.com/rbeezley/myk9-platform/pull/4906) · [MYK9-2787](https://linear.app/myk9-platform/issue/MYK9-2787#comment-656e7eb0-a4c4-42f3-ba87-aee99d100c41)

## Counts and references

New 1, unchanged 0, resolved 1, duplicate 0, rejected 0, blocked 0. Both findings were P3. No new Linear issues were required. Evidence was added to MYK9-2798 and MYK9-2787. The worker made no application changes or remediation PRs.

In-window follow-ups included moving the handler-clash checkout test to a class clear of load fixtures, stubbing the print frame at the app's point of access, stopping Undo clocks after tests, keeping pending dogs out of run-order edits, and distinguishing unknown posting state from known unposted classes. The ledger identifies the related commits and the verification performed. [Checkout fixture](https://github.com/rbeezley/myk9-platform/pull/4844) · [Print stub](https://github.com/rbeezley/myk9-platform/pull/4845) · [Undo clocks](https://github.com/rbeezley/myk9-platform/pull/4885) · [Pending dogs](https://github.com/rbeezley/myk9-platform/pull/4912) · [Unknown posting](https://github.com/rbeezley/myk9-platform/pull/4913)

## Commit coverage ledger

- `2f080b31a9beb2d8c21bb8e379648c77361a02fb` — Read pull and packet copy diffs and updated scored-entry assertion; both direct staff to Show Desk.
- `ec50583902defe1eee6bd6c0f4cc66133305b301` — Read implementer and orchestrator scope; both set two Vitest workers for Mac runs.
- `45cffea3735c899ad4c141fbe379fbba823a3505` — Read guide removal and compared generated Secretary Guide opening; user-facing orientation remains.
- `93542b776cd00e47e6dbdce5e4b18648a2e6d0c9` — Checked DOMPurify manifest and lock importer, transitive jsPDF resolution and Vitest peer churn; installed-runtime verification pending.
- `cc4b5e7c579f67c1ddb6baeeecfe2774711d02a3` — Checked coordinated dependency updates and native Supabase destroy flag selection against both captured help versions and scoped stack ID handling.
- `9b1f4715fdc6ef515e588e5efb9f534cac9cdbcb` — Traced static pricing and FAQ copy, fee-link destination, removed dynamic fee read, and owner-approved copy assertions.
- `05a971487e9cb7398e3c8fe7fafdbc3397d22483` — Traced visibility and per-mutation stuck timing, short replica incident dedupe, RPC authorization and per-local-day insertion; reviewed behavioral test cases without applying SQL.
- `e87978d5084dafb6f7565b8c84c695e243a77384` — Checked nullable database result mapping and its Past Results, posted-only stats/title consumers and e2e case.
- `1a80429a1dd5142a35c6eb2d182f37839d1bc642` — Checked only the named throwaway-club exception was added to the approvals list.
- `7e1d774382f408be825b7a9a42d8fe630734d60d` — Checked unified trigger, keyboard and responsive presentation, action ranking bands and Help/theme paths against associated assertions.
- `26461ef3a098e712383886069efc1067ac0b9af6` — Checked stale fixture keep/delete branches and draft transition, readiness exclusion, and service-role contract.
- `dbc88794bdf69bda997aebbfa47a9ab50faed2ca` — Traced lease retry spacing, cap, result persistence, board reading the authoritative claim total, and cron acceptance accounting. Checked existing SQL and board verification on MYK9-2603.
- `8cd4ccff55b2a0e955a8ed986311a3f8d1c82b3c` — Checked the shared finality rule drives class checklist, print title and report fingerprint, with different handling for labels.
- `21ee5b829416ee650233497dbc6d1c8da3e188a9` — Checked S-23 is a replaced, valid PNG and only screenshot changed.
- `52efe09b753d25cc3337b8d470f1c48e5b558819` — Checked Actions and Help rename updates across role guides, shot list, source map and AskQ expectations.
- `cc8b2d261e2e0bb5aed97311bd04c41addbd063e` — Traced disposable A/B fixture, owner context and visible moved-from assertion; isolated CI proof in MYK9-2762 covers all three cases.
- `85c5073acd9131b1eea7e6f00e99309bba18f496` — Compared two generated alert row fields to migration nullability and defaults.
- `e38c89dfe07574e79f8fa6027590e02ed86ce06a` — Cross-checked paper-score return link, show club gate, trial date mapping and public/judge fallback.
- `f1bd595120b4515f1d2fa7ccb7a91d9ce6aa0a24` — Traced preview query key, sent-status polling age, deadline render and shared suppression text.
- `227633f3d6dcdaeef3c6af4eb7daf5fd869159d5` — Traced authored handler across clash prompt, test-mode checkout and persisted-entry assertion; followed fixture adjustment in #4844.
- `3709fadb67e40568511509f28b9c451a31057f1a` — Checked health query mirrors public listing status and demo-club join filter.
- `bcb5d23e214b35560e2f92fec98ab7fb5eccfc66` — Checked changed-field projection, explicit equal-value writes, class RPC narrowing and rebase preservation for older queued writes.
- `d68f2e6ffccf763c61b83af88a02e5483f2c9d08` — Checked all 16 changed guide assets are PNGs and no executable paths changed.
- `7e2b7ba1552a18c651a6972f56116ffc8eb6ace0` — Traced memo dependencies for score projection and relinking of print returnTo without recomputing paperwork.
- `26cf6c843b38971dc03d7ced7551be64c3d55c56` — Checked live-club query excludes soft deletion and approval fixture expectations reflect the active list.
- `897f7a0b4f2d1fee4b0af59fb239870c599c668f` — Traced print step selector, print-close stub and persisted done-step assertions; the stub is superseded by #4845.
- `86699981d645d1088c02e84a7a51a95774d0cca2` — Checked all 13 replaced guide assets are PNGs and matched the screenshot rollout's paths.
- `f3cf25d8b78b0035e552379b9e4fd4a1a8bf8b3e` — Traced isolated Stripe fixture switch, full-class precondition, capacity snapshot restoration and serialized CI configuration.
- `afd687b885c516ee199850e00750dfdc404afd44` — Reviewed shared pure show facts normalization, legacy venue fallback and migrations of landing, premium, calendar and exhibitor email consumers.
- `3d99e2b09b1b4a046b6b82363512370f52b5103e` — Compared E-12 and E-16 guide text and caption changes to released result reveal behavior and generated guide references.
- `7947ba4e7cbd1039998d3218168706fc4e2414bf` — Traced iframe contentWindow patch and verified simulated afterprint occurs only on the app's print call.
- `1db5254972aa2aeb853895b8d1dd0bf060c9d318` — Traced per-dog class ownership used by result card and check-in, and seed armband consistency assertion.
- `e1fbe27af795a7cc0ae89eb3cf65495d686bbf1e` — Traced per-registry initials wording, judge-day grouping and first-step nesting; packet callbacks preserve registry and class IDs.
- `ade6d5077da6d1b783243c53a7c47bbdfaeb3ddb` — Checked owner-picker semantics, launcher transition waits and details opening in the finished-class nightly spec.
- `47cdae718d958e7d773be4d93d963276cd8c1622` — Traced date-based readiness collapse, offline state, and top-versus-bottom rendering and test coverage.
- `baebcb9202c1009752f7721ba06edf6c68f38509` — Compared updated narrated-tour ID across landing source, guide and contract test; trailer URL remains separate.
- `a846eec3822f7adf70d6198ae6fa131fd741d4b7` — Traced replica subscription, per-entry status and held precedence, deleted-row cache invalidation and fallback behavior.
- `50849398b8847faee8306da4e7b2c2ea0d2c85df` — Traced Try again cancellation through auth, database open and IndexedDB requeue transaction and concurrent Discard classification.
- `4c7bb0c464fb275fd93335148ebdc47990bcfa86` — Checked guide wording and allowlist update for lost internet, preserving watch-before-show and saved-on-device instructions.
- `7036414aa1cb2ce5c22f5402744e79402e866ea5` — Checked client formatter and server send target map match; did not send registry results.
- `4c7a02d6febe79ef4272ba3f59d1ba4d1a06d4f5` — Traced manual and quiet reads, latest-load sequence, bounded backoff, online wakeup and retained error card.
- `b759e2e8941bff78b0b3df47042c3590fdaf884a` — Matched prior report's 251-commit endpoint to this frozen window's exclusive boundary; checked prior Linear finding and published fields.
- `f69b7d951e7694c06a320611124f586414cc6334` — Traced form linkage, money cents, desk and Stripe source distinctions and decoder contract; SQL application is unverified locally.
- `908121e7d6e10c063449b39fe42eeef01d64e4da` — Traced hover, focus, background and page-change handling of Undo and its stood callback; noted test-clock cleanup in #4885.
- `5c701731f223183a2a29480ab9940d79abc81681` — Checked staff permission scope and current assignment logic, registration callers and removal of legacy score components.
- `a001a14c269cb83ad90b5d272f01deea7dc5f0c0` — Checked launcher and Finish guide corrections and revised source-map destinations.
- `a4e2daf6ebd0758d12fc5aff5ba37cd4cd954ef9` — Traced caller-token client into shared database show rule and checked refusal versus lookup failure handling across four send functions.
- `627762f8a8b3e7a86a8153f49fe4499eb05f8e31` — Traced one-call committee save through lock, retained-ID and copy validation, write branches and transaction tests.
- `3a206c790a50081583ef16ca0a4c2c311a32477e` — Checked Connect and subscription current-state reads, mode separation, failed read/write retry semantics and no-subscription path.
- `85cd514f26689e12ba9ab2df2a6f31dcbcab4804` — Traced armband labels into stable keyset pagination, query errors and unchanged replica eligibility.
- `1e92b137c6a7ac604af562d3c668df99d75b26e5` — Checked tracked plan and acceptance coverage for desk class decisions, ledger integrity, concurrency and online controls.
- `addc4378f25cfee2a14a3fd651c5aef6f9cfd979` — Traced signed-in class replica time card, per-area limits, current-rule check and guest rulebook fallback.
- `05d16b9f37c47eb2f5ae53ca5609ba26a1d61766` — Traced email claim, retry waiting versus leased state, replay-safe release and producer partial-index predicates.
- `9043a0d36af2f367e1fe1e033a1771207fbae37c` — Compared server operator and manager predicates with the client money gate and reading policy; reviewed migration compatibility and SQL cases.
- `583a587a274059db874898914406f2ad7d169cc0` — Traced removal of late-entry payment card against retained payment choices and exhibitor snapshot.
- `55bb7272c318499c323fa13fc487cf7a190f666d` — Checked check-first lesson policy, explicit human-only rationale and guard references.
- `7375f3bf0814f9d90e190d12463278c41fd0c8db` — Checked declared CASCADE child inventory, scoped seed cleanup for both missing relations, and behavioral runner registration.
- `4fd07b39065227ffc426597fc317251b6eeb3f6f` — Traced account-owned replica rows and watermarks, session check before sync, store account epochs and explicit viewer selection. Read account-boundary assertions.
- `1544cd475ec713c696ba94781ba51c8a4ad7ae78` — Traced per-form RPC data through payer sections, footers and summary, including unmatched refunds, formless and unread money states.
- `46a44baf42d48c5faa875fa0192a61e5876f17c0` — Traced isolated runtime endpoint injection into both shared Resend helpers and checked default production endpoint behavior.
- `030ae3474a45515e3534c5a1ce7c350c320d02ec` — Checked trial report keeps entry and fee counts and sends collection and refund questions to the per-form Financial Report.
- `c21f0cf75a90708366ef68cd784a075e964883fe` — Traced offline score queue, isolated write refusal, route navigation and one-notice Discard assertions.
- `a2830cef02886ad4ba0f4591ad2df9b47ae397a2` — Checked separate browser roles, disposable setup/teardown, same-class return and open-exhibitor polling; checked proof suite routing.
- `1bf5e9323f11f9460122cf5c074ff9f758f6a4c5` — Traced canonical run-order comparator and waiting/not-running classification across ringside, show desk, print and exhibitor adapters; reviewed related #4872 and #4912 fixes.
- `4129c4fa6e7da77651a1d259acc05a2e61004da3` — Checked held verdict survives normalization, cleared flags replace cached state, and held rows leave notification computations.
- `440d5701ae9bf199b87f13ee5d1b3cbbf6651b03` — Compared narrowed no-refund implementation with plan, matched desk versus card status checks, reason capture and notification path. No payment was executed.
- `0b98d1ff777c3feb27984a7759f77ea7f73343da` — Checked test cleanup drains all registered Undo clock intervals and stopping one removes it from the registry.
- `b2958c6a89b89fb59d1c6afd8323e93e14b6671c` — Checked migration body provenance across stacked branch ancestry, header-only edits and failure-closed ancestry checks.
- `112c8b669d5bb57b6447e562eeeb46898df962a2` — Checked AppToaster assertions now observe notice visibility across scope change instead of counting internal dismiss calls.
- `4f5fcd9810a7ee9d1f992479e1a2a6c64a430aa7` — Traced SQL run-order status, armband sort, filtered visibility and same-transaction absent ordering; compared follow-up lookup optimization.
- `7699ba7b99896b7efd68d2e7fd1500ee016ef6bc` — Checked owner decisions for Details and public results routes, phase split and branch-specific migration and verification scope.
- `086295a9fc1e349dde75a7915f55518a0176d224` — Traced Finish data into closeout warnings and persisted open-line counts; checked separate unread state and later unknown-posting correction.
- `bfdd7ceaf831501734f3f0082a21128cb31d3a9b` — Checked the mock-show sheet and page use the same video target and link attributes.
- `43ae0647287527f8ad3cb66c0feebcbc489ec4f2` — Checked issued display labels remain text through combined run-order edits, score completion and reset presentation; favorite handling follows in #4915.
- `bb2daf5ad8b42e6ee54aa8716223b12f66d18755` — Checked removal of unsaved fields across editor, mapping, directory and CSV, with retained supported club fields covered by save round trip.
- `d206f2191b78b721317c4435dadb2869d64fc2ca` — Checked live-person gate and show-local/class role routing against added SQL tests for deleted judges and scoped stale-class completion.
- `2cf49755978458da3943995093084eb722af0844` — Traced stored identity before refresh and offline RBAC cached fallback and online revalidation.
- `eebc801aea2643ef9675b208ae5bc079ed5bd07b` — Checked Nationals field presentation uses the show stamp, and missing/local lookup fallback avoids club-trial noise.
- `1213bfa5c1e6dbae632925a612c4d8aedeaaab25` — Traced offer-only grouping and suppression when a matching waitlist card exists; retained visibility where the offer read cannot confirm a card.
- `89eeac4128843749aba689b24dd6e14c6615a4f9` — Checked completed-class browser assertions allow the waiting message while still requiring masked score and time.
- `427005784f1ba01dbb231fd8d59ee09e6318d25c` — Checked waived status guard against earlier payment rules and new SQL direct-plus-RPC tests.
- `682b9d468be1224664a13377641ebf82ff62f6ae` — Checked held-registration lookup runs only after queue eligibility and status predicates, with role parity and SQL call-count proof present.
- `177519bd7352599049fd6244091da5fdbf0e412a` — Checked guide and generated support wording match the Show Desk Actions destination.
- `322edf23648611f3fff189f26f66ef42aecc4b86` — Traced awaitingApproval into both placement paths and preservation of existing numbers without renumbering Pending dogs.
- `d60a125a18e9cfbc98ac1a6c56ae123fe1073d52` — Resolved NCR-2026-12-04-01: GFM-to-HTML rendering and link/headings comparison passed on frozen target; reconciled MYK9-2787. Archived Results tab plan is the only pre-regression destination removed.
- `3909bbdd2cba7483e6951403005dde4f7b549e54` — Checked DO block delimiter scope, concatenated literals, filename evidence, and tests for standalone revokes that should remain allowed.
- `7128799f617a5c1800c2500f3794350e96d16f46` — Compared switch-off versus entirely unloaded Actions groups in guide, outline and AskQ asset.
- `89fb321c7896f9aace0e24969c96302f2c478918` — Checked the change adds one owner-confirmed test-club entry; live-club tripwire behavior remains scoped.
- `da9eb49fd5aa1aa6d6445e425a82283d5f4c4e32` — Traced unknown posting distinct from known unposted, retaining known counts and cancellation exclusion without claiming all classes posted.
- `63252e692e154c6010e16a7245000133570840f6` — Checked REST timestamp fields feed optional workflow/job timeout diagnosis and existing watcher exit verdict paths.
- `649b7985aa8d0f21f12f47c8ea876d52a08989f4` — Traced before-insert offline desk money refusal, exemptions, trigger order and client error copy; SQL execution remains outside this worker.
- `b6b0cb53b0ab2a55108b62dddcb89aadfabb7efb` — Confirmed MYK9-2798: in an isolated diverged Git fixture the preview missed a newer base-only function definition; after merging base the control reported the dropped line. Reconciled on canonical Linear issue.
- `2c801306f9c5feb1a5425d81bc7d0747ac00e724` — Traced show-club payment right through entry-form affordances, read-only badges, checklist copy, and enrollment control callers.
- `06c2a2b8a87a1b61a61ac17b4b6595a4d0275943` — Traced server-only reply-to source, explicit column precedence, eligible secretary fallback and scoped send functions in both deployment trees; no delivery executed.
- `d1be7ea6ebe67d0bfd70908eaf9ad9543363ff1d` — Traced issued-label favorites through legacy number normalization, storage and signed-in reconciliation, database migration and notification matching.
- `0c49ef3c7fc8ce9b36f3c1423248227b49cf010d` — Checked optional prefetch-cache absence still opens the queue and truly damaged store detection avoids the transient failure breaker while preserving data.
- `c6df9f138ae16c5f5586dc3e3f2eab36d685663d` — Checked one-time migration listing preflight, staged and untracked file treatment, and absent-git fallback.
- `999c6d5d37e4c71239492f46ca9002b9e17064ba` — Checked shared origins and strict payment-return origin membership, JSON 400 paths, cron secret comparison and parity in the two function trees.
- `b3bb252e1656ada495435936d3c11dc29ad684e2` — Checked isolated show-day registration and test setup, the offline empty-queue precondition, newer raw IndexedDB version and run_order on reconnect, no dispatched wakeups and passive conflict convergence wait. Browser replay not run. Across this worker, 249 focused tests passed on the local tree (only this final test-only commit differs), watcher self-test passed, and 605 changed TypeScript files at target parsed with zero syntax diagnostics. Applied SQL and external services were source-reviewed only.
