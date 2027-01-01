import { defineConfig, devices } from '@playwright/test';
import { config as loadEnv } from 'dotenv';
import {
  assertPlaywrightRunAllowed,
  signsInFixtureAccounts,
} from './src/test/productionFixtureGuard';

// Load .env.local first (gitignored), then .env — so E2E_* test creds reach the
// test process under this config too (the authed specs read them).
// MYK9-1454: the shell's own environment, before .env files; the production opt-in is read from it.
const shellEnv = { ...process.env };
loadEnv({ path: '.env.local', override: false });
loadEnv({ path: '.env', override: false });
// MYK9-1454: refuse to sign fixture accounts into production unless the run opts in.
// 'own' preview: a run that signs fixture accounts in never reuses a running server (see
// webServer), and the preview's dist/ is scanned for the production ref.
assertPlaywrightRunAllowed('playwright.ci.config.ts', shellEnv, {
  kind: 'own',
  mode: 'preview',
  browserUrl: 'http://localhost:4173',
  serverPort: 4173,
});

// MYK9-2181, MYK9-2296: the Landing capture workflow's specs. They are in no other mode's list here,
// every other config skips it, and it refuses to start outside that workflow's conditions
// (captureStartProblem in src/test/e2e/helpers/landingCapture.ts).
const isLandingCapture = process.env.PLAYWRIGHT_LANDING_CAPTURE === 'true';
// The ring capture runs first (the names sort so): it scores a dog in the same database, and
// the Entries open capture enters in a class it does not read. The Results capture starts the show
// over, whatever the two before it left; the stills capture runs after all three and starts it over
// again, for what its four pictures show (MYK9-2309).
const LANDING_CAPTURE_SPECS = [
  '**/capture/landingRingCapture.spec.ts',
  '**/capture/landingSceneEntriesCapture.spec.ts',
  '**/capture/landingSceneResultsCapture.spec.ts',
  '**/capture/landingStillsCapture.spec.ts',
];
const isA11ySmoke = process.env.PLAYWRIGHT_A11Y === 'true';
const isRegression =
  process.env.PLAYWRIGHT_REGRESSION === 'true' || process.env.PLAYWRIGHT_NIGHTLY === 'true';

