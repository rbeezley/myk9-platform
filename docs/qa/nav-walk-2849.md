# Navigation walk: does a first-time secretary get lost? (MYK9-2849)

> **Status:** Complete. No code changes. Findings only; any redesign is the owner's call.

**Build walked:** `main` at `7156fb88`, built locally and served against a local isolated Supabase stack (native runtime, seeded fixtures). Not production. **Method:** scripted Playwright walk as `secretary@` (desktop 1280 and 1440, phone 375) and `exhibitor@` (1280, 375). No write was pressed: steps stop before any Save, Post, Print or Release. Screenshots are in `docs/qa/nav-walk-2849/`.

**What this can and cannot show.** The walk measures path length and what is on screen. It does not show whether a person is confused; a scripted persona never hesitates. Where the answer needs a human, it says so.

## Step counts from Home

A step is one tap or click; typing a word counts as one step. "Rail" means the left rail's show item (the phone adds one tap to open the menu).

| Job                                        | Desktop 1280                                                         | Phone 375          | Notes                                                                              |
| ------------------------------------------ | -------------------------------------------------------------------- | ------------------ | ---------------------------------------------------------------------------------- |
| Open my show (Home card "Go to show")      | 1                                                                    | 1                  | Card for a show that is live today.                                                |
| Open my show (rail show item)              | 1                                                                    | 2                  | Opens the rail's show, which was not the show I had open (finding 1).              |
| Open my show (Browse, then pick)           | 2                                                                    | 2+                 | Phone lands on a Find Shows table; the pick step was not driven.                   |
| Find an entry from the header launcher     | 2, then a dead end                                                   | 2, then a dead end | Typing a dog's name lists dog profiles only (finding 2).                           |
| Find an entry via Entry Forms              | 4 (rail, tab, tap search, type)                                      | 5                  | Found the entry on both.                                                           |
| Reach the post-results control for a class | 2 (rail, tap class)                                                  | 3                  | Control is the sticky bar at the foot of the class panel; pressing it is one more. |
| Print a class's results from Show Desk     | 2, +1 to press                                                       | 3, +1              | Same bar: "Print results" once posted.                                             |
| Print a class's results from Reports       | 6 (rail, Reports, Results Sheet card, Class list, pick class, Print) | 7                  | I drove the first three steps and counted the last three from the panel on screen. |

## The six findings

| #   | Finding from MYK9-2756                                       | Result                         | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                     |
| --- | ------------------------------------------------------------ | ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Three doors to the same show                                 | **Seen, with two corrections** | The Shows list beside the show is **collapsed at 1280** behind a "Shows" button and open by default only from 1440 up. Separately, the rail's show item named **a different show** ("Club demo show") from the one open ("Show-day fixture"); the fixture had two shows live that day, so a real secretary with one show may not see this. Reproduced by the second reader. `s-d-show.png`, `s-1440-show-pane.png`           |
| 2   | Three search boxes; the header cannot find entries           | **Seen**                       | Launcher, "Willow": a dog profile, the show, "Edit show", no entry. "Hazel": four dog profiles. Typing "release" returns "No results". Entry Forms search finds the entry in 3 steps from the show. Reproduced by the second reader. `s-d-launcher-willow.png`, `s-d-launcher-release.png`                                                                                                                                   |
| 3   | Dogs, People, Clubs tabs above the Shows pane leave the show | **Seen**                       | At 1440, tapping Dogs goes to `/dogs`. Reproduced by the second reader. On a phone the same strip heads the Find Shows page. `s-1440-after-dogs-tab.png`, `s-p-job-open-my-show-browse.png`                                                                                                                                                                                                                                  |
| 4   | Where to release a class (Show Desk vs Finish)               | **Partly seen**                | The app says **Post**, not release: "Post and print results" sits in a bar on Show Desk once a class is complete. Finish says "7 classes to post" but has no post control, only "Print results so far" and judge initials. The fixture's complete class was already posted, so I saw "Confirm scores" and "Hide results", not "Post and print results". `s-d-job-release-wrong-door-finish.png`, `s-d-job-release-class.png` |
| 5   | Ringside vs Show Desk on show day                            | **Not checkable here**         | Ringside is a show picker ("Pick a show to step into the ring") plus a passcode box; Show Desk is the show's cockpit. The wording differs; whether a first-timer confuses them needs a person. `s-1440-ringside.png`                                                                                                                                                                                                         |
| 6   | "Details" tab vs "Edit show"                                 | **Not seen as written**        | The Details page itself has an **Edit show** button, and the launcher finds "Edit show" too. `s-1440-details.png`                                                                                                                                                                                                                                                                                                            |

**Exhibitor.** One rail (My Shows, My Dogs, My Payments, Ringside), no list pane, and one tab set on a show (See classes, View Entry, My Entries, Results, Details). Opening show day from My Shows is 1 tap. None of findings 1 to 3 applies. `e-d-showpage.png`

## Also seen

- The Reports page says "Also on Overview, per class", but there is no Overview tab (the tabs are Show Desk, Entry Forms, Finish, Reports, Details). Wording only.
- Typing into Entry Forms search immediately after switching tabs twice dropped a letter ("Tcker", "l") in scripted runs at 60 ms per key. It did not reproduce in 7 tries on a settled page. Unconfirmed; not filed.
- On Show Desk at 1440 with the list open, the show title truncates ("Show-day f…"). `s-1440-show-pane.png`

## Second reader

An independent reader with no access to this document reproduced findings 1, 2 and 3 from the running app, using only the claim and a sign-in.

## Verdict

Nothing here costs a secretary data or money, so none of it meets the bar for its own issue. The measured paths are short (1 to 4 steps for the common jobs). The two real friction points are the **launcher not finding entries** (the one job where the first obvious door is a dead end) and **"release" being "Post" in the app**, which the launcher does not bridge. Whether either lets a first-timer get lost needs a person at the mock show. Any change is a design call for the owner.
