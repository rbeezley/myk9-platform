# Judge and Steward Ringside Quickstart

**Status:** `qa-draft`
**Audience:** Judges and ring stewards
**Last verified:** 2026-10-28 — text checked against `main` at `0b537a807`; screenshot J-02 recaptured 2026-10-28 against `main` at `542b6fa47`, and J-04 and J-05 recaptured 2026-11-03 against `main` at `2bc5b842e` (MYK9-1677); non-author reviewer still pending
**Verified by:** text accuracy pass (documentation QA checklist, author walkthrough step list: labels, routes and flow steps checked against `apps/myk9show/src` and `packages/scoring-ui`); no browser walkthrough, screenshots re-captured 2026-10-28 from a throwaway local stack (no browser walkthrough of the text)

> **Note:** This is a QA-draft guide written as a testing instrument. Screenshots (J-01…J-06) and the access-paths diagram are captured; a non-author reviewer pass is still needed — see the checklist at the end. Do not publish to customers until status is `verified`.

> **For volunteers:** This page is meant to print on a single sheet. Steps only. Keep your eyes on the dog — the app stays out of your way.

> **Watch before show day:** [Score on your phone (2 min 17 s)](https://youtu.be/ArI51_l_2pg) The video needs a signal. Scoring at the ring does not.

---

## Get into ringside

There are three ways in. Use whichever fits you.

**If you are signed in, and the show is on your account** (assigned judges, secretaries):

1. Tap **Ringside** in the sidebar.
2. If one show is running today, it opens. If there is more than one, pick the show.
3. You're in. No passcode needed.

**If the secretary gave you a show passcode, and you are not signed in** (guest judges, stewards, volunteers):

1. Open myK9Show in your browser.
2. Type the **show passcode** the secretary gave you into **Email or show passcode** and tap **Continue**. Type it, do not scan: the QR code on the show flyer and the access-code slip is the exhibitors' code, and it does not open scoring.
3. **Join the show** asks for **Your name**. It is optional. Others at the show see it, so they know who is at each ring. If a security check shows, complete it. Then tap **Continue**.
4. You're in. No account needed.

**If you are signed in and the secretary gave you a show passcode:**

1. Open the sign-in page. It says **You are signed in**.
2. Tap **Join a show with a passcode**.
3. Type the code into **Show passcode** and tap **Continue**.
4. **Join this show?** names the show and your role. Tap **Join show**.

![Passcode entry screen — "Email or show passcode" field with Continue button (mobile)](../screenshots/J-01.png)

![Three ways into ringside. Signed in, and the show is on your account: tap Ringside in the sidebar. Signed in, with a passcode from the secretary: tap Join a show with a passcode on the sign-in page. Not signed in, with a passcode: type it and tap Continue.](../diagrams/at-show-access-paths.svg)

**Don't have a passcode?** Ask the trial secretary before the show starts. Each judge has their own code, listed under their name in **Show Access Codes** on the show's **Overview** and printed on their Judge Supply Checklist. A judge's code opens only the classes assigned to that judge. If you try to score another judge's class, myK9Show tells you whose class it is.

---

## Find your class

After you're in, you land on the class list for the show. A judge with assigned classes sees **Your ring**: just their own classes. Stewards and other staff see every class, grouped by trial. Tap a trial's heading to open or close it.

1. Each row shows the **class name**, the **judge**, the **scheduled time**, a status badge, and how many dogs are **scored out of the total** (for example, 3 / 12).
2. Tap a class to open it.

![Class list — a judge's Your ring, each row showing class, trial and day, judge, scheduled time, status, and dogs scored (tablet)](../screenshots/J-02.png)

**Classes that run two sections together** (for example, Novice A and Novice B) open as **one combined list**, with **All**, **Section A** and **Section B** tabs.

---

## See the run order

> **Watch before show day:** [How to check in dogs at the ring (1 min 42 s)](https://youtu.be/UBEsVB1ssag) For stewards. The video needs a signal. Checking dogs in at the ring does not.

Tapping a class opens its entry list — the dogs in run order, on the **Pending** tab. Scored dogs move to the **Completed** tab.

1. Each entry shows the **armband number**, the **dog's call name**, the **breed**, and the **handler**.
2. **Stewards:** use this list to call dogs to the line and check them in. Stewards do not score, so tapping the card itself does nothing. Use the check-in control on the right of the card. It reads **Not checked in** until someone changes it, and it opens **Change Status**:
   - A handler reports to you: tap **Checked-in**. The card then reads **Checked in**.
   - To call the next dog: tap **Come to Gate**. The card reads **Come to gate**. The handler sees it on their **My Shows** page once your phone has sent it, which needs a signal. Call the handler out loud as well.
   - **At Gate** marks a handler who is at the gate and ready. **Conflict** marks a handler with a schedule conflict.
   - **Pulled** asks you to confirm first. The dog then moves to **Not running**, a closed group at the bottom of the list, and the judge skips it. Pulled the wrong dog? Tap **Undo** on the message that appears, or open **Not running** and change that dog's status.
   - Chose the wrong one? Tap the control again and choose the right tile.
   - A card that says **Not running** under the dog's name has no check-in control: the dog was scratched, withdrawn or marked absent. Only the secretary can bring it back.
3. **Judges and others allowed to score:** tap anywhere on an entry's card to open its scoresheet. The check-in control on the right of the card only changes the dog's check-in status. It opens **Change Status**, a grid with a tile for each status you can set (a steward uses it to check a dog in); tap **Close** to leave it unchanged.

![Entry list — dogs in run order with armband number, call name, breed, and handler; Pending and Completed tabs (tablet)](../screenshots/J-03.png)

---

## Score a dog

> **Watch before show day:** [How to score a dog (1 min 40 s)](https://youtu.be/1d6sVXNVDak) It starts at signing in with a passcode. The video needs a signal. Scoring at the ring does not.

This section is for the judge, or anyone the secretary has given scoring access. Record the result as soon as the dog finishes. It saves on your device first, then sends to the secretary.

1. Tap the entry to open the scoresheet.
2. Tap **Start** when the dog begins.
3. Tap **Stop** when the dog finishes or time is called.
4. Choose the result: **Qualified**, **NQ**, **Absent**, **Excused** or **DQ**. After you choose **Qualified**, a **Faults** counter with **-** and **+** appears; set the faults before you save.
5. Tap **Save**.
6. Check the **Score Confirmation** screen, then tap **Confirm & Submit**. **Cancel** takes you back to fix it.

After you confirm, you are back on the entry list. A line at the top says what was saved, for example **Saved: 100 Willow · Qualified · 0:04.35**. If the score has not reached the secretary yet, the line adds **on this device, not sent yet**, and the note goes once it has been sent, with a **Scores sent** message when they go through. The line stays until you open another dog.

- **Correct** on that line reopens the sheet with what you entered, so you can fix it.
- The app never picks the next dog for you. Tap whichever dog comes in the ring.

The entry list updates to show the saved result. The secretary sees it once it syncs. They don't re-enter anything.

![Scoresheet — timer counting up with Stop button; Qualified / NQ / Absent / Excused / DQ chips below (tablet)](../screenshots/J-04.png)

![Scoresheet — timer stopped with Resume and Reset timer; the time filled in and the Qualified / NQ / Absent / Excused / DQ chips ready (tablet)](../screenshots/J-05.png)

![Entry list Completed tab — three entries each showing placement pill, Q badge, and time (tablet)](../screenshots/J-06.png)

> **The timer is not the score.** Stopping the timer does not save anything. The result is only recorded when you tap **Save** and then **Confirm & Submit**.

### Record an NQ, Absent, Excused or DQ

> **Watch before show day:** [How to record an NQ, Absent, Excused or DQ (1 min 59 s)](https://youtu.be/CsHZN1TiX-A) The video needs a signal. Scoring at the ring does not.

Each of these four results is chosen in step 4 above, then saved the same way. In a scent work class they differ in the reason:

- **NQ:** **Incorrect Call** is already chosen as the reason. Tap another reason to change it.
- **Absent:** there is no reason to pick, and you can save it without timing the dog.
- **Excused:** in an AKC class **Dog Eliminated in Area** is already chosen; tap another reason if it fits better. In a UKC or ASCA class no reason is chosen for you, and **Save** stays off until you pick one.
- **DQ:** no reason is chosen for you. Type it in the **Disqualification Reason (required)** box; **Save** stays off until you do. The text in that box says when your registry's rules allow a disqualification.

### Classes with more than one area

> **Watch before show day:** [How to time a class with two or three search areas (1 min 37 s)](https://youtu.be/9Ye1rObsRRo) The video needs a signal. Scoring at the ring does not.

A class with two or three areas shows one time field per area under the timer, labelled with the area's name. Time each area on its own:

1. For each area, tap **Start**, then **Stop** when that area is finished.
2. Tap the button that reads _Record 0:42.10 to Area 1_ (your time and the area's name; it appears once the timer is stopped). Recording the time resets the timer and hides the button until you time and stop the next area. Stopping the timer alone does not put the time on the sheet. You can also type a time into an area's field. A time field can show **Max** and **Use max time**, which fills in the class's time limit. A class with one area shows a single time field.
3. Before you tap **Save**, check that every area's field has a time. In a scent work class, **Save** stays off for a **Qualified** result until every area has a time.
4. Choose the result and tap **Save**. On the **Score Confirmation** screen, check each area time and the total before **Confirm & Submit**. An area showing "--" was not recorded: tap **Cancel** and fix it.

### Fix a score you already saved

> **Watch before show day:** [How to fix a score (1 min 36 s)](https://youtu.be/p9M9B5H0MFs) The video needs a signal. Fixing a score at the ring does not.

Right after you save, tap **Correct** on the **Saved:** line to reopen the sheet with what you entered. Change it, then **Save** and **Confirm & Submit** again. The line goes once you open another dog.

---

## When the signal drops

> **Watch before show day:** [How to score with no signal (1 min 23 s)](https://youtu.be/ObID-sB29v4) The video needs a signal. Scoring at the ring does not.

Show venues often have weak signal. The app is built for it. Open your class while you still have a signal, before the first dog.

- Scoring and viewing the run order **keep working offline**.
- When the signal drops, a short message says you're offline, and that your changes are saved on this device and will be sent when you are back online.
- The sync label at the top reads **Offline**, then **Not sent yet** with a number beside it, while work on this device is waiting to be sent. This is normal at most venues. On a phone the label shrinks to an icon: the words are still there for a screen reader, so look for the icon rather than the words.
- After you save with no signal, the **Saved:** line at the top of the dog list ends with **on this device, not sent yet**.
- A chip at the top reads **Offline ready** once the show is saved on the device, and **Preparing offline copy…** until then. On a phone the **Offline ready** chip is hidden; on a tablet or larger screen it shows.
- Your work is saved on the device and **is sent automatically** when signal returns. You do not need to tap anything. A **Scores sent** message shows on the class's dog list when they go through, and **not sent yet** drops off the **Saved:** line. The **Not sent yet** label at the top of the dog list goes away once nothing is waiting.
- On the class list, **Offline copy: saved on this device** means the show is stored on your device. A class with scores waiting on this device shows **Offline Scoring** and a line such as **1 score not sent yet**, which means that score has not reached the secretary yet. The line goes away once the scores are sent. **Offline Scoring** can also be the class's own status, so it may stay.

**Scores not showing for the secretary after signal returns?** Reload the page once you have a solid connection. If entries are still missing, find the trial secretary.

---

## If something goes wrong

| What you see                              | What to do                                                                          |
| ----------------------------------------- | ----------------------------------------------------------------------------------- |
| You can't find your class                 | Check with the secretary — the class may not be published yet                       |
| The passcode doesn't work                 | Ask the secretary for the current code; they can regenerate it                      |
| Your scores aren't reaching the secretary | Check the sync label — it reads **Not sent yet** until the connection returns       |
| The timer reset itself                    | Start timing again, then tap **Save** — scores are saved by hand, not automatically |
| The app stops responding                  | Close the browser tab and reopen it. If it asks, type your passcode again           |

---

## Emails you'll get

Stewards get no email from myK9Show. A judge gets one after judging:

| Subject                                                            | When it comes                                                      | What to do                                                                                                                                                                                  |
| ------------------------------------------------------------------ | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _Prairie Spring Trials: your judge's record for Sat, Apr 11, 2027_ | The secretary sends it after you initial your results for that day | Choose Open your judge's record in the email to see your cover sheet, your classes and the scores. The link stops working on the date the email gives, so save or print a copy before then. |

If you have a myK9Show account, its sign-in and password emails are listed in [Emails you'll get](https://help.myk9show.com/guides/exhibitor-guide#emails-youll-get) in the Exhibitor Guide.

---

## Still need help?

More videos for judges and stewards: [myK9Show - Judges and Stewards](https://www.youtube.com/playlist?list=PLNz_qO-RIZtg).

Find the trial secretary at the show desk. They control access codes, the run order, and results.

---

## Screenshot Checklist

Shots from `docs/training/screenshot-shot-list.md`. Captured 2026-06-25 against staging unless the Status cell gives a later date.

| Shot ID                          | Section           | Description                    | Viewport | Status                          |
| -------------------------------- | ----------------- | ------------------------------ | -------- | ------------------------------- |
| J-01                             | Get into ringside | Passcode entry screen          | Mobile   | captured 2026-06-25             |
| J-02                             | Find your class   | Class list by trial            | Tablet   | captured 2026-10-28 (MYK9-1462) |
| J-03                             | See the run order | Entry list in run order        | Tablet   | captured 2026-06-25             |
| J-04                             | Score a dog       | Scoresheet — timer running     | Tablet   | captured 2026-11-03 (MYK9-1677) |
| J-05                             | Score a dog       | Q / NQ / Absent buttons        | Tablet   | captured 2026-11-03 (MYK9-1677) |
| J-06                             | Score a dog       | Entry list with a saved result | Tablet   | captured 2026-06-25             |
| `at-show-access-paths` (diagram) | Get into ringside | The two ways into ringside     | —        | drawn 2026-06-25                |