// Regression: curated journey suite, run separately from the read-only health gate.
const REGRESSION_SPECS = [
  '**/uat/secretary/critical-path.spec.ts',
  '**/uat/secretary/disposable-entry.spec.ts',
  '**/uat/secretary/evidence.spec.ts',
  '**/uat/secretary/qa-regression-proof.spec.ts',
  // The payment/* specs were aspirational mock-based suites asserting features
  // that don't exist (PayPal, chargebacks, payment plans); MYK9-617 deleted
  // them. Real payment journeys are tracked in MYK9-42.
  '**/show/atShowJudgeScoring.spec.ts',
  // MYK9-1656: the scoresheet under every registry; hermetic reads, no writes.
  '**/show/atShowScoresheetRegistries.spec.ts',
  // MYK9-3613: Tab and Shift+Tab stay inside Score Confirmation; never submits.
  '**/show/atShowScoreConfirmationFocus.spec.ts',
  '**/show/atShowOfflineScoring.spec.ts',
  // MYK9-1487: two-device offline OCC conflict on a disposable entry; skips unless isolated.
  '**/show/atShowMultiDeviceOfflineSync.spec.ts',
  // MYK9-2494: combined A & B Ringside list after a section move, and after a move undone and made
  // again; disposable dog and Section B class, skips unless isolated.
  '**/show/atShowCombinedSectionMove.spec.ts',
  // MYK9-2832: the exhibitor's Waiting queue on At Show drops a dog recorded absent, excused or
  // disqualified while its result is withheld, online and offline, and a score reset offline puts
  // it back. Disposable dogs in today's show-day class; skips unless isolated.
  '**/isolated/exhibitorWaitingQueueFinished.spec.ts',
  // MYK9-2892: "Volunteer at this show" walk: signed-out sign-in redirect, offer and take-back with the
  // secretary's (offered) list, and the button hidden on a show that ended yesterday at phone and
  // desktop widths. Disposable ended show; skips unless isolated.
  '**/isolated/volunteerAtThisShow.spec.ts',
  // MYK9-3228: API requests per workflow (cold, returning, idle) against written budgets; read-only.
  '**/isolated/requestBudgets.spec.ts',
  // MYK9-3237: two browsers on /messages/:showId: first message, live reply (real message_change frame),
  // offline-then-online catch-up, sender names. Writes and removes its own thread; skips unless isolated.
  '**/isolated/messagesLiveReply.spec.ts',
  // MYK9-3064: club waivers: secretary adds and requires one, exhibitor must type her name at
  // Payment (stops before Stripe), a paper acceptance shows on the entry form. Skips unless isolated.
  '**/isolated/clubWaiversJourney.spec.ts',
  // MYK9-3218: /clubs cards at 375px, View Club overlaps nothing and names are not cut short.
  '**/clubs-cards-phone-layout.spec.ts',
  // MYK9-3039: club-admin Members roster contained at 375, 390, 768, 820 and 1440px (Actions never
  // scrolls out of view). Signs in as the club-admin account; the workflow mints a throwaway
  // password every run, so it never skips here.
  '**/club-admin/clubAdminResponsiveMembers.spec.ts',
  // MYK9-1498: walks promoted from the 2026-10-29 evidence sweep. Each writes real
  // rows (disposable entries, a disposable steward, planted cart lines) and skips
  // unless the target is the isolated stack. The channel flap runs ~6 minutes.
  '**/show/uplinkOutageQueue.spec.ts',
  // MYK9-2747: a failed-write notice survives in-app page changes until Discard, and Discard removes
  // only its own write. The spec's route refuses every ringside_update_entry call, so no entry write
  // reaches a database; skips unless isolated.
  '**/show/failedWriteNoticePageChange.spec.ts',
  '**/show/stewardOfficeWrites.spec.ts',
  // MYK9-2415: walks the secretary screens and records the text they render; read-only, skips unless isolated.
  '**/guides/renderedTextWalk.spec.ts',
  '**/registration/fullClassCheckoutRefused.spec.ts',
  // MYK9-3092: "Apply to all trials" on the class step at desktop and phone width, with Undo.
  '**/registration/copyClassesAcrossTrials.spec.ts',
  // MYK9-3171: the same two shortcuts on four trials that share classes (disposable fixture classes).
  '**/registration/copyAcrossFourTrials.spec.ts',
  // MYK9-3867: the class step refuses UKC's forbidden pairs, exhibitor and secretary.
  '**/registration/ukcClassMix.spec.ts',
  '**/show/channelFlapCadence.spec.ts',
  // Offline cold boot (MYK9-200 AC 1 / MYK9-203 AC 2). Secretary-authed, so it
  // is credential-eligible for PR smoke, but it depends on the Heartland seed
  // fixture exactly as atShowOfflineScoring does — same reason, same home.
  '**/offline-cold-boot.spec.ts',
  '**/offline-cold-boot-dogs.spec.ts',
  // MYK9-3172: Armband Labels report loads from the device copy on a cold offline load.
  '**/offline-armband-labels.spec.ts',
  '**/myEntriesArmbandSync.spec.ts',
  // MYK9-3902: paper scoring fits 375, 390, 768 and 1280px in both views. Read-only; seeded target.
  '**/scoring/paperScoringPhone.spec.ts',
  // scoring/scoringWorkflow and show/showManagement are obsolete candidate
  // suites; current coverage lives in focused scoring and management specs
  // tracked in docs/qa/e2e-suite-map.md.
  // exhibitorSelfRegistration depends on a separately seeded show whose entry
  // window is open; the default Heartland fixture is currently closed. Keep it
  // in the maintained inventory, but not in Nightly until that fixture exists.
  //
  // focusedClassHeaderPinned: the Overview's pinned class header (MYK9-1266) and the
  // contained pane scroll that keeps the workspace from scrolling into a blank band.
  // Layout only a real browser measures. Hermetic fixture, every write aborted.
  // Verified both directions before promotion: green at head, and red with the
  // pane scrollers' `relative` removed (1974px of outer-page overflow).
  '**/secretary/focusedClassHeaderPinned.spec.ts',
  // MYK9-1989: with a class picked and its panel pinned, six whole entry rows show at 1280x800 and
  // 1440x900 and the first one starts in the window's upper half. Read-only; needs the seeded
  // Heartland show, so it skips unless the isolated target is set.
  '**/secretary/showDeskEntriesAboveFold.spec.ts',
  // MYK9-2979: the open Entry Forms Review form (multi-dog, balance due) and its menus fit a 375 and
  // 390px phone, and the list fits after Back to list. Read-only; seeded isolated target only.
  '**/secretary/entryFormsReviewPhoneFit.spec.ts',
  // MYK9-3078: the Waitlist tab's judge-day capacity breakdown cards fit and do not clip text at
  // 375x812. Read-only; seeded isolated target only.
  '**/secretary/waitlistCapacityPhoneFit.spec.ts',
  // MYK9-2970: the open entry form's one filled next step and first entry are above the fold at
  // 1280x800, 1440x900 and 375px. Read-only; needs the seeded Heartland show.
  '**/secretary/entryFormActionsAboveFold.spec.ts',
  // MYK9-3121: at 375px Show tools clears the bell and its badge, the tab count clears the tab
  // labels, and Check-in desk dog names are whole. Writes one message row; isolated only.
  '**/secretary/showWorkbenchPhoneOverlap.spec.ts',
  '**/secretary/showDeskLargeText.spec.ts',
  // MYK9-2829: the class card's check-in choices and Undo. Stateful (restores itself); isolated only.
  '**/secretary/classCheckInChoice.spec.ts',
  '**/authentication-validation.spec.ts',
  '**/slice2-dog-workspace-evidence.spec.ts',
  // The former entities/entriesUI suite targets the deleted table/card
  // implementation. Current registration-cockpit and mutation coverage lives
  // in the focused UAT specs below.
  '**/uat/secretary/entry-management-cockpit.spec.ts',
  '**/secretary/show-creation-wizard.spec.ts',
  '**/browse-shows-to-details.spec.ts',
  '**/my-entries-page-ui.spec.ts',
  // Exhibitor-authed. That used to bar a spec from PR_SMOKE_SPECS outright,
  // because the smoke job only received E2E_SECRETARY_*; it now also receives
  // E2E_DEMO_EXHIBITOR_*, so exhibitor specs are eligible. This one stays
  // Nightly-only on cost grounds rather than credentials.
  '**/myEntriesZoomReflow.spec.ts',
  // Exhibitor-authed, read-only: computed colour of the row's leave control (MYK9-1913).
  '**/myEntriesPullLinkMuted.spec.ts',
  // Exhibitor-authed, read-only: opens the Add/Edit dog panels and asserts the
  // real accessibility tree at three viewports (MYK9-88). Nightly rather than
  // PR smoke on cost grounds — six panel opens across three viewports.
  '**/dogPanelAccessibleNames.spec.ts',
  // Secretary-authed, read-only (types into the unsaved form, never saves): rendered
  // field inset, tab-strip fit and completion-check size of the Add Dog slide-out at
  // 320/375/768/1440 (MYK9-1121). jsdom cannot compute layout.
  '**/addDogPanelGeometry.spec.ts',
  // Secretary-authed, writes nothing: the Edit Show deep links `editFocus=own-premium` and
  // `editFocus=entry-dates` leave their control visible above the footer on a phone and a
  // laptop (MYK9-2836, MYK9-2837, MYK9-2851). jsdom cannot compute layout.
  '**/editFocusScroll.spec.ts',
  // Secretary-authed, writes nothing: the registration wizard's pinned header stays at most a
  // quarter of the viewport and a focused control is never under it, at 375/768/1024/1440
  // (MYK9-1138). jsdom cannot measure layout.
  '**/registrationWizardStickyChrome.spec.ts',
  // Exhibitor-authed, read-only: the dog step shows a whole dog above the fixed summary bar at
  // 375x812, 768x850 and 1366x850, with one compact stepper (MYK9-2990). jsdom cannot measure.
  '**/registrationClassStepPhone.spec.ts',
  '**/registrationDogStepPhone.spec.ts',
  // Exhibitor-authed, writes blocked: payment options stay readable at 150% and 200% text on a
  // phone (MYK9-3894). jsdom cannot measure.
  '**/registrationPaymentOptionPhone.spec.ts',
  // Secretary-authed, writes nothing (every write is blocked or answered locally): Quick Create's
  // "Use This Person", the Dogs Added row's Remove and the step footer stay inside the slide-out at
  // 320/375/768/1280 (MYK9-1137). jsdom cannot measure layout.
  '**/quickCreatePhoneGeometry.spec.ts',
  // Secretary-authed, read-only (never saves, never dismisses): the new-role
  // notice must not cover the show wizard's Next at 390/1280px (MYK9-1131).
  // It rewrites the profile read to empty onboarded_roles. jsdom cannot measure.
  '**/secretary/newRoleNoticeWizardFooter.spec.ts',
  '**/cross-role-workflows.spec.ts',
  '**/simple-connectivity.spec.ts',
  // The live-data exhibitor canary. Here it runs with
  // MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true, so a seeded database missing the
  // demo exhibitor's data FAILS instead of skipping: an empty staging is an
  // operational condition, reported once a night, not on every PR.
  '**/exhibitorReadPathCanary.spec.ts',
  // Walk regression canaries (MYK9-730): one live assertion per fix the
  // secretary and exhibitor walks verified. Also launched by name in
  // scripts/qa/run-nightly-health.sh against shared staging, where missing data
  // skips; here, on the seeded database, it fails.
  '**/walkRegressionCanaries.spec.ts',
  // Admin-authed: Nightly supplies every E2E_* credential, PR smoke only gets
  // E2E_SECRETARY_*, so this cannot live in PR_SMOKE_SPECS.
  '**/admin/userRosterDrilldown.spec.ts',
  // Admin-authed for the same reason. Fixture-backed reads, so it measures a
  // constant string rather than staging's live verdict: ~15s for five cases.
  '**/admin/health-verdict-responsive.spec.ts',
  '**/admin/health-alert-handoff.spec.ts',
  // MYK9-3802: admin-authed, fixture-backed reads; presses no Approve, Hold or Resolve.
  '**/admin/payout-reminder-handoff.spec.ts',
  // MYK9-3753: the ledger's Status column must not hide off-screen on a tablet.
  '**/admin/payout-ledger-responsive.spec.ts',
  // Admin-authed for the same reason (Nightly supplies E2E_ADMIN_*, PR smoke
  // does not). MYK9-591: asserts the Theme Mode card's computed border-color
  // in a real browser (jsdom cannot compute Tailwind styles). Mutates and
  // restores the shared e2e-admin's persisted user_preferences.mode — Nightly
  // runs are serialized, so no concurrent spec observes the flipped theme.
  '**/theme-mode-selection-border.spec.ts',
  // Exhibitor-authed, read-only: opens the Edit Dog panel and reads real
  // computed style (MYK9-612) to pin the primitive's own selected-tab
  // treatment, same pattern as theme-mode-selection-border and
  // dogPanelAccessibleNames — jsdom cannot compute Tailwind styles.
  '**/tabsTriggerSelectedStyleGuard.spec.ts',
  // Admin-authed for the same reason (Nightly supplies E2E_ADMIN_*, PR smoke
  // does not). MYK9-592 round 2: rendered geometry proof that the dogs-table
  // select column renders at a fixed 40px, Name pins beside it (not under
  // it) across a horizontal scroll, and the enlarged tap-target
  // pseudo-element is actually hit-testable — none of which jsdom's
  // unit-suite coverage can see (no layout).
  '**/dogs-table-pinned-select.spec.ts',
  // Unauthenticated, no fixture dependency beyond ANY published show with a
  // class (picked at runtime via an anon Supabase read, same technique
  // monogram-sticky-cta.spec.ts uses; the isolated regression target's
  // Heartland demo show, dededede-...-010, is published with four trials of
  // classes, so it always qualifies). MYK9-633 rounds 3-5: this bar's
  // layout was fixed three times against a single status string each time,
  // and broke again under a different one every time (round 4's 852px
  // breakpoint crushed the section links under "count unavailable"; round 5
  // restructured it to be robust BY CONSTRUCTION instead). The 18-case
  // width x status-string matrix this spec runs is the only thing that
  // proves that property continues to hold — jsdom has no layout engine and
  // cannot compute real `@container` / flex geometry, so nothing in the
  // unit suite would catch a regression here. Without this in CI, an edit
  // to `.bn-subbar-*` or the measured 820px container-query threshold could
  // reopen any of rounds 3-5's bugs and every automated check would stay
  // green. Chromium only (this config runs no other project); the matrix
  // sets each case's own viewport via `page.setViewportSize`, so it does
  // not depend on which project runs it.
  '**/banner-sticky-cta.spec.ts',
  // MYK9-1065: PageHeader breadcrumb geometry at 360px on the deepest class
  // trail. Secretary-authed and read-only; finds its target live and skips as
  // data-absent (fails under MYK9_PLAYWRIGHT_REGRESSION_ENABLED) without one.
  '**/class-breadcrumb-fits.spec.ts',
  // MYK9-1192 / MYK9-1322: the exhibitor show page at 390px and the secretary's
  // Overview at 375px must not pan sideways. Read-only, against the staging demo show.
  '**/show-page-no-sideways-scroll.spec.ts',
  // MYK9-3310: the secretary's six show tabs keep whole words and 44px targets at 390, 375 and 320px.
  '**/show-tabs-whole-words.spec.ts',
  '**/reportPreviewPhoneContainment.spec.ts',
  // MYK9-2726: signed out at 390px, Find Shows and the public show page in all eight styles must
  // not pan sideways and keep Entry details readable. Read-only; rewrites the style in flight.
  '**/public-pages-phone-width.spec.ts',
  // MYK9-1068: known-answer checks for the shared overflow helper every
  // geometry spec imports. setContent only: no sign-in, no data, ~1s.
  '**/horizontalOverflow.selftest.spec.ts',
  // MYK9-1031 Phase 7: the Results tab secretary journey (score, verify, release, print,
  // initial) on the show-day fixture. Stateful, so it skips unless the run is the seeded
  // isolated target (MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true), whose seed-demo.sql builds a
  // fresh fixture each run.
  '**/secretary/resultsTabJourney.spec.ts',
  // MYK9-971: the wait-list journey (join, offer, decline, cron expiry, mail-in head notice and its
  // dedupe). Stateful and local-only: it calls the real cron-waitlist-expiration function on the
  // isolated target's edge runtime and restores the seed's full-class fixture in afterAll.
  '**/secretary/waitlistJourney.spec.ts',
  // MYK9-2843: the Needs attention "Review entries" card answered in place (Accept, Waitlist, Decline,
  // Open entry) at laptop and phone widths: Decline hidden on a paid form, offline disables the
  // decisions, Accept writes and Undo restores; Waitlist shows Undo. Stateful and local-only: stages the seed's
  // pending entries with the service role (refuses any non-local host) and restores them in afterAll.
  '**/secretary/reviewEntriesCard.spec.ts',
  // MYK9-2844: Show Desk's waitlist-spot card (ask, Not now, confirm line, Send offer) on the
  // same full-class fixture. Stateful and local-only; restores the fixture in afterAll.
  '**/secretary/waitlistSpotChoiceCard.spec.ts',
  // MYK9-2760: the online handler-clash prompt through a real Stripe test-mode checkout. Two of
  // one owner's dogs in one class, a typed handler for the second, Pay on hosted Checkout, the real
  // checkout.session.completed delivered to the local stripe-webhook, and the fulfilled entry keeps
  // the typed name. Stateful and local-only: skips without MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true
  // or STRIPE_TEST_SECRET_KEY, service-role access refuses any non-local host, and the journey's
  // entries are removed in afterAll.
  '**/registration/handlerClashCheckout.spec.ts',
  // MYK9-1162: number-first Add Dog (an existing dog found by its number, a no-number dog entered
  // as a held entry listed under Registration number needed, kept off the run sheet, released by
  // adding its number) and the exhibitor's phone-width "number belongs to another owner" message.
  // Stateful and local-only: skips unless MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true, service-role
  // setup refuses any non-local host, and its dogs and entries are removed in afterAll.
  '**/secretary/numberFirstAddDogJourney.spec.ts',
  '**/secretary/enterOwnDogHandoff.spec.ts',
  // MYK9-1120: the only end-to-end proof of mail-in create (Add Person, Add Dog, Add New
  // Registration, Review, Complete in the one Quick Create slide-out). Every person, dog and
  // registration write is answered by the spec's own route mocks, so nothing persists and the
  // second pass after the isolated reset cannot collide with the first; the shared-staging write
  // guard is the second net. SEED DEPENDENCY: LIVE_REGISTRATION_SHOW_ID with an open entry window
  // (applyRegistrationClock pins the moment). Nightly rather than PR smoke on cost grounds.
  '**/registration/secretaryNewUsers.spec.ts',
  // MYK9-2573: the class change request walk, as three tests that each own a disposable dog:
  // (A) the exhibitor asks, the secretary sees from/to/trial/reason and Accepts, the card follows;
  // (B) Accept then an immediate Undo returns the request to waiting; (C) a Decline keeps its
  // reason, and with entries closed the show's "after entries close" switch alone removes
  // "Change class...". Stateful and local-only: skips unless the target is isolated and the
  // project is chromium, and the dogs, entries and the show's close date and switch are restored
  // in afterAll.
  '**/exhibitor/classChangeRequestWalk.spec.ts',
  // MYK9-3775: scent work random draw from entry to saved result (also in PR_SMOKE_SPECS).
  '**/isolated/randomDrawJourney.spec.ts',
];

