# Design critique brief: MYK9-3294 My Shows redesign (exhibitor home)

You are reviewing a mockup, read-only. Do not edit any files.

Files (this folder): mockup.html (interactive; the dark bar at the top holds mockup controls for state, screen size, theme, text size and simulations; the "Design notes" panel under the frame lists what was removed, consolidated and moved) and shots/*.png (renders: state_screen_theme_scale).

Context: myK9Show is a dog-sport (AKC scent work) entry and show-day app. My Shows (/exhibitor/entries) is the exhibitor's home. Current code: apps/myk9show/src/pages/MyEntriesPage/index.tsx and modules/ (MyShowsList, MyShowGroup, MyShowDogCard, MyShowClassRow, EntryFilterStrip, WaitListSection, DrawRequestsCard, FinishSetupLine), features/show-today/ShowTodayCard.tsx, in the repo at /Users/richardbeezley/AI Projects/myk9-platform. Read docs/INTENT.md (Exhibitor: "This respects my time") and the INTENT comments in those files.

Owner's brief: calm, simple, obvious, professional. Many exhibitors are older or occasional users. They must know: where am I, what must I do, what can I do, what happens next, is everything taken care of. One adaptive home page across five states (getting started, finding shows, preparing, competing today, reviewing results), no new pages or tabs. A compact Needs your attention list only when something needs action, one sentence and one action per item, deadlines first, never claim all-clear when data is stale or unconfirmed. 44px targets, readable text, keyboard, contrast, light and dark, 320px, 150% text. No emojis. Preserve existing functionality and guards; prefer consolidation, progressive disclosure, deep links.

Please critique as a senior product designer + accessibility reviewer:
1. Does each of the five states answer the five questions at a glance? What is confusing or missing for an older, occasional exhibitor?
2. Today panel: one "Next up" block, one check-in button for every dog at that show, "Later today" and "Time not posted yet" groups, one "Open Ringside" link per show. Right model? Multi-show day handling? Offline wording honest?
3. Needs your attention: moving the Pay button off the show card (card keeps status text only). Is that a regression against the INTENT note in MyShowGroup.tsx (MYK9-2030)? Better pattern?
4. Removing the dog strip, the greeting, the When filter row, the separate Waitlist section and per-row Change class / Requirements / Pull links (now in a per-class ⋯ menu). Anything removed that an exhibitor actually needs in the open?
5. Counts and wording ("4 shows · 5 class entries · 1 waitlist position", "Waitlisted · nothing due now", "Changes until Feb 20", Official vs Preliminary results).
6. Visual: hierarchy, color use, density, the phone layouts at 320 and 150% text.
Give a prioritized list: must change / should change / fine as is. Be concise and concrete.

## Round 2

This is a second review. Round 1 must-change points have been applied: Finish paying stays on the show card as well as in Needs your attention; per-dog check-in plus a "check in all dogs at this show" shortcut, armbands shown; "Paid · 2 accepted · 1 awaiting review" separates payment from acceptance; privacy prompt reworded to the account setting; attention sorted by deadline and placed above results; address reminder only when missing (new simulation toggle); menus constrained at 320px/150%; stronger control borders; focus restored after check-in and the privacy answer; show names in repeated link labels; "Checking for updates…" after reconnect; Decline disabled offline; labelled "Actions" menu on show cards; wording table applied; counts follow filters; ring number removed (not in data). Check whether these are done well, and give any remaining or new must change / should change / fine as is. Be concise.
