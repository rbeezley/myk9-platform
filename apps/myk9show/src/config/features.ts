/**
 * Feature flags for the early adopter exhibitor release.
 *
 * Flip a flag to `true` and redeploy — the "coming soon" screen
 * becomes the real page. No other code changes required.
 *
 * Two distinct gates exist in the app:
 *  - features.*       → shows a "coming soon" screen (feature not ready yet)
 *  - BlurGate/premium → blurs content, shows upgrade CTA (premium upsell)
 *
 * Founding members bypass BlurGate while their founding grant is active (see
 * useSubscriptionGate, which reads it from the entitlement resolver), but
 * still see "coming soon" for flagged features.
 */
export const features = {
  // The Statistics button on the dog page's Titles tab
  statisticsTab: true,

  // Show management — coming soon for exhibitors
  showRegistration: true,
  myEntries: true,
  analytics: false,

  // Show-day presence (Phase 1, docs/plan-show-presence.md). KILL SWITCH.
  // ENABLED after live validation 2026-06-07 (#585 + cross-role two-context
  // browser smoke confirmed staff/exhibitor see each other on real Realtime and
  // the privacy filter holds). Opens the Realtime presence channel + renders the
  // avatar stack and per-ring judge dots. Flip to false to instantly close the
  // channel. (A runtime/remote flag for instant disable without a redeploy is the
  // §12-complete follow-up.)
  showPresence: true,

  // Show-day live-update nudge (Phase 2, docs/plan-show-presence-phase2.md).
  // KILL SWITCH. ENABLED after live validation 2026-06-07 (real-Realtime probe +
  // two-context browser smoke confirmed the show-live channel subscribes and the
  // replication:sync-requested nudge fires on a real entry change). Opens a
  // Realtime channel on the show's entries + classes that nudges the existing
  // incremental replication sync (~1-2s freshness instead of the 60s background
  // poll). Flip to false to instantly fall back to the 60s poll. Env override:
  // VITE_SHOW_LIVE_SYNC (for E2E / forcing the state in a given environment).
  showLiveSync: true,

  // Show-day soft edit-awareness (Phase 3, docs/plan-show-presence.md §6).
  // KILL SWITCH. When on, an edit surface advertises "this user is editing
  // <entity>" over the EXISTING presence channel (no new channel, no DB) and other
  // viewers see a calm, advisory "X is editing this" badge. Advisory only — never a
  // lock, never disables Save (that's Phase 4). Kept on its OWN flag (not reusing
  // the already-live showPresence) so it could dark-launch and be validated live
  // with two browsers — the discipline that caught three real Realtime bugs in
  // Phases 1-2. ENABLED for that live two-browser validation (run it on this PR's
  // Vercel preview before merge); flip back to false to instantly close it. Env
  // override: VITE_SHOW_EDIT_AWARENESS=true.
  showEditAwareness: true,

  // Phase 4 conflict surfacing (docs/plan-show-presence.md §6 Phase 4 + §12).
  // KILL SWITCH — smoke-tested 2026-06-08; enabled after toast + both resolution
  // paths (keep-mine/take-theirs) confirmed correct in live browser smoke test.
  // When on, same-field collisions at the replication sync chokepoint surface as
  // `replication:conflict` window events and a persistent Sonner toast prompts reconcile.
  // Covers ALL replicated tables (entries, classes, shows, dogs, …) automatically.
  // Rollback = flip to false; existing field-merge/LWW path is byte-for-byte unchanged.
  // Env override: VITE_SHOW_CONFLICT_SURFACING=true (for E2E / manual smoke).
  showConflictSurfacing: true,

  // SMS ring alerts (MYK9-191/192/193). KILL SWITCH — OFF.
  // The SMS code is merged but text sending is deliberately not live: the
  // `push-trigger-run-proximity` function is not deployed and no Twilio secret is
  // set, so no text can ever arrive. Text delivery is deferred until after launch
  // to judge demand first. While this is false the whole "Text message" delivery
  // option — row, opt-in form and the STOP notice — is hidden from notification
  // settings, so nobody can consent to something we cannot send.
  // Nothing SMS-side is deleted: the consent hooks, the STOP webhook and the
  // sms_proximity_sends table are untouched, so a STOP already on record is still
  // honoured. Flip this to true (and deploy the function + set the Twilio secret)
  // to bring the option back — in the SAME commit that deletes the "not available
  // yet" note from public/legal/sms-alerts.md, since that note only makes sense
  // while the option is hidden. smsDisclosurePage.source.test.ts fails on either
  // half alone; the checklist is docs/operations/sms-10dlc-registration.md § 7.
  // Env override: VITE_SMS_RING_ALERTS=true.
  smsRingAlerts: false,

  // Remote row count cadence (MYK9-1301). The replication engine's per-table
  // `count: exact` HEAD (partial-replica and hard-delete detection) runs about
  // every 10 minutes, on the first pass after a realtime reconnect, and after a
  // full-page delta, instead of every 60 s pass. KILL SWITCH: false = count on
  // every pass, the pre-MYK9-1301 behaviour. The 24 h full sync is unaffected.
  replicationCountCadence: true,

  // Id scan cadence (MYK9-1302). The unscoped id scans of `dogs`,
  // `dog_registrations` and `clubs` (rows removed on the server) run on the
  // first pass after a reload or an account change, after an engine full sync
  // (for dog_registrations that includes a server count below the local rows,
  // about every 10 min), and at most hourly, instead of every pass. KILL SWITCH:
  // false = scan on every pass, the pre-MYK9-1302 behaviour.
  replicationDogIdCadence: true,

  // Slower poll while realtime is up (MYK9-1305). While a show channel is
  // SUBSCRIBED and the device is online, the untargeted sync pass runs every
  // 3-5 minutes (jittered) instead of every 60 s; offline or unsubscribed it
  // stays at 60 s. KILL SWITCH: false = fixed 60 s poll, the pre-MYK9-1305
  // behaviour. The 24 h full sync and the `since` buffer are unaffected.
  replicationSubscribedCadence: true,

  // Scoped realtime nudges (MYK9-1304). A show-channel change broadcast syncs
  // only the tables that changed for that show (entries, the show's classes,
  // paperwork prints), at most once per show every 5 s plus a 0-3 s per-device
  // jitter, instead of a full 12-table pass. KILL SWITCH: false = a change nudge
  // runs the full pass immediately, the pre-MYK9-1304 behaviour. Reconnect
  // nudges are unaffected.
  replicationScopedNudges: true,

  // Past shows are not downloaded on a device's first sync (MYK9-2913). With this on, the
  // unscoped trials and classes passes leave out completed shows (fetch, server count and local
  // scope together); a completed show is loaded when it is opened. Off: every show downloads,
  // as before. (MYK9-2933: on; the loader and its offline notice shipped in MYK9-2913.)
  replicationSkipPastShows: true,

  // Class bundle (MYK9-3244). A cold device's unscoped trials and classes passes read through
  // `replication_class_bundle`: one call for both counts, one for both row sets plus the class
  // lookups (12 requests become 2). Any failure falls back per scope. KILL SWITCH: false =
  // per-table reads, as before. Off until the load harness mirrors it and a Micro run measures it.
  classBundle: false,

  // An exhibitor-only device keeps armbands for the shows the person
  // entered or opened, not every published show (MYK9-3018). Staff accounts and devices whose
  // roles are not known yet are never filtered. Off: every visible show downloads, as before.
  replicationAttendedShowsOnly: true,

  // Entries delta probe (MYK9-1369). Before an incremental entries pull, one
  // `entry_results_changed_since(show_id, since)` RPC asks whether anything the
  // results view reads moved; FALSE skips the view read (the view computes every
  // row of the show before its `updated_at > since` filter applies). Any RPC
  // error or non-boolean answer falls through to the view read. Never used on a
  // full sync. KILL SWITCH: false = always read the view, the pre-MYK9-1369
  // behaviour.
  replicationEntriesChangedSince: true,

  // Read only the entries that moved (MYK9-3264, finding 1 of the Dec 20 performance audit). An
  // incremental entries read used to build the results view for every entry of the show and
  // filter by updated_at afterwards, so a delta of one row cost a full read. With this on, the
  // incremental page comes from `entry_results_delta`, which returns exactly the view's delta but
  // builds it only for the entries a cheap id set says moved. A server without the function, or an
  // unusable answer, reads the view as before; full syncs always read the view. KILL SWITCH:
  // false = always read the view, the pre-MYK9-3264 behaviour.
  replicationEntryResultsDelta: true,

  // MYK9-3862: after a live signal the "You're up" alert monitor reads only the entries that
  // changed (`entry_results_delta`), not every entry of each named class. Whole classes are still
  // read on resume, rejoin, any doubt and every 5 minutes. KILL SWITCH: false = whole classes.
  notificationChangesOnly: true,

  // One "what changed?" request per sync pass (MYK9-3017, docs/plan-one-request-sync.md). Before
  // an untargeted pass downloads, one `replication_changes_since` RPC asks, per table, whether a
  // row the caller can read moved after the table's watermark; a table whose last read has settled
  // and that nothing moved in skips its delta read. Counts, id scans and full syncs are unchanged.
  // Any RPC error or unexpected answer reads every table. KILL SWITCH: false = read every table on
  // every pass, the pre-MYK9-3017 behaviour.
  replicationChangeProbe: true,

  // Per-device request scheduler (MYK9-3224, docs/plan-request-scheduler.md). Reads are ranked
  // (screen, live, background, telemetry) in two lanes with caps (screen 4, background 3) that
  // halve on server overload and grow back; writes, check-ins and auth are never queued.
  // Replication, message and heartbeat reads are tagged background or telemetry; an untagged read
  // counts as a screen read. KILL SWITCH: false = no caps, no pressure control, counters only.
  requestScheduler: true,

  // Role editing (MYK9-2564, docs/plan-site-admin-roles-console.md, owner decision 1:
  // "Read-only for launch"). KILL SWITCH - OFF. The role page shows the permission list
  // read-only: no Save, Reset, Grant All, Revoke All, Clone or Delete, the Overview has no
  // "New role", and /admin/permissions/roles/new and /roles/:roleId/clone redirect to the
  // Overview. Nothing is deleted: the editor, CreateRolePage and CloneRolePage stay in the
  // code, and the server role RPCs are untouched. Flip to true to turn all of it back on.
  roleEditing: false,

  // Start a club's first show from last year's premium PDF (MYK9-3040). OFF until it passes
  // on real premiums and the owner says go. Before turning it on: deploy `extract-premium`,
  // push its migration, set a spend limit on the Anthropic key, and name the AI provider in
  // public/legal/privacy-policy.md. Env override: VITE_PREMIUM_IMPORT=true.
  premiumImport: import.meta.env?.VITE_PREMIUM_IMPORT === 'true',
} as const;

export type Features = typeof features;