// PR Smoke: stable specs — connectivity, secretary regression proof, the
// secretary critical-path UAT suite, and the exhibitor My Shows page. Verified
// green under this config before promotion (2026-07-16; My Shows 2026-08-20).
// atShowOfflineScoring stays regression-only (depends on staging seed data);
// there are no payment specs (MYK9-617 deleted them; see REGRESSION_SPECS).
//
// sign-in-fits-one-screen.spec.ts is here for the same reason one layer out:
// the sign-in card overflowed a 1440x760 laptop by 73px once Google and Apple
// were added, putting the credential field below the fold, and nothing in CI
// could see it (MYK9-430). It asserts rendered geometry, so it fails for
// whatever reason the card grows again — a taller heading, a third provider, a
// restored helper line — and any PR can regrow it, not only one touching
// sign-in. Unauthenticated and ~3s for four cases; verified green under this
// config before promotion (2026-09-06).
//
// header-wordmark-fits.spec.ts is here because the brand truncated to
// "myK9S…" on every phone width while signed in, and no check anywhere could
// see it: the header's classes were all present and correct, so a source scan
// reads clean, and the truncation only exists once the right-hand icon buttons
// are laid out beside it. It asserts rendered geometry against the wordmark's
// intrinsic width, so it fails for whatever reason the space is taken again —
// a fifth header control, a longer product name, a bigger tap target — and any
// PR can take it, not only one touching the header. Exhibitor-authed and ~20s
// for four cases; verified green under this config before promotion
// (2026-09-07).
//
// my-entries-page-ui.spec.ts is here because a PR that rewrote that page's
// entire status vocabulary (#1699) merged green while this spec was failing —
// it was Nightly-only, so nothing caught a stale assertion until the page was
// opened in a browser by hand. It is exhibitor-authed; the smoke job now
// receives E2E_DEMO_EXHIBITOR_* alongside E2E_SECRETARY_* to support it.
//
// dialogContainsLongContent.spec.ts is here because MYK9-503 shipped a fix to
// a shared primitive whose only evidence was `toHaveClass('grid-cols-[...]')`
// under jsdom -- which loads no Tailwind and performs no layout, so it passed
// whether or not the utility was emitted. This spec measures rendered
// geometry instead: it appends an unbreakable string and a `w-full` sibling as
// direct grid items of DialogContent and asserts the sibling cannot inherit
// the string's width. Verified BOTH directions before promotion: green on the
// fix, and red with the guard reverted ("a w-full child rendered 3419px inside
// a 446px dialog"). It guards every dialog carrying no local min-w-0, so any
// PR can break it, not only one touching dialog.tsx. It is parametrized over
// BOTH grid-based popup primitives (DialogContent and AlertDialogContent),
// which carry the same guard class, so dropping it from either goes red.
// Exhibitor-authed and ~14s per case; its seed-data dependency is stated in
// docs/qa/e2e-suite-map.md and surfaced in the spec's own failure messages.
// Verified green under this config before promotion (2026-09-14).
// The exhibitor-authed UI specs in this list run on hermetic fixtures
// (helpers/exhibitorFixture.ts, helpers/secretaryFixture.ts) and no longer
// read seeded staging rows; the 2026-09-20 wipe turned this gate red for
// every PR (MYK9-702). Two specs keep that honest:
// - exhibitorFixtureSmoke carries the positive control: with the profile row
//   removed the exhibitor lands on /onboarding, so the fixture is proven to
//   be what makes the converted specs pass.
// - exhibitorReadPathCanary is the one live read. Since MYK9-1449 PR smoke runs
//   it against the job's own seeded local target with
//   MYK9_PLAYWRIGHT_REGRESSION_ENABLED=true, so missing data FAILS like a read
//   that errors or does not render. (Pointed at a shared target without that
//   flag, it skips with a named annotation instead.)
const PR_SMOKE_SPECS = [
  '**/exhibitorFixtureSmoke.spec.ts',
  '**/exhibitorReadPathCanary.spec.ts',
  '**/simple-connectivity.spec.ts',
  '**/landing-lifecycle.spec.ts',
  // MYK9-1285: anonymous home page, step 6 of the story reaches the next heading at 1280 and 375.
  '**/landing-timeline-end.spec.ts',
  // MYK9-2309: the captured stills and the two-device scenes fit the page at 390 and 1280. Anonymous, no database.
  '**/landing-stills-geometry.spec.ts',
  // MYK9-3383: hermetic. A cancelled Monogram page's notice box clears the classes link at 375 and 1280.
  '**/monogram-cancelled-hero.spec.ts',
  '**/theme-light-until-chosen.spec.ts',
  '**/uat/secretary/qa-regression-proof.spec.ts',
  '**/uat/secretary/critical-path.spec.ts',
  '**/my-entries-page-ui.spec.ts',
  // MYK9-2496: hermetic geometry of the results prompt block at 390 and 1366 (MYK9-2386).
  '**/myEntriesResultsPrompt.geometry.spec.ts',
  // MYK9-2766: hermetic. Career → Past Results with a scored class not posted yet shows the waiting line, no crash.
  '**/exhibitor/pastResultsUnposted.spec.ts',
  '**/sign-in-fits-one-screen.spec.ts',
  // Hermetic print geometry for Avery label sheets, Margins Default/None (MYK9-1771).
  '**/labels-print-geometry.spec.ts',
  // Hermetic (no sign-in, no DB): the real ringside entry-list header at 768/834 portrait and 1024
  // landscape keeps the class name whole and the header short beside the offline note and the
  // "Not sent yet" pill (MYK9-1899).
  '**/ringsideEntryListHeaderTablet.spec.ts',
  '**/header-wordmark-fits.spec.ts',
  '**/dialogContainsLongContent.spec.ts',
  // MYK9-1188: a lazy route chunk that fails to load under the real service worker recovers with
  // one guarded reload. Public route, no sign-in, no database; serves dist/ from its own server.
  '**/chunkLoadRecoveryServiceWorker.spec.ts',
  // MYK9-3134: offline reload of the paper scoresheet and late-entry pages through the real service worker. Hermetic.
  '**/offlineSecretaryReload.spec.ts',
  // MYK9-3852: a first visit that loses signal before any reload still opens new screens. Hermetic.
  '**/offlineFirstVisit.spec.ts',
  // MYK9-1772: judge setup cheat sheet keeps its quarter inch inset under Margins: Default and None. Hermetic.
  '**/setupCheatSheet-print-inset.spec.ts',
  // MYK9-3775: the random draw from entry to saved result, so a draw, entry or wait-list change
  // cannot merge without it. Writes to a disposable show on this job's own local target.
  '**/isolated/randomDrawJourney.spec.ts',
];

/**
 * CI E2E Test Configuration for myK9Show
 *
 * Runs E2E tests against a built preview of the app.
 * Chromium only to keep CI fast.
 *
 * Mode precedence: landing capture > a11y > regression > pr-smoke.
 *
 * Run with: npx playwright test --config=playwright.ci.config.ts
 * Regression: PLAYWRIGHT_REGRESSION=true npx playwright test --config=playwright.ci.config.ts
 */
export default defineConfig({
  testDir: './src/test/e2e',
  testMatch: isLandingCapture
    ? LANDING_CAPTURE_SPECS
    : isA11ySmoke
      ? ['**/a11y-smoke.spec.ts']
      : isRegression
        ? REGRESSION_SPECS
        : PR_SMOKE_SPECS,
  grep: isA11ySmoke && !isLandingCapture ? /has no serious\/critical violations/ : undefined,
  fullyParallel: false,
  forbidOnly: true,
  retries: 2,
  workers: 1,
  reporter: [
    ['html', { outputFolder: 'playwright-report-ci', open: 'never' }],
    ['github'],
    ['list'],
    // F10: must run AFTER the html reporter writes its report, so this is a
    // reporter listed LAST -- a globalTeardown runs before reporter.onEnd.
    ['./src/test/e2e/reporters/scrubSecretsReporter.ts'],
  ],
  timeout: 60000,
  expect: {
    timeout: 15000,
  },
  use: {
    baseURL: 'http://localhost:4173',
    // Regression/nightly runs pass `--retries=0`
    // (scripts/qa/run-playwright-regression.sh), so `on-first-retry` never
    // records: there is no first retry. A failure there must carry its own
    // trace or the next morning has nothing to diagnose from.
    trace: isRegression ? 'retain-on-failure' : 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
    viewport: { width: 1280, height: 720 },
    actionTimeout: 15000,
    navigationTimeout: 30000,
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    command: 'npm run preview',
    port: 4173,
    // MYK9-1454: never reuse a server this run did not start when it signs fixture accounts in;
    // a reused one (another worktree's preview, a perf run's) may be built against production.
    reuseExistingServer: !process.env.CI && !signsInFixtureAccounts(),
    timeout: 120000,
  },
});
