# Secretary Guide

**Status:** `verified`
**Audience:** Trial secretaries
**Last verified:** 2026-11-04. The cards changed since 2026-10-21 were re-read label by label against the code on `main` (commit 084ea0e71), and the screenshots were retaken from the app built from it. The cards not touched were last checked label by label on 2026-10-03. Card 7 (the waitlist) was last walked in a real browser on 2026-10-12 (Nightly waitlist journey, run 38266836797): join from a full class, Offer Spot, the exhibitor's Claim by deadline and Decline, the automatic offer, a lapsed offer, and the one-time Mail-in dog needs an offer notice. Paying for an offer is not yet walked. The previous full browser walk was 2026-08-30. Screenshots retaken 2026-12-29 from an isolated test copy of `main` at `6c50f73c`; the draft label was removed the same day along with the other three guides (MYK9-27), without a non-author walkthrough.
**Verified by:** the secretary task walk (`docs/audits/2026-08-28-secretary-task-walk.md`), its 2026-08-29 verification pass, and the 2026-11-04 code check (MYK9-1605)

One card per job, in the order you'll do them. Each card tells you where to go, what to do, and what to watch for. If you only need one thing, jump to its card — they don't depend on each other.

> **Watch:** [Your whole show, in one place (2 min 58 s)](https://youtu.be/BsFynPKdU7o)

---

## Before you start

**Sign in** at the show's URL and you land on **Home**. It lists the shows you manage with entry counts and anything needing attention. **Go to show** opens a show. The left sidebar lists your show under **Home** on its own: a show running today, otherwise your next one. When you have more than one, **Pin** keeps up to two of them there; select the pin again to remove one.

![Home listing managed shows with a needs-attention summary](../screenshots/S-01.png)

Open a show and you get **one row of six tabs**. Everything in this guide lives on one of them:

| Tab                 | What it is                                                                                                                                                                                                                                                                                                                               |
| ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Show Desk**       | Your show home: one line that opens **Needs Attention**, the schedule by trial and day, and the selected class's panel with its status, timing, run order and actions. Called Overview before November 2026.                                                                                                                             |
| **Needs Attention** | Everything outstanding on the show in one list: what blocks the show first, then the rest, each with a button that opens where it is cleared. A small number next to the tab name says how many; it shows `3+` when some checks could not run and is hidden when nothing is waiting. A waitlist spot you can offer is answered here too. |
| **Entry Forms**     | One form per mail-in entry set or online checkout, with the dogs and classes they entered. Search and **Filter** find a form. **Show tools** in the top bar opens the lists (Pulls, Class changes, Waitlist and the rest).                                                                                                               |
| **Finish**          | What is left once the classes are done, in order: the **Finish the show** list with each judge's day to initial, **Send results to AKC** (or UKC, ASCA) and **Close the show**. Classes are posted and printed on **Show Desk**. Called Results before December 2026, and **Show Stats** needs a connection.                             |
| **Reports**         | Printing: labels, check-in sheets, score sheets, catalogs and registry reports.                                                                                                                                                                                                                                                          |
| **Details**         | The show's facts, read only: where it is, entry fees, the withdrawal policy, officials and judges. The **Premium List** card that publishes the premium list is here. **Edit show** changes anything.                                                                                                                                    |

**Show tools** in the top bar opens one panel where you search or pick a task. On a computer it is a bar that reads **Show tools** _search dogs, people, or pick a task_, and pressing Ctrl K (⌘K on a Mac) opens it too. On a phone it is the **Show tools** button with a magnifier, left of the bell. Type a dog, a person or a task to find it (try a plain word such as limit, fee, owe, run order or email everyone), or pick a task from the list. The list is the same on **Show Desk**, **Entry Forms**, **Finish**, **Reports** and **Details**, in the same order: **Entries and payments**, **Show day**, **Messages**, **Show setup**, **Printing and reports**, **Logistics** and **End of show**. Pages outside a show, such as **Home**, keep a button called **Actions**. In this guide, **Show tools → Add trial** means: open **Show tools**, then choose **Add trial**.

**Help**, the circled question mark in the top bar, answers questions about myK9Show and links to these guides; on a phone it is the icon alone. Your account menu, at the top right, switches between **Dark mode** and **Light mode**.

| Show day                                                                               | Logistics                                                    |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| **Check-in desk**: look up exhibitors, armbands and check-in status, and check dogs in | **Volunteers**: helper assignments and gaps                  |
| **Self check-in**: turn exhibitor self check-in on by show, trial or class             | **Lunch orders**: plan lunch for everyone working each day   |
| **Access codes**: judge and ringside codes                                             | **Judge supplies**: what each judge is handed, once per show |
|                                                                                        | **Tasks and notes**: show-specific reminders                 |
|                                                                                        | **Incident log**: record incidents while fresh               |

> **A tool you do not use can be switched off.** In **Edit show → Venue, rules & features**, the **This show uses…** switches hide **Self check-in**, **Access codes** and **Volunteers** from this menu. Nothing is deleted, and switching one back on brings the row back with its data. A new show starts with **Self check-in** and **Access codes** showing, and **Volunteers** hidden until you switch it on. See card 3.

### Your first show, if your club is new to myK9Show

**Your club is not on myK9Show yet?** On the myK9Show home page choose **Add your club**, sign in or create a free account (sign-up asks for no role), and fill in the form. Then choose **Add my club**. The club exists right away and you are its **Club Admin** and its **Show secretary**, so you can build a show and open the club's Payments tab the same day. The screen reads "Your club is waiting for myK9Show approval." Nothing is public until myK9Show approves the club, usually within a day. You are emailed when you ask and again when the club is approved or not.

**Your club is already on myK9Show?** Do not ask for it again. Ask its club admin to appoint you as a **Show secretary**: under **My Club → Members**, the **Add** menu has **Appoint show secretary**, and a person's row menu has **Appoint show secretary** too. Being a club member alone does not let you run the club's shows.

Your home page then shows **Get (your club's name)'s first show published**, a card that lists what is left and goes away after the club publishes its first show. Its button reads **Create your first show**, then **Continue your draft show** once a draft exists.

### Reading the schedule

Each class on **Show Desk** is one card: the start time, the class name with its status, the judge and entry count. **Click anywhere on a card** to open that class in the panel on the right. The pending link on the card (for example _3 pending_) opens those entries for review.

Once you use the paperwork tracking (print a sheet from the app, or record a judge's initials), each card also shows a row of small squares, one per checklist item (green done, grey not done, amber needs reprint, outlined unknown), over "N of 7 steps done". Until then the cards stay quiet: no "Not done", no "0 of 7". See card 14.

> **Changed, October 2026.** Setup and Show Day are now part of **Show Desk**: one view before,
> during and after the show. Show closeout is the last step of **Finish**, and adding entries
> (including late entries) is under **Show tools** in the top bar. Old bookmarks still work: they redirect to the
> matching place.

---

# Setting up

## 1 · Create a show, its trials, and its classes

> **Watch:** [Set up a show (1 min 18 s)](../videos/secretary-set-up-a-show.mp4) The steps of Add show, then Review & Publish Show.

> **Watch:** [How to create a show (2 min 11 s)](https://youtu.be/IAltmLZVG9A)

The wizard creates all three in one pass. From **Home**, choose **Actions → Add show** (**Actions** is in the top bar). It has seven steps: **Basics**, **Entries**, **Officials**, **Trials**, **Classes**, **Limits** and **Review**. **Next** moves on only when the step you are on is complete.

![Add Show wizard on its first step, showing the steps and the starred required fields](../screenshots/S-02.png)

1. **Basics.** **Clone from an existing show** appears at the top when you have an earlier show to copy: pick one to fill the form from it (dates are left blank). Otherwise fill in the name, organization (AKC/UKC/ASCA), host club, time zone, location and the show's start and end dates. The time zone is filled in for you, and so is the host club if you have only one. Change them if they are wrong: the time zone decides when entries close. When you finish typing the location, the pin is placed on the map. If it is not, check the street, city and ZIP, then try **Locate address**. If the map still cannot find the venue, click the map to place the pin yourself, or leave it: the address is saved as you typed it.
2. **Entries.** When entries open and close, the entry fees and how exhibitors can pay. **Premium style** shows the look your show will use, with **Change style** beside it. A new show starts in your club's last published style. **More options** holds the starting armband number.
3. **Officials.** Add your **Chair**. The **Secretary** is filled in as you. Change it if someone else is the secretary.
4. **⚠️ Also on Officials: add every judge** in the _Show Judges_ field. It looks optional. It is not — see the warning below.
5. **Trials.** One row per trial: date, time, and (for AKC) the event number, which you can leave blank until AKC assigns it. Trial 1 is already there for each day of the show.
6. **Classes.** Pick a template, then tick the classes each trial offers. Assign a judge per class. If only one of your judges is qualified for this show's classes, that judge is filled in on any class that has no judge yet.
7. **Limits (optional).** Set a daily entry limit for each judge, an entry limit for each trial, and an entry limit for each class in each trial, where a class is an element, level and section such as Container Novice A. Leave a trial or class box empty for no limit. A judge day left empty takes up to 125 entries (the show default, which you can change later in Edit show, under Entry limits). A full class closes only that class; a full judge day closes the rest of that judge's classes. This step also sets how entries are accepted (first received or random draw) and whether full classes take a waitlist, and its size. **Next** works with every box empty, and you can set or change limits later in **Edit show**, under Entry limits, or in Edit Trial and Edit class.
8. **Review.** Check the summary, then **Add Show**. The summary shows a **Before you can publish** list when something would stop the show from publishing. The show stays private until you publish it (card 2). When it is saved, the **Show Created!** screen shows the same list above its **Review & Publish Show** button.

> **Host club not listed?** Under **Host Club**, choose **Your club isn't listed? Add your club**. It opens the same form as the home page and brings you back to your draft with the new club chosen.

> **Adding your judges on Officials is still the smoothest path**, but no longer a trap: if you reach **Classes** without any, it offers a way back to add them.

> **Entries closing on the show's first day is allowed** — normal for day-of entry.

### Set the starting armband number

Armbands are handed out for you. The first dog whose entry is accepted gets the starting armband number, and each dog after it gets the next number up. If you set nothing, the first armband is 100.

- _While you create the show:_ on the **Entries** step, open **More options** and fill in **Starting Armband Number**.
- _After the show is saved:_ **Edit show → Fees**, under **Armband Settings**, fill in **Starting Armband Number**.
- It must be a whole number, 1 or higher.

Set it before you accept the first entry. The starting number only matters until the first armband is handed out. After that, a new dog gets one more than the highest number already given, so changing the starting number later renumbers no one. Close **Edit show** and open it again to check that the number stayed.

## 2 · Publish the show

On the show page, open the **status pill** under the show's name and choose **Publish show to exhibitors**. A message, "Show published. Exhibitors can now see it.", confirms it. Exhibitors can find and enter the show once it is published.

**Before you can publish.** Every draft show carries a list headed **Before you can publish**. It shows only what stands in the way. Most lines link to the place to fix them. A line that waits on someone else says who: myK9Show, Stripe or your club's admins. It is on the show's page, on the wizard's **Review** step and on **Show Created!**. Publish is refused until every line is gone, and the refusal names what is missing. The lines are:

| Line                                                                                           | What to do                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Your club is waiting for myK9Show approval.                                                    | Wait. The line says it is waiting on myK9Show, usually about a day.                                                                                          |
| Your club has not finished setting up payouts. / Stripe is reviewing your club's bank account. | A club admin connects the bank account under **Payments** (**Connect bank account**). Stripe may then take a day or two.                                     |
| Publish the premium list, or turn on "We publish our own premium list".                        | See the next paragraph.                                                                                                                                      |
| Set when entries open and close. / Entries have to open before they close.                     | Set the entry open and close dates in **Edit show**.                                                                                                         |
| Turn online entries on.                                                                        | Only an older draft saved with online entries off shows this. There is no switch for it any more: email [support@myk9show.com](mailto:support@myk9show.com). |

**If you are not a club admin.** You cannot connect the bank yourself. While the payouts line waits on a club admin, it says so, and it can name them and offer **Email them the link**. It opens an email draft addressed to them, with the link to the club's Payments tab in its body, for you to send. The admin follows that link; the button does not open the Payments tab for you. When the line reads "Stripe is reviewing your club's bank account.", there is nothing to send: wait for Stripe. If your treasurer is not an admin yet, a club admin adds them (see the [Club Admin Guide](https://help.myk9show.com/guides/club-admin-guide)).

**The premium list.** On the wizard's **Review** step, before the show is saved, the premium line has no link: there is no show to publish a premium for yet. Choose **Add Show**, then publish the premium from the saved show's **Details** tab. Once the show is saved, next to the status, a line in amber reads "premium list not posted" until you publish one. Choose it and you land on **Details**, on the **Premium List** card. **Generate & publish premium** builds the premium list from the show's details and publishes it. If your club shares its own premium list, switch on **We publish our own premium list** (in **Edit show → Premium**) and that reminder goes away. If you publish the premium list from myK9Show and its public landing page is not up yet, the same card then offers **Publish landing page**, and the line reads "landing page not yet published" until you do. If you add a trial or change the times after the premium is published, open **Edit show**, then **Premium**: under **Show Hours** and **Trial Information**, **Use the show's current details** rebuilds that one section from the show as saved (save any change to the show's name or location first). It appears only when the text differs and you are online, and your other edits stay as they are.

### See the show the way a stranger does

Every published show has its own page and its own link. To open it signed out, as an exhibitor who has never signed in would:

1. Open the show and look at **Details**. **Copy link** at the top copies the show's link. To send it by email or post it on Facebook, use **Share** on the **Public page** row under **Publishing and sharing**.
2. Open a private browser window (a private or incognito window), so you are not signed in, and paste the link.

You should see the dates, classes, fees and how to enter, and nothing that only you can see: no **Show Desk**, no **Entry Forms**, no **Show tools**. **View as exhibitor** at the top of **Details** shows you a close version while you stay signed in, but only a private window shows what a stranger gets.

_A practice show is not in search._ A show run by a practice (test or demo) club is labelled as a practice show. **Find Shows**, a club's page and search list it only for that club's members and staff, site admins and people who have entered it. Everyone else opens it from its link, which works and takes entries. Use the link to check a practice show.

## 3 · Edit a show, or reassign a judge

> **Watch:** [How to change a class's judge (1 min 22 s)](https://youtu.be/2Loklv39bVI)

- **Edit show:** choose the **Edit show** button beside the show's name, on any tab of the show. The edit panel opens over the page you are on, as one page with a list of its sections (a **Jump to section** picker on a phone): **Basic Info**, **Trials & dates**, **Officials**, **Judges**, **Fees**, **Entry limits**, **Venue, rules & features**, **Waitlist & draw** and **Premium**.
  - **Entry limits:** every limit for the show in one place: the whole show, each judge on each day, each trial and each class. Leave a box empty for no limit. A judge's day left empty uses the number for each judge, each day. Changing judge limits needs a connection.
  - **Trials & dates:** one **Edit trial** button for each trial, which opens that trial's own panel, and **Move all trials** when the show has two or more.
  - **Venue details** (vet, emergency line, hospitals, hotels, campgrounds, places to eat, directions): your club saves them once for each venue, and the premium prints them. A club admin can choose **Open venue details** under **Premium** in **Edit show**, which opens the club's page in a new tab. Regenerate the premium afterward. If you are not a club admin, the card names who is.
  - The show's premium style (the look of the show page, premium list, entry blank, confirmation screen and confirmation email): choose **Change style** beside the style on the **Premium List** card on **Details**, under **Premium** in **Edit show**, or at the top of the show preview. All eight styles are shown, each with your show page and premium list to look at first. The style saves as soon as you choose it, from any of those places, including **Edit show**: closing or cancelling the panel does not undo it. If the show is already published, exhibitors keep seeing the old style until you publish again, and you are asked whether to publish now or later. Saving a style needs a connection.
- There is one save: **Save Changes** at the bottom saves everything you changed on the page, switches included, and **Cancel** drops it all. A few actions act at once and keep their own button: adding a judge or a club waiver, **Change style**, generating or uploading a premium, **Move all trials**, and cancelling or refunding a show. If something cannot be saved, the panel stays open and says which part. A few settings depend on the entry dates or the location (day-of entries, the discount date, waitlist settings, the draw period and the map pin): when you change those dates or the location too, save them first, then change the setting.
- **Venue, rules & features** holds, in order:
  - **This show uses…** switches for the optional tools: **Exhibitor self check-in**, **Judges score on devices**, **Emailed before-trial packet**, **Volunteer tracking**. A club that never uses a tool can turn it off. A new show has self check-in, judges scoring on devices and the paper packet on, and volunteer tracking off, so switch on volunteer tracking if you want that row. **Exhibitor self check-in**, **Judges score on devices** and **Volunteer tracking** hide their row in **Show tools**. **Emailed before-trial packet** controls the packet myK9 emails the evening before each trial day, the reminder to print it, and the **Saved copy** section of the before-trial packet. (**We publish our own premium list**, which stops the premium list reminder, is at the top of **Premium**.) Nothing is deleted when you turn a tool off. **Exhibitor self check-in** needs a connection to change. In the week before the show, **Ready for show day** (see Getting ready for show day) may offer one quiet suggestion for a tool that is off, such as "Want judges to score on their phones?", with a **Turn it on** link to this section. The X beside it hides that suggestion on that device.
  - **Venue Map Pin**, **Venue Wi-Fi** (network name and password, printed on the armband labels) and the **Withdrawal Refund Policy** for this show. **Details** shows the address, Wi-Fi and withdrawal policy read only.

  ![Edit show at Venue, rules & features, with the This show uses switches](../screenshots/S-25.png)

- **Add a judge to the show:** open **Edit show**, then **Judges**. Judges already on the show are listed first, under **On this show**. Below them, search the judges qualified for the show's organization by name or judge number, and tick the one you want. Each judge on the show says how many classes they have, or **No classes assigned**, and **Assign judges to classes** opens the **Assign judges** panel (see **Assign judges to classes**, below). If you have changed something in Edit show and not saved it, it asks you to save first, then opens the panel. Closing the panel brings you back to **Judges** in Edit show. A judge with no qualification for that organization is not listed:
  - **Someone not in myK9Show yet,** on an AKC or UKC show: choose **Add a new judge**, fill in their first and last name, judge number and email, then **Add Judge**. That creates their record and qualification straight away.
  - **Someone already in myK9Show:** do not use **Add a new judge**, which would make a second record for them. Open them on **People** and find the **Judge Qualifications** card. Choose **Add Qualifications**, then **Add First Qualification** (or **Manage Qualifications**, then **Add Another Qualification**, if they already judge for another organization), fill in the qualification for this organization, then **Save Changes**. They are then listed under **Judges**. You can later change or remove only the qualifications you added yourself; for any other, ask myK9Show.

  Ticking a judge, or adding one, moves them up to **On this show**, but the judge is on the show only once you choose **Save Changes**. Closing the panel first asks whether to discard the change.

- **Add classes to a show that already exists:** on **Show Desk**, open the **⋯** menu on the trial's heading and choose **Add classes**. The wizard opens on the **Classes** step with the earlier steps locked, because you are only adding classes.
- **Add trial:** open the show, then **Show tools → Add trial** (**Show tools** is in the top bar).
- **Edit a trial or class:** on **Show Desk**, open the **⋯** menu on a trial's heading and choose **Edit Trial**. The same menu also has **Add classes**, **Trial report** (the registry's end-of-trial report, already set to that trial) and, on AKC shows, **High in Trial**. That trial's entries and money are on the **Entry Forms** and **Reports** tabs. For a class, click it, open the **⋯** button at the top right of the class and choose **Edit class**. To delete either one, see Delete a trial or class, below.
- **Change a class's judge, or several classes at once:** **Show tools → Edit multiple classes**. Each class gets a checkbox. Tick the classes, all in one trial, and a bar appears at the bottom with **Assign judge**, **Assign steward**, **Change status**, **Export** and **Delete**. **Assign judge** opens the **Assign judges** panel with those classes ticked. A class that has already started keeps its judge, and the button says how many of the ticked classes it will change, for example **Assign judge (1 of 2)**. **Done** returns you to the schedule.
- **Assign judges to classes:** the **Assign judges** panel lists the show's classes by trial, each with its judge or **No judge**; **No judge yet** shows only those without one. Tick classes, in any trials, pick a judge at the bottom, then press the button at the bottom, which says how many classes it will change. It saves straight away, without **Save Changes**. A class that has started cannot be ticked. The list shows the judges on this show, with what each one's day would then hold and how many over the limit; going over is allowed. **Add another judge** searches every qualified judge by name or number. **No judge (remove)** takes the judge off the ticked classes.
- **See the schedule by judge:** above the schedule on **Show Desk**, switch the grouping from Trial, the usual view, to Judge. Classes with no judge are first, under **Unassigned**. Each judge's card shows how many entries they have each day against the daily limit, **Full** at the limit, and how many are waiting, which opens that day's waitlist. Offline it shows the entry count with no limit. A warning marks two different classes with the same start time.
  - **Assign judges** on the **Unassigned** card opens the **Assign judges** panel on the classes with no judge.
  - On a judge's card, **⋯** has a choice to move their classes to another judge (the panel opens with all their classes that have not started ticked; untick any that stay) and **Print paperwork** for each trial, opened on that judge's packet.

> **Add another judge** offers every judge qualified for the show's organization. If the one you want isn't listed, they have no qualification for it yet: give them one as described under **Add a judge to the show**, then come back.

### Delete a trial or class

Both Delete buttons are inside the edit panel, at the bottom left.

- **Delete a trial:** on **Show Desk**, open the **⋯** menu on the trial's heading, choose **Edit Trial**, then **Delete trial**.
- **Delete a class:** on **Show Desk**, click the class, open the **⋯** button at the top right of the class, choose **Edit class**, then **Delete class**.
- **Delete several classes, such as ones nobody uses:** **Show tools → Edit multiple classes**, tick the classes (all in one trial), then **Delete** in the bar at the bottom.

A box then says what goes with it: a trial takes its classes and their entries, and a class takes its entries. Read it before you accept. When the delete finishes, a message with an **Undo** button shows for about 15 seconds. If you deleted the wrong thing, press it right away. Once the message has gone, ask myK9Show support to restore it.

- Delete is off when an entry is paid or scored. The box says what is in the way. When you delete several classes, leave every class with a paid or scored entry unticked. A paid entry still counts as paid after a withdrawal or pull until its refund is issued (online) or recorded (cash or check) on the Pulls list (card 8), so Delete stays off until then. A scored entry keeps Delete off.
- Deleting needs a connection.

---

# Taking entries

## 4 · Approve or accept online entries

> **Watch:** [Approve entries and set the run order (56 s)](../videos/secretary-approve-entries-and-run-order.mp4) It ends with the run order (card 11).

> **Watch:** [How to approve entries (1 min 23 s)](https://youtu.be/-12vFHQXjdA)

**Entry Forms.** The list opens on every form, one row per mail-in entry set or online checkout (an exhibitor who checked out twice online has two forms), with the forms that need you at the top: missing information first, then review, then payment, then the rest. The **Next action** column says what each one needs (**Resolve missing information**, **Review**, **Resolve payment**, or **View**).

![Entry Forms with the list on the left and the selected exhibitor's form on the right](../screenshots/S-07.png)

The toolbar is **Search** and **Filter**. Search finds an exhibitor, dog, handler, armband, confirmation number or class. **Filter** has three fields, each with a count: **Status** (**Needs review**, **Missing info**, **Payment due**), **Trial** and **Class**. Pick nothing and you see every form. The sentence under the toolbar says how many entries and forms you are looking at.

**Show tools** in the top bar holds the rest, and lists the same rows here as on every other tab of the show:

- **Entries and payments**: **Add entry**, **Entry forms**, **Unpaid entries**, **Waitlist**, **Pulls**, **Class changes** and **Registration number needed**. Each list opens on its own, with **Back to entry forms** to return. A count shows beside a list with something waiting, for example "3 entries", and the same count shows on **Show tools**.
- **Show day**: **Check-in desk**, **Self check-in**, **Access codes** and **Post results**.
- **Messages**: **Send a message** and **Messages**.
- **Show setup**: **Edit show**, **Add trial**, **Add classes**, **Edit multiple classes** and **Daily limits per judge**.
- **Printing and reports**: **Before-trial packet**, **Run order (check-in sheet)**, **Score sheets** and **More reports and labels**, which opens **Reports**.
- **Logistics**: the show logistics tools (card 16).
- **End of show**: **Close the show**, kept apart from the rest.

A few less used rows show only when you type their name in **Show tools**: **Email delivery status**, **Entry fees**, **Day-of entries**, **Club waivers**, **Ribbon counts**, **Results sheet**, **Armband labels** and **Financial report**. You can still star one for **My Tools**. Typing judge offers a way straight to the judges in **Edit show**, under **Judges**.

Click a form to open it. At the top is the exhibitor's name and a **⋯** menu beside it, with **Add entry for**, **Email exhibitor…** and **Add private note…** when the form allows them. Some forms from an online checkout have none of them; use **Show tools → Add entry** instead. **Email exhibitor…** also needs the dog's owner on record and your permission to message exhibitors.

- **Add entry for** the exhibitor opens the entry flow already on them (card 5).
- **Email exhibitor…** opens the message composer addressed to that one exhibitor, so you can write to them about this form.
- **Add private note…** keeps a note on the form. Only show officials can see it. The exhibitor never does.
- Under **All entries on this form**: **Accept all** and **Reject all**. They apply to every entry on the form. An item reads "2 of 3" when only some entries can change (already scored, say), and is greyed out when none can.

Under it, **To finish this form** lists only what is left, one card each, with the button that does it:

- **N entries need review**: the item lists those entries with their trial and class and says it covers this form only. Its **Accept** and **Reject** buttons say how many entries they act on, and act on exactly those. Accept gives the dog an armband number. The accepted form leaves the **Needs review** view and the next form on the list opens. A message, "Updated all N items", shows with **Undo**.
- **N entries are missing information**: get the missing detail from the exhibitor and correct it. **Change handler…** on the entry's menu changes the handler (or the jump height). The card stays until you click the entry's status and choose **Accept**.
- **still due** (for example "$180 paid, $90 still due"): **Record cash payment**, **Record check payment**, or the more options (**Record part payment**, **Paid in Full: Online**). A form that shows a balance with none of these buttons cannot record a payment here.
- **A dog has no armband**: **Assign**.
- **A dog needs a registration number**: **Add number**.
- **On a show day, N runs to check in**: the button reads Check in all, then the number of runs, then today (for example _Check in all 4 runs today_) (card 18).

When nothing is left it collapses to a green **All set.** line saying what was done.

## 5 · Add a mail-in entry

> **Watch:** [How to enter a dog for an exhibitor (2 min 28 s)](https://youtu.be/TIkYExmdvCA) A mail-in form, a phone call, or someone at the desk: the steps are the same.

1. Choose **Show tools → Add entry** (**Show tools** is in the top bar, on any page of the show). Or open the exhibitor's form on **Entry Forms** and choose **Add entry for** them from its **⋯** menu.
2. Pick the dog (or create it).
3. Choose classes.
4. Record payment.
5. Choose the button at the bottom that saves the entry. Its label names how the payment was recorded.
6. Read each class's outcome on the confirmation screen before you tell the exhibitor they have a spot.

There is one **Add entry** for every entry you key in: mailed, phoned, late or a walk-in, for a dog myK9Show knows or a new one. It works with and without internet (see card 6).

The handler is the dog's owner. The only handler question is when one owner has two dogs in the same class: it names the two dogs and the class and asks who handles the second one. Type a name or choose **Decide at the show**. For a paper form that names a different handler, choose **Change handler…** on the entry afterwards (on **Entry Forms**, or the dog's row on **Show Desk**).

The same flow enters your own dog: search for it like any other.

A mail-in entry you key in for someone else is saved already accepted, with an armband number, so it does not wait in **Needs review**.

**When a class is full, you choose.** Tick the class, then pick **Join the waitlist** or **Enter anyway, over the limit** under it. A waitlist place costs nothing until a spot is offered, so it is left out of the total. A full class that takes no waitlist can only be entered over the limit, and the row says so before you tick it. If a class fills while you are typing, the dog may go on its waitlist instead, so one class can place while another waitlists.

> This works **after entries close** — you're the trial secretary, so the deadline doesn't block you.

### Add an owner who may already be in myK9Show

If the owner is not on the list, choose **Add Person** and type their details. When you move on, myK9Show checks them against the people it already has. An owner with the same email, or the same name and street address, is treated as the same person. A phone number that matches adds weight too.

1. An amber card appears with a count of the possible duplicates. It shows the person already there: name, email, phone and address, with a **Possible match** tag and the reasons it matched, such as _same name_ and _same address_.
2. If it is the same person, choose **Use This Person**. You carry on with the existing owner, and no second record is made.
3. If it is a different person who happens to look alike (a parent and child at one address, say), choose **Add Person Anyway**.

Look at the address and phone on the card before you choose. If you add the same person twice, their dogs and entries are split across two records.

**Adding a dog that isn't in myK9Show yet.** Add Dog starts with the registration number, so you don't add the same dog twice:

1. Choose the registry (AKC, UKC or ASCA) and type the dog's registration number.
2. Choose **Find dog**.
3. If the dog is already in myK9Show, you see its name. Choose **Use existing dog** and carry on with that dog.
4. If it isn't, the rest of the registration opens. Fill it in, choose **Next: Essential**, then add the dog's name, sex, date of birth and owner.
5. If the number is missing or hard to read on the paper entry, choose **No registration number yet**. You add the dog's details without a number. At an AKC or UKC trial the entry is then held, except in a conformation puppy class; at an ASCA trial it is not (see below).

> **No registration number yet?** You can still enter the dog. As the trial secretary,
> the entry saves and takes its place in the class, so a mail-in with a missing or
> illegible number does not lose its spot.
>
> ASCA trials hold nothing. An ASCA dog can be entered, run, scored and placed with
> no registration number. It appears on all paperwork and at the ring like any other dog,
> and you do not need to chase a number: ASCA only needs one to track titles.
>
> AKC and UKC trials hold the entry, except in conformation puppy classes. Until the dog has a number for the trial's
> registry the entry is _held_: it still counts toward the class limit, but it is left
> off the catalog, the run sheet, the scoresheets and the before-trial packet.
>
> Held entries are listed in **Show tools → Registration number
> needed**, with a count. When the number arrives, choose **Add registration** on its row. The entry
> leaves the list and appears on paperwork from then on. If the exhibitor will not
> supply a number, choose **Pull / Withdraw** to open the entry and decide. Nothing is
> pulled or withdrawn for you, even on show day.
>
> A held dog also keeps its class from finishing, so no placements appear. The class
> on **Show Desk** names the dog above the entries: add its number from there, or mark
> it absent if it did not run. Marking it absent needs no number.
>
> At the ring, a held dog keeps its place in the run order but shows **Registration number needed** with the line
> _See the secretary_, and it cannot be scored until the number is added.
>
> At an AKC or UKC show, exhibitors entering their own dogs still need the number
> first, except for a conformation puppy class. At an ASCA show their dog does not need an ASCA number.
>
> **One exception:** conformation puppy classes. AKC allows a puppy to be entered while
> its registration is still processing, and those entries are never held.

> The payment reference you enter shows on the exhibitor's form in **Entry Forms**,
> so you can look a cheque number up later.

## 6 · Take a late or walk-in entry on show day

> **Watch:** [How to take a late or walk-in entry (1 min 27 s)](https://youtu.be/aEmrZWZI8Kk)

**Show tools → Add entry.** It is the same **Add entry** as card 5, before or after entries close and with or without internet. There is no late version to look for.

**With no internet**, the entry is saved on this device and uploads on its own when you are back online. That covers a new person, a new dog, the club's paper waivers and a cash or check payment. Three things are different:

- **A card cannot be taken.** The payment step says so. Record a check or cash, or save the entry as not paid yet and take the card from **Entry Forms** later.
- **There is no waitlist to join.** A class that looks full on this device says so, and ticking it enters the dog over the limit.
- **The money already on a form cannot be used** until you are back online.

**If the internet drops while an entry is being sent**, the page says the entry may already be saved. Keep the page open and save again once you are back online. The same entry is not added twice.

## 7 · Manage the waitlist

> **Watch:** [How to manage the waitlist (1 min 52 s)](https://youtu.be/Lq2SBubcHnE)

**Entry Forms → Waitlist**, the third button beside **Entry forms** and **Check-in desk**, or **Show tools → Waitlist**. The button shows for a show with a waitlist or a random draw, with the number of dogs waiting.

![The Waitlist view on Entry Forms: one queue per class, with How full below](../screenshots/S-10.png)

**Turn it on first.** A full class only queues people when wait lists are on for it. One switch covers the whole show: **Allow waitlists**. Click **Waitlist settings** at the bottom of this view: it opens Edit show at Waitlist & draw, where the switches are. You can also set it when you create the show, on the Limits step. It starts off, so a full class turns new entries away until you switch it on. Press Save at the bottom of the card to keep the change; "Saved" appears beside the button. Every class follows it.

To treat one class differently, click the class on the show home, then **Edit class**, and under **Entries and fee** flip **Allow waitlist** for that class (and set an **Entry limit**, or leave it blank for no class limit). The line under the switch says which applies: **Follows show: On** (or Off), or **Set for this class only**. **Use the show setting** hands the class back to the show switch. A class you set on its own keeps its setting when you change the show switch.

Whether open spots are offered automatically, how long an offer lasts, and the mail-in hold are under **Waitlist Settings** too. Judge limits are under **Entry limits** in Edit show.

**How full**, below the queues, lists each judge's day against its limit, then the whole show's total: **Whole show: no limit**, or the number of entries against it. An entry is one dog in one class. **Change limits** opens Edit show at Entry limits.

A trial can have its own limit too. Fill in its box under **Entry limits** in **Edit show**, or open **Edit Trial**, or fill in a box per trial on the setup Limits step. Blank means no limit. Once the trial has that many entries, every class in it acts like a full class: new entries join the waitlist if it is on, and you can still enter a dog anyway. The show, trial, class and judge limits all apply, and whichever fills first stops new entries.

1. Each class with dogs waiting has its own queue, headed by the class, the trial, how full it is, the judge and the date. Each row is a dog, with its place in line, its owner and the date it joined.
2. In **How full**, a day reads like _96 of 125_, and **Full** at or over its limit. It can read over the limit (for example _3 of 2_) when the limit was lowered after entries came in, or when you entered a dog anyway in a full class. Click a day to list only the dogs waiting in that judge's classes that day, with the day's own numbers (limit, entered, available) above them. **Show every class** goes back to the whole show, which is what the view lists until you pick a day.
3. When a spot opens, who offers it depends on **Offer open spots automatically** under **Waitlist Settings**. It is on for every show until you turn it off. Like every setting on the card, it is kept when you press **Save Changes**.
   - **On:** within 15 minutes the system offers the spot to the dog at the top of the queue (the order people joined), and you get a notification in the bell naming the dog and the class, with a **View** link back to this tab. It makes one offer per class at a time, and the system never adds a second offer to a class that already has one. You can still offer a spot yourself.
   - **A mail-in dog at the top is never offered automatically.** You get one bell notification, **Mail-in dog needs an offer**, naming the class and the dog, and the class waits for you: the dogs behind it are not offered in its place. Offer it yourself with **Offer spot**. The notice is sent once, not again at every check.
   - When the judge's day has no room for online entry but still holds spots for mail-ins, the first mail-in dog in line can take one, even with online dogs ahead of it. The online dogs keep their places. The line above the queue says the spot is held for mail-in entries, and **Offer spot** is offered for mail-in dogs only. With automatic offers on, you get the **Mail-in dog needs an offer** notification for that dog.
   - **Off:** nothing is offered for you. While both the class and the judge's day have room, a line above the queue names the next dog in line, and that dog's row has **Offer spot**. To offer another dog first, use **Offer spot to** in the **⋯** menu on its row. Both open a box where **Offer Spot** sends the offer.

   Either way the dog moves off the queue and the exhibitor gets an email, a push notification and an in-app message; your own offer's message carries a payment link, and an automatic one sends them to My Entries to pay. The spot is held for the offer window (48 hours unless you change it under **Waitlist Settings**) and counts as taken until it is paid or lapses. Once a trial's date has passed, nobody can offer its spots, you or the system.

4. **Offered (N)**, above the queue, lists every open offer: the dog, the class, when it was offered, **Pay by** with the deadline (or **No automatic deadline** for a mail-in dog), and where payment stands. **Withdraw offer** takes an offer back: the payment link stops working, the entry waiting for payment is cancelled, the dog leaves the wait list, and the exhibitor is told no payment is due.
5. **Remove from waitlist**, in the **⋯** menu on a dog's row, takes a waiting dog off the queue for good. The exhibitor is not told, so let them know yourself. It cannot be undone.

**What the exhibitor sees.** On My Shows, each dog's place in line sits in that show's row. An offer reads **Spot offered** with **Claim by** and the deadline in the trial's time zone. The buttons to review the price and pay, or to decline, sit near the top of My Shows, where it lists what needs the exhibitor's attention. A mail-in offer instead says the club is holding the spot until they pay the club directly. Declining ends the offer at once, and the spot goes to the next dog the same way a lapsed offer does. A declined entry leaves nothing for you to review; a lapsed one stays in review.

> **Capacity is enforced by the server, not just displayed.** Since 2026-07-12 an online entry that would put a class, a trial or a judge's day over its limit is refused or, where the class takes a wait list, queued. The numbers on the cards are a view of that limit. Only entering a dog anyway from **Add entry**, or lowering the limit after entries exist, can take a day past it. A class can also read **Full** for up to 30 minutes while an exhibitor pays for its last spots: those spots are held at checkout and open again if the payment is not finished.

> **When an offer lapses.** If an offer is not paid in time it lapses and no money is taken. With automatic offers on, the next dog in line is offered at the same 15-minute check and you are notified; with them off, the spot waits for you to offer it.

> **Needs a connection.** Offer Spot, Withdraw offer and Remove from waitlist need the internet; at the show without it, they read **Online only**.

### Run the random draw

For a show that accepts entries by random draw.

1. Open **Show tools → Random draw**. The Random draw card sits at the top of the Waitlist tab. Once the draw period has ended on a published show, **Needs Attention** also lists it first; before the draw time you announced it reads "Prepare for the random draw", and after that "Run the random draw".
2. Key in every mailed entry received during the draw period (section 5). They go into the draw with the online ones.
3. Check the list on the card. Remove a mailed entry that was keyed by mistake, then tick the box that says every entry received in the draw period is on the list.
4. Check the list carefully, then choose Run the draw and confirm. Dogs drawn in are offered their place, and the rest wait in drawn order as far as the waitlist size allows. The card keeps the time and seed of the draw.

The draw needs the internet.

## 8 · Handle pulls, withdrawals and refunds

> **Watch:** [How to handle a pull or a withdrawal (2 min 31 s)](https://youtu.be/6CsxLHkM_xo)

Three jobs look alike. Pick by the reason, because each one treats the money differently:

| Choose           | When                                                                           |
| ---------------- | ------------------------------------------------------------------------------ |
| **Pull**         | The dog is not competing, for any reason. No refund promise: the club decides. |
| **Withdraw…**    | Only for In-Season Dog or Judge Change. Refund per the premium.                |
| **Remove entry** | The entry was made by mistake. It removes that entry.                          |

Pull and Withdraw are never the same thing, and neither one refunds anyone by itself. A person at the club decides every refund.

- **One entry.** On the exhibitor's form, click the status beside the class (Pending, Accepted and so on). The menu has **Pull** and **Withdraw…**, each with its one-line help. **Pull** opens a box where the reason is optional, and the message that follows has **Undo** for a few seconds. **Withdraw…** asks for **In-Season Dog** or **Judge Change**; when the entry was paid online, **Refund entry payment** then opens, and nothing is refunded until you click **Issue refund**. If you cancel that box, you can decide later on the Pulls list. **Remove entry** is in the dots menu on that entry's card, with **Change handler…** and **Change class…** (on a show day it also has **Check in**). It asks you to confirm. There is no Delete entry in the edit panel any more.
- **All of one dog's entries.** Beside the dog's name on the form, the **⋯** menu offers "Pull Maple from all entries" and "Withdraw Maple…" (with the dog's own name). Each asks once, then does every entry of that dog on this form that can still change. The same exhibitor's other forms stay as they are. Entries that have already run or been moved are left as they are, and the box lists them. The Withdraw box shows the refund the premium suggests for each entry, and issues none.

**Show tools → Pulls** (the page heading reads _Pull Management_).

The list holds every pulled and withdrawn entry, plus entries paid online that were removed or did not show and still have a refund to decide. Each entry shows one of:

- **Issue refund** — opens _Refund entry payment_; its **Issue refund** button refunds the exhibitor's card through Stripe straight away (a toast confirms the amount refunded).
- **Deny refund** — records that you did not refund, per your published policy. No money moves. It asks why first; on a published show the owner and handler get an email with that reason. Until you record a decision, the darker button is only a suggestion.
- **Refund issued** — a label, not a button: this entry has already been refunded.
- **Refund denied** — a label: you recorded that this entry gets no refund.
- **No online payment** — nothing to refund through Stripe. A class paid by cash or check offers Record refund and No refund instead: give the money back by hand, then record it.

> Record a decision on every pulled entry as you go. Closeout counts pulls with no decision as a concern.

> Refunds the system queues on its own (an overfilled cart, a payment link, an abandoned cart) are different: since October 2026 they wait for a site administrator to approve them. A secretary's **Issue refund** is not queued — it refunds immediately.

## 9 · Email your exhibitors

> **Watch:** [How to email your exhibitors (1 min 37 s)](https://youtu.be/uyMa9jJRvGY)

**Message Center**: the bell icon in the header.

1. Open **Message Center** and choose **Compose**. The **Compose show message** panel opens. If **Show** reads **Select a show**, pick the show first. The message box always opens empty, so a stray tap on Send never sends canned text.
2. Under **Recipient**, choose **Everyone in show**, **A class**, or **Everyone checked in**. For **A class**, pick the class from the **Class** list, which shows each class's number of entries. When you open it from a show's pages, that show is already picked.
3. Optionally tap a ready-made message to start from (**Lunch ready**, **Ring paused**, **Results posted**, **Report to gate**, **Class delayed**), then edit the **Message**. Only **Everyone in show** also has a **Title**.
4. **Send push alert** starts on, for time-sensitive news. Turn it off to send quietly.
5. Switch on **Also send by email** to reach exhibitors who do not have the app open or push turned on. Before you send, a line says how many people will get the email and names anyone with no email address on file.
6. Choose the send button. It names who the tap reaches, for example _Send to everyone in the show_, or _Send to everyone in the show, email 42 people_ once the email count shows.

If an email fails, a note says so, links to **See Email delivery status**, and keeps your text.

The **Show messages** tab of Message Center lists the show's announcements and messages. Once it has some, a **Search messages** box and a sort (**Newest first**, **Oldest first**, **Priority**, **Unread first**) sit above it, and **Unread only** narrows it to what you have not read.

> **Registration number needed email.** An AKC or UKC entry saved for a dog with no registration number is held, except in a conformation puppy class. ASCA and puppy class entries are never held, so they are not on this list and need no email. To tell the exhibitor, open **Show tools → Registration number needed** and choose **Email exhibitor** on the row. The email names the dog, the show and the registry, says the entry is held, and explains how to add the number: on the dog in myK9Show, or by sending it to you. Read it, then **Send** or **Skip**; nothing goes out until you send it, and it goes in one step. If the send fails, myK9Show says so at once; press **Send reminder** on the row to try again. Once an email has been sent the button reads **Send reminder**. If the exhibitor has no email on file the row reads "No email on file. Contact by phone." and has no button. Once the number is added, no further emails go out, and a send started just after is stopped. This email is not part of the **Scheduled emails** batches: your club can turn it on or off there, but it is always sent from the list, one entry at a time.

## 10 · Payments

Payment status shows on every exhibitor's form in **Entry Forms**; **Filter → Status → Payment due** lists the ones still owing. A mail-in form with money owed has a **still due** card under **To finish this form** that says what is paid and what is still due, with **Record cash payment** and **Record check payment** buttons to record what you were handed. The dashboard, the **Entry Forms** list and the open form all show the same balance. An online-checkout form has no such buttons; its status follows Stripe.

> **The label tells you how it was paid, when the app knows.** An entry recorded as a cheque reads **Paid by check**, cash reads **Paid by cash**, and one you marked paid yourself reads **Paid, recorded by secretary**.
>
> **An entry that just says "Paid" means the channel was never recorded** — not that it came through Stripe. Older entries taken before the app captured a method read this way, so don't count a plain "Paid" as an online payment when you reconcile against your payout.

> **Paid in Full: Online** records no money. A cash or check payment recorded on that form afterwards is counted with only the money the form already holds (earlier cash, check or card payments), as if the online payment had not happened. If that does not cover what the form owes, the form reads **Payment Due**. If it does, the form reads paid by cash or check.
>
> If the exhibitor did pay online, open the form's payment menu (**Change**, beside the payment status) and choose **Paid in Full: Online…** again. The cash or check you recorded stays recorded on the form. If it was recorded by mistake, or you need to hand the money back, email [support@myk9show.com](mailto:support@myk9show.com) before you change anything else on the form.

---

# Getting ready for show day

## Check the show is ready

In the week before the show (from seven days out to the day before), **Show Desk** carries a **Ready for show day** list. Each line is green when done and links to the fix when it is not: show details, trials and classes complete, judges assigned to every class, premium published and current, show visible to exhibitors, entries reviewed, check-in sheets and score sheets printed (only once you have started tracking paperwork, see card 14), and this device ready to work offline. When every line passes it shrinks to "Everything is handled."

**Save an offline copy on the device you will use.** From 14 days before the show until its last day ends, opening the show with the internet on saves it to that device by itself: the show and your permissions, so it keeps working with no internet. Open it on the device you will use. If you want the copy earlier, press **Save for show day**, at the top of the show page beside the show's name. From three days before the show, a device with no copy shows an amber "Offline copy: not saved on this device" with that button. A copy saved days ago does not include changes made since, so open the show again with the internet on the night before. Once saved and nothing is waiting, the header reads just **Saved**; press it to see "Saved on this device" and when it was saved.

### The night before a show with no internet

Do these on the one laptop you will use at the show, with the internet still on.

1. Sign in and open the show. Wait until the header reads "Saved". If it shows **Save for show day** instead, press it.
2. Use an ordinary browser window, not a private one, and use the same browser and the same laptop all weekend. The copy lives in that browser. Your sign-in lasts seven days on the laptop, so you stay signed in on day two.
3. Open **Show Desk**, **Entry Forms**, the reports you expect to use, and **Add entry** once, so each has loaded.
4. Print what you can on paper before you leave: check-in sheets, score sheets, the catalog, the judge's schedule and armband labels.
5. Cash and check payments can be recorded with no internet, if you may record payments. Choose one while adding an entry (Cash received, Check received or Paid by a club or group), or use **Record cash payment**, **Record check payment** or **Record part payment** on an entry form. Either way it is saved on the laptop and goes up when you reconnect, so do not record it again. If one cannot be sent, its entry form says so. A card cannot be taken with no internet.
6. An entry can be taken at the table with **Add entry**. It waits on the laptop and goes up when you reconnect. If your show requires club waivers, open **Add entry** for the show once while online so the laptop has learned that. Then tick the paper waivers as usual: they are saved with the entry. If the laptop never learned it, the entry may save and then be refused when it goes up.
7. Expect these to wait for a connection: posting results to exhibitors, messages to exhibitors, and offering a waitlist spot.
8. At the end of each day, if the show header shows a button to save a copy of unsent work, press it and keep the file. When you reconnect, leave the laptop open until it reads "Saved".

## 11 · Set the run order

> **Watch:** [Show day: run order and check-in (1 min 28 s)](https://youtu.be/mKj5PIHfAmY)

**Show Desk → click the class → ⋯ (Actions) → Auto-sort run order.**

![Show Desk with a class selected: Status, Judge and Expected start under the class name, the ⋯ menu, and the entries in run order with a drag handle on each waiting dog](../screenshots/S-15.png)

Choose **Armband ↑**, **Armband ↓**, or **Random**. The order applies immediately and appears on check-in sheets and at ringside. The menu item appears once a class has two or more entries.

> You can also reach this from a class's page — **Set run order** takes you straight to that class on **Show Desk**.

To put one dog in a specific spot, drag it. In the class's entries list, each dog still waiting has a grip handle at the start of its row (**Drag … to change run order**); drag the row to the new spot, or focus the handle and use the keyboard. A dog that has run, or is in the ring, has no handle and keeps its place; other dogs move around it. **Undo** appears for a few seconds after any run-order change.

> Armband ↑, Armband ↓ and Random sort every dog that has not run again, so they replace anything you placed by hand. Place dogs last.

## 12 · Print check-in sheets

> **Watch:** [How to print check-in sheets and scoresheets (1 min 40 s)](https://youtu.be/oE4_EAOAz14)

**Reports → Run order (check-in sheet).** Scope it to a trial or a single class, then print. Columns are Gate, Order, Armband, Call Name, Breed, and Handler; sort by **Run Order** or **Armband #**. **Order** is the dog's position on the sheet (1, 2, 3 and so on), counted for each class.

![Reports page with Run order (check-in sheet) chosen and the trial, class and sort controls](../screenshots/S-12.png)

To have the class checklist track what you printed, print the class's sheets from **Show Desk** instead (card 14).

### Print the catalog

**Reports → Show Catalog.** Choose the whole show or one trial, pick how to sort it, then print. **Sort** offers **Armband #** (the default), **Handler Name** and **Breed**. The catalog lists every entry that is on paper, with its class and armband. Entries held for a missing registration number are left off until the number is added (card 5).

Print it after entries close and again if anything changes. A catalog printed early will not show a late entry.

### Print armband labels

**Reports → Armband Labels.** Labels are optional: skip this if your club does not use them. The page opens on a **Label setup** box with these choices, then you print:

- **Which labels.** Pick a **Day**, or one **Dog**, or leave both on _Every dog_. **Only labels added since the last print** prints the labels you have not printed yet, plus any label whose details changed since, such as a corrected armband or handler name. A late entry does not mean a whole new sheet, but count on a few extra labels if you fixed anything.
- **Label Size.** Pick the Avery label sheet you bought. Each choice shows how many labels fit on a sheet.
- **Select Armbands to Print.** Tick **Early Entries**, **Day of Show Entries**, or both. For one or two dogs, type their numbers into **Specific Armbands**, for example `101, 105-110`.
- **Include on Label.** Tick what to print on each label: **Dog's Call Name**, **Dog's Breed**, **Trial Date**, **Handler's Name**, **Show Access Code** and **Venue Wi-Fi** (the Wi-Fi line needs the show's Wi-Fi saved in **Edit show → Venue, rules & features**).
- _The label sheet picture._ If you are reusing a part-used sheet, tap the first unused label on the picture. The ones before it show as used and are skipped. A line under the picture says how many labels print and on how many pages.

Print a first page on plain paper and hold it against a label sheet. If the labels do not line up, open **Printer Calibration** and adjust **Top Offset**, **Left Offset** or **Row Pitch**. The change is saved in that browser only.

A single dog's label (a lost label, or a late entry) is quicker from **Show Desk → click the class → ⋯ → Print armband label** on the dog's row.

## 13 · Print scoresheets

> **Watch:** [How to print check-in sheets and scoresheets (1 min 40 s)](https://youtu.be/oE4_EAOAz14) Scoresheets are the second half.

**Reports → Score Sheet.** Each dog gets its own scoresheet, titled for the trial's registry. Pick a trial (or **All Trials**), a class (or **All Classes**), a **Sheet size** and a **Sort**, then **Print** or **Download PDF**. There are three sizes:

- **Full width (5 dogs)**: five dogs to a page.
- **Quarter sheet (4 dogs)**: four dogs to a page, to cut into quarters.
- **AKC half sheet (2 dogs)**: AKC's own score sheet form, two dogs to a page. It is offered when every trial you picked is an AKC Scent Work trial. To have it offline, use **Save for show day** first.

> Your registry may have its own named version — **UKC Nosework Trial Score Sheet**, **ASCA Scent Detection Score Sheet**. Pick the one matching the trial's registry.

**Judge setup cheat sheet.** For AKC and UKC shows, **Reports → More reports → UKC Judge Setup Cheat Sheet** (or **AKC Judge Setup Cheat Sheet**) prints the registry's search-area setup values to hand the judge: one table per element and level, with short quotes from the rulebook underneath. The UKC sheet includes a page for Handler Discrimination. It is static, so it prints even before anyone has entered.

## 14 · Track each class's paperwork

**Show Desk → click the class → Class checklist.** The checklist counts seven items ("x of 7 done"): Check-in sheet, Score sheets, Class started, Scoring complete, Preliminary results, Result labels, and Judge's initials collected (Judge signature collected for UKC and ASCA). The step bar shows them as six cards, because **Print paperwork** stands in for both the Check-in sheet and Score sheets steps and adds armband labels (it reads, for example, "2 of 3 printed"). Pressing it opens the print records below the bar, where each sheet has its own **Print**; the check-in sheet is listed there as **Run order (check-in sheet)**, the same name as on **Reports**. The squares on the class's schedule card mirror the checklist.

> **It stays out of the way until you use it.** A show that has never printed a sheet from the app, recorded a sheet as printed, or recorded a judge's sign-off shows no squares or counts on the schedule, no "Not confirmed printed", and no "Prepare" chips. The class's **Class checklist** sits collapsed in its panel: open it and it is all there. Print one sheet or record one sign-off and the whole checklist appears, for the show.

- Print items have **Print** (or **Reprint**). It opens a preview in a panel beside **Show Desk**, so you never leave the page. When the print window closes, the sheet is recorded as printed and the row reads **Printed 2:14 PM · Undo**. Cancelling the print window records it too, so tap **Undo** if nothing came out.
- To print the check-in and score sheets together, open the print records, tick the box beside each one and tap **Print selected**.
- An item that changed after printing reads **Needs reprint** (an amber square), for example score sheets after a class change.
- Once the class is complete, its scores show under the checklist, with the question "Do the scores match the judge's sheets?" and one button at the bottom of the screen. **Post and print results** posts the scores and then opens the Preliminary results sheet to print. If the post does not go through, nothing prints. Once posted, the button reads **Print results** and prints again without posting. The class's entries stay one tap away under **Entries and run order**.
- The judge's sign-off is status only on **Show Desk**: it is recorded on **Finish**, once for the judge's day (card 23).
- Items can be done in any order; nothing blocks anything else.

## 15 · Ringside access codes

> **Watch:** [Give judges and stewards their access codes (1 min 34 s)](https://youtu.be/EUay7yOlSm4)

**Show tools → Access codes.** Separate codes for Admin, Steward, and Exhibitor, and one code for each judge, listed under the judge's name. A judge's code opens only that judge's classes at ringside; the Admin and Steward codes open every class. A judge's code is also printed on their page of **Reports → More reports → Judge Supply Checklists**. **Print code sheet** puts every judge code and the Admin and Steward codes on one page, with the time it was printed; keep it private, and print a new one after you replace a code. You can also copy a code, copy a share link, print the exhibitor slip, or generate new codes if one gets out. Generating new codes replaces every code, the judges' too. To replace just one judge's code, use **New code** on that judge's row; every other code stays the same. **Show QR code** on a judge's row puts a QR code on your screen: whoever scans it can score that judge's classes, with nothing to type.

## 16 · Volunteers, lunch orders, and the paper fallback

All under **Show tools → Logistics**:

- **Volunteers**: add volunteers and assign them to per-class slots grouped by trial.
- **Lunch orders**: one list for each show day, for anyone working it. That day's judges, officials and volunteers are on the list already. **Add person** opens a name and role, and **Add to list** adds them. Give each person a lunch order and a dietary note, then press **Save** on that row. Closing the panel with unsaved rows asks first.
- **Judge supplies**: every judge at the show, once, with the trials they judge. Open a judge to set what they are handed. The list applies to every trial that judge is on, so a judge on two trials is set up once. **Reports → More reports → Judge Supply Checklists** prints them.
- **Hospitality plan**: **Reports → More reports → Hospitality plan** prints the headcount by role for each show day, with the lunch orders and dietary notes. Print it before the show, once volunteers and lunch orders are in, and hand it to whoever runs hospitality.
- **Tasks and notes**: reminders for this show.
- **Before-trial packet**: each judge's cover sheet, check-in sheets and score sheets for one trial, to print for the trial box. A judge's cover sheet also carries their code and a QR code that opens their classes on a phone, so keep the packets with you until you hand them out, and print a judge's packet again after you replace their code. The emailed saved copy has no codes. Open it from **Show tools → Before-trial packet**, from **Reports → Before-trial packet**, or from the **⋮** menu on a trial's heading. While **Emailed before-trial packet** is on (card 3), it has a **Saved copy** section, which saves a trial day's packet as a PDF, emails it to the show's managers, lists the copies sent and marks one printed, in case devices or the internet fail on the day.

Volunteers only shows here while its **This show uses…** switch is on (card 3; **Volunteer tracking**). It starts off on a new show.

---

# Show day

## 17 · Run a class: status, start time, delays

> **Watch:** [How to run a class (1 min 9 s)](https://youtu.be/EhwcGfYF93s)

On **Show Desk**, click the class, open the **⋯** button at the top right of the class, then choose **Edit class**. The **Show day** card at the top of the panel holds the settings. Like everything else in the panel (except the time limit, below), a change there is kept only when you press **Save changes**; **Cancel** asks "Discard changes?" before it throws them away:

- **Status** — Not started, In progress, Complete, or Cancelled. Press it to choose. Marking a class complete with scores still unentered, or cancelling it, asks you to confirm when you press **Save changes**.
- **Expected start** — press the time (or Set a time) to give a revised start when a class runs late or early, then press the check mark (**Use this expected start**).
- **Ring** — where the class runs, for example Ring 2 or Gym.
- **Judge** — who is judging the class.
- Time limit — View or change opens the class's time limit. That window saves on its own: a time you save there is kept at once, even if you then cancel the panel.
- **How this class is scored** — **On paper** or **On a phone**. When its judge has other classes still to run, tick the box under the two buttons to score all of them the same way. The line under the box says how they are scored now.
- **Stewards** — the class's ring jobs from the volunteer list.

To post where a class runs, type it in **Ring**, for example Ring 2 or Gym. In Edit class from the trial's class list, **Ring** is below **Judge** and **Status**; in the full class settings it is on the **Timing** tab. The judge sees it on their class list once you save. Empty the box to take it down.

Press **Save changes** to keep any of these, and an entry limit or wait list change, together.
The actual start and finish times are on the class checklist: press **Class started** to correct the start.

The **⋯** button at the top right of the class opens **Actions for** that class: **Edit class**, **Score this class** (opens paper scoring for the class) and **Auto-sort run order**, plus **Announce a delay** when the class is running late.

**Announce a delay** appears before a class starts when it is running late; it opens the delay message already filled in with the class and the minutes.

## 18 · Check dogs in

> **Watch:** [Show-day check-in to results (1 min 14 s)](../videos/secretary-check-in-to-results.mp4) It runs on to scoring a class and posting results.

> **Watch:** [Show day: run order and check-in (1 min 28 s)](https://youtu.be/mKj5PIHfAmY) Check-in is the second half.

The **Check-in desk** is the one list of exhibitors, with armband, class, time and check-in state for every dog:

- Open it from **Show tools → Check-in desk**, on any tab of the show. On **Needs Attention**, the "Check in N entries" item opens it already filtered to **Not checked in**.
- An exhibitor who still owes money shows **Owes $…** with the amount, so you can collect it at the desk. A form someone else placed names who owes it.
- The search box is ready when it opens. Type a name, a dog or an armband. **All exhibitors** and **Not checked in** switch the list.
- Each dog's card on the desk is one dog with one armband. The check-in button on a card names the runs it covers (for example _Check in 3 runs today_) and checks in every run on that card that is ready today, not just one class. A line then says who was checked in and how many dogs are still waiting. A dog with a different armband for another trial the same day has a second card, and that card needs its own check-in button. **Check in all** appears on an exhibitor with two or more cards waiting (it shows how many, for example _Check in all 3 dogs_) and checks in everything of theirs that is ready. An exhibitor with one card waiting has only that card's button.
- Check in is offered only on the trial's own day, for an accepted entry that is not in yet. Other rows say why (for example **Not today**). A dog already at the gate or in the ring shows its ringside status, such as **At Gate** or **In Ring**, and has no **Check in** button.

![Check-in desk listing each exhibitor with their dogs, armbands and classes](../screenshots/S-24.png)

On a show day you can also check in from an exhibitor's form on **Entry Forms**. **To finish this form** gets a "N runs to check in" card with a button that reads Check in all, the number of runs and today, and each entry's **⋯** menu has **Check in**.

For one class, **Show Desk → click the class** lists its entries in the panel on the right, with a check-in status on every dog's row.

### Mark a dog absent, or pull it, at check-in

A dog that has not come by the time its class runs is either **absent** or **pulled**. Pick by what you want on the record.

| Choose            | When                                                                                         | What it does                                                                                                                         |
| ----------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Mark absent**   | The dog was entered and is expected, but did not show up for its run.                        | Records the result **Absent** for the dog in that class, as the judge would. It is one tap and has no question to answer.            |
| **Pull** (Pulled) | The dog is not competing, for any reason: lame, handler left, or the owner called to say so. | The judge skips the dog and the entry is marked pulled. Any refund is decided later by a person (card 8). Nothing refunds by itself. |

_To mark a dog absent:_ **Show Desk → click the class**, find the dog's row, open its **⋯** menu and choose **Mark absent**. A message says the dog was marked absent in that class, with **Undo**. **Undo** stays for about eight seconds. **Mark absent** is offered only to the trial secretary, only for a dog that can still run, and only until the class is complete. If the dog already has a score, it is not offered. To change an Absent after **Undo** has gone, use **⋯ → Edit result** on the same row.

_To pull a dog:_ on the dog's row, press the dog's check-in status (the button that reads, for example, **Not checked in**). Choose **Pulled** in the list. A box asks you to confirm the Pull, with an optional reason. Choose **Pull** to confirm. The message that follows has **Undo**, and a pulled dog can be put back from its row while nothing has been refunded. The same Pull is on the **Check-in desk** and on the exhibitor's form (card 8).

Neither one refunds the exhibitor by itself. An entry paid online for a dog that did not run waits for your refund decision on **Show tools → Pulls** (card 8).

**Show tools → Self check-in** lets exhibitors check themselves in, by show, trial or class.

**Show tools → Send a message** opens the composer with this show's exhibitors already chosen, to write to all of them. **Show tools → Messages** lists what was sent and the replies.

Type **email delivery** in **Show tools** and choose **Email delivery status**. It opens this show's delivery list: the receipts and other emails sent to its exhibitors, each with its delivery status. Look here when an exhibitor says a receipt never came. The same list is linked at the bottom of **Details**.

## 19 · Change a dog's class

> **Watch:** [How to change a dog's class (1 min 29 s)](https://youtu.be/40USxxUrKqw)

There are two doors to the same action, and either one works until the dog has run:

- **Show Desk → click the class**, then open the **⋯** menu at the end of that dog's row in the entries table and choose **Change class**.
- On **Entry Forms**, open the exhibitor's form and use **Change class…** in the **⋯** menu on that dog's entry.

Choose the target class; the reason is optional. The list holds every class in the show that has not finished or been cancelled and that the dog is not already entered in, on either day and at any level. A class known to be full shows **Full** and cannot be chosen; if the move would still overfill a class, saving refuses it. On the class panel, the menu of a dog that cannot move now (a pending entry, for one) has no change-class item: accept the entry first. On **Entry Forms**, **Change class…** is always in the menu, greyed with the reason when the dog cannot move now. Changing a dog's class, handler or judge also works with no internet and is sent when you reconnect. Until then the dog does not appear in its new class for scoring or check-in, so write the change on the paper sheets.

> The original entry stays on the books as _moved_ and keeps its fee; the new entry is created at no extra charge. A class change never charges or refunds anyone: if the two classes' fees differ, settle it with the exhibitor yourself.

The message after the change has **Undo** for a few seconds. Later, open the dog's row in the new class and choose **Change class** again: when the move can still be reversed, the box offers **Move back to** the original class, which restores the original entry and removes the new one.

> An exhibitor can also _request_ a move-up before the show. Those arrive in **Show tools → Class changes** for you to approve, deny, or waitlist.

## 20 · Enter results from paper scoresheets

> **Watch:** [Enter results from paper scoresheets (1 min 17 s)](https://youtu.be/3M2ynjKE_pI)

**Show Desk → click the class → ⋯ → Score this class.** The first dog not yet scored is already selected, which is not the first dog when you come back to a class part way through. Check that the armband on screen matches the sheet in your hand before you save.

Per dog, record the result (Q, NQ, ABS, EX or DQ), the search time, and any faults, then press **Save & Next** for the next dog.

- Search time is digit-masked: type `4520` and it shows as 0:45.20.
- A time is asked for on a Q only while **Record time for: Q only** is chosen (the default). Choose **All runs** to record a time for every result.
- **NQ** needs a reason before it can be saved.
- **ABS** saves as soon as you press it, but only while **Record time for: Q only** and **Pre-fill: None** are both chosen. With any other setting, press **Save & Next** as for any other result.

> Placements are calculated for you once every dog in the class is scored. You don't enter them.

## 21 · Log an incident

**Show tools → Incident log.** Record what happened while the details are fresh. Closeout reads the log and lists reportable incidents as a concern.

## 22 · Print the results sheet

**Show Desk → click the class**: once its results are posted, **Print results** prints the results sheet again, and the class checklist's **Result labels** step prints the labels (card 14 and card 23). To print one on its own, use **Reports → Results Sheet**. Element, level, trial, date, and judge, with each dog's result and placement.

---

# After the show

## 23 · Post results to exhibitors

> **Watch:** [How to post results to exhibitors (1 min 26 s)](https://youtu.be/54jdeJxkvvI)

**Show Desk → click the class.** A class is posted where it was run. Once every dog is scored and the class is marked complete, its scores show in the panel with the question "Do the scores match the judge's sheets?":

1. **Record coin flip** appears only when dogs finished tied for a ribbon. Flip, say who won, then check the scores. With no tie, the class skips this step.
2. Look the scores over and fix anything that is off, then choose **Post and print results**. That saves your check, makes the scores visible to exhibitors and opens the results sheet to print. If the post does not go through, nothing prints. Exhibitors see the scores marked **preliminary** until the judge initials (step 4). If scores change after posting, the button reads **Confirm scores**.
3. Print the result labels from the class checklist (card 14). Printing records itself when the print window closes; **Undo** takes it back.
4. **Finish**, then the judge's day. Record the judge's initials (a signature for UKC and ASCA) on the judge's row. There is one row per judge per day, because the judge initials once for the whole day, not once per class. Judge initials sit beside the **Finish the show** list on a wide screen (below the next step on a phone), grouped by day: each day reads **Not started**, **Judging**, how many are ready, or **Complete**, and a day with initials due or scores opens by itself. While the judge is still judging, the row says how many classes are done and offers **Print results so far** once a dog is scored. Once their last class of the day is finished it offers **Print for initials**: print it, have the judge initial it, then choose **Record initials** (**Record signature** for UKC and ASCA). It records only the classes marked complete. Press the status under the judge's name to see the classes. If one reads **Mark complete first**, mark it complete on **Show Desk** before you record, or it stays unsigned. Once recorded, email the judge their scores from **Email judges their scores** on the same tab.

A line on the **Finish the show** list that counts classes, such as the classes still to post, opens **Show Desk** with just those classes listed. **Show all classes** under the schedule brings the rest back. The next thing to do sits at the top of the Finish tab with one filled button, such as Review entries, and is not listed again below. Dogs still to be scored are listed but never put at the top before the last show day. Under **Wrap up**, **After-show packet** opens the packet to print; with several trials it asks which trial first. Before the first dog is scored the tab reads **Nothing to finish yet**, with anything already waiting. Once the show is closed it reads **Show closed**, with when it closed, anything still open, **Submission records** and **Reopen show**. **Show Stats**, beside the **Finish the show** heading, shows the show's numbers once a dog has a score.

A posted class also shows **Hide results**. It takes the class back out of exhibitors' view until you post it again, and it needs a connection. Someone who already has the results open keeps seeing them until they restart the app.

Exhibitors see no qualification, time, faults or placement for a class until you post it. There is no setting for this; every show works the same way.

To keep a whole show's results private, turn on **Keep this show's results private** in **Edit show → Venue, rules & features → This show uses…**. Only each exhibitor (for their own dogs) and show staff then see results. Reports are unchanged.

> If results are not appearing for exhibitors, check that the class is posted.

> Closeout expects every class posted, so finish this before card 26.

## 24 · Submit results to the registry

**Finish → Send results to AKC (or UKC, or ASCA).** It is a row under Wrap up in the **Finish the show** list, beside **Close the show**. What you see here depends on the registry.

![Submit Results with Send to AKC, Download draft XML and Mark as submitted](../screenshots/S-22.png)

**If the registry accepts electronic submission (AKC):**

1. Check **Closeout guidance** for anything outstanding — most often entries missing a registration number.
2. **Send to AKC** emails the results file for you. This is the normal path.
3. If you already filed through AKC's portal, use **Mark as submitted** instead — that only records it here.

**Download XML** gives you the file itself if you want a copy or need to file it another way.

> **If Send to AKC is greyed out**, the preflight found blocking problems — usually missing registration numbers, or an AKC event number that is missing or used by two trials (fix it with **Edit Trial**). It stays disabled until they're fixed, and the download is labelled **Download draft XML** while that's true, so you can see the draft without being able to file it.

**If the registry files manually (UKC, ASCA):** there is no Send action and no XML download. Submit through the registry's own process, then use **Mark as submitted** to log it here. **AKC Downloadable Forms** links registry paperwork where it applies.

> **Mark as submitted records _your_ action** — it does not confirm the registry received anything. Keep their acknowledgement as your proof.

## 25 · Registry reports

**Reports**, filtered to your registry. The reports your registry needs after the show are in the main list, under **Results** and **After the show**, and the Financial Report is under **Financials**. Optional reports and blank forms are under **More reports**. The main ones:

| Registry | Reports                                                                                                                                                                |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All      | Steward's Report · Financial Report                                                                                                                                    |
| AKC      | AKC Trial Secretary Report · AKC Trial Secretary Certification · AKC Trial Chairman Report · AKC Judge's Report · AKC Judge's Certification Report · AKC High in Trial |
| ASCA     | ASCA Scent Detection Trial Report · Trial Roster · Gross Receipts Report · Post-Event Evaluation                                                                       |
| UKC      | UKC Nosework Trial Report · UKC Nosework Judges Book: Element Trial · UKC Nosework Judges Book: Handler Discrimination                                                 |

Each renders the registry's own instructions and layout.

### Read the Financial Report

**Reports → Financial Report** (it is listed under **Financials**, and it covers the whole show). It tells you what was charged, what came in, what went back out and what is still owed. Print it after you have counted your own money, so you can compare the two.

It has these parts:

1. _The summary table._ One row for the show: **Entries**, **Gross Fees**, **Discounts**, **Free entries**, **Collected**, **Refunded**, **Outstanding** and **Net Retained**. When a pulled or withdrawn dog's refund is still to decide, **Refunds waiting for a decision** appears beside **Net Retained**. It is what was paid for those classes, it is still counted in Net Retained, and it is not a promise to refund that amount.
2. **Fees by trial**, when the show has more than one trial: entries, gross fees, discounts and free entries for each. Money collected and refunded is kept per entry form, so it is not split by trial.
3. **Payment Method Breakdown.** One row for each way people paid, with the number of entry forms and the net amount. Net means collected less refunded.
4. _Each entry form, with its dogs._ Every dog's line shows its trial, class, status, gross fee and any discount. A line with a refund to decide says whether the dog was pulled or withdrawn, and why it was withdrawn. Under the form is one line: _Collected · Refunded · Outstanding · Net_, then the ways that form paid, for example Cash or Online with the amount of each.

**Export CSV**, beside **Print**, downloads the same dog lines as a spreadsheet, with a **Trial** column. You choose the columns.

The methods are:

| Row                                             | What it holds                                                                                                           |
| ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| **Cash** and **Check**                          | What you recorded at the desk or on a mail-in form.                                                                     |
| **Online**                                      | Every card payment taken through myK9Show, net of any card refund. Card payments are listed as **Online**, not as card. |
| **Refunded in Stripe, not matched to an entry** | A refund made in Stripe that myK9Show cannot tie to an entry form. It still counts in the totals.                       |
| **Not recorded by method**                      | Money recorded with no way of paying. Open the form and record the method.                                              |
| **Marked paid online (amount not recorded)**    | A form marked paid online with no amount on file. No number is made up for it.                                          |

To check your count, set your cash box against **Cash**, your cheques against **Check**, and your card receipts against **Online**. A difference can mean a payment or refund was recorded on a different form than you expected: open the form lines above to find it. Stripe's own service fees are not entry money, so they are not in these totals. When the report cannot read the money, it says so and prints no totals at all. It never prints $0 for money it could not read.

### Reports to keep or post after a show

On **Reports**, the **Results** and **After the show** groups list the reports you will reach for once classes are scored. Which of them you keep, post or send is up to your club and your registry. These are the usual ones:

- **Results Sheet** and **Result Catalog**: the results, to post at the show or send to exhibitors (cards 22 and 23).
- **High in Trial**, if your registry has one (card 27).
- _Your registry's own trial reports_, from the table above, for your registry. Card 24 covers sending results to the registry.
- **Financial Report**: for your club's own records.

Print or download each one as you finish it, before you close the show (card 26). If a report you expect is missing from the list, write down which one, so it can be added.

## 26 · Close out the show

> **Watch:** [How to close out the show (1 min 43 s)](https://youtu.be/U6u8_aCIte0)

**Finish → Close the show.**

1. Read **Before you close the show**: **Entries**, **Entries made during the show**, **Payments received**, **Not running** (pulled, withdrawn, removed or absent), **Refund review** (paid entries waiting for a refund decision) and **Incidents** (the incident log, with how many are reportable). Check the cash box against the payments.
2. Choose **Close the show**, then confirm it in the dialog. The page then says the show is closed and marked completed.

> If something is still open, the dialog lists it and its button reads **Close anyway**. That's your decision to make, but read the list first. It names, for example, unscored classes, results not posted or printed, no results submission recorded, refund decisions not made, money still owed, or reportable incidents.

> **The show stays open until you do this.** Reading the summary is not closing the show.

If you closed the show too early, the page reads Show closed. Choose **Reopen show** and answer "Why are you reopening it?"; your reason is kept with your name and the time. On a closed show you can still score, correct scores, check dogs in, pull, withdraw and reject entries. Accepting an entry, adding an entry, putting an entry back to Pending and approving a class change each ask you to reopen the show first.

## 27 · High in Trial

**Reports → AKC High in Trial**, then narrow it to a trial. AKC trials only.

The report works out who is eligible and ranks them for you. One section per difficulty level, showing the elements counted, each team's faults and time per element, and the totals they were ranked on.

> **A level only gets a High in Trial if the trial ran more than one element at it** (Container, Interior, Exterior, Buried). A level running a single element is listed as excluded rather than left out silently.

> **Eligibility is all-or-nothing.** A team must have entered _every_ element offered at its level and qualified in each. Handler Discrimination never counts, even when you offer it.

> **A tie is shown as a tie.** If two teams match on both faults and time, the report says so and tells you a coin flip decides it. It will not pick a winner for you — record the outcome by hand.

> **Wait for PROVISIONAL to clear.** While any entry at that level has no result, the level is labelled provisional and the standing can still change. Don't hand out the trophy until it's gone.

> Per-class placements (1–4) are calculated separately and automatically — see card 20.

> **High Combined Division appears in the same report** when a trial offers High in Trial and Handler Discrimination. Each HCD level counts its available odor classes plus Handler Discrimination, even when fewer odor elements run at that level. A team must qualify in every available odor element plus Handler Discrimination at that same level. Totals include all of those runs, ranked by fewest faults then fastest time; exact ties need a coin flip recorded by hand. PROVISIONAL means results or ranking numbers are still missing. If no team qualifies in every required class, there is no HCD award (AKC Chapter 6 §§9–10).

---

## Emails you'll get

Every email comes from myK9Show. The subjects below use an example show, Prairie Spring Trials. Sign-in, sign-up and password emails are the same for everyone: see [Emails you'll get](https://help.myk9show.com/guides/exhibitor-guide#emails-youll-get) in the Exhibitor Guide.

| Subject                                                                                                                                        | When it comes                                                                                                                                                                               | What to do                                                                                                      |
| ---------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| _Entry received - Prairie Spring Trials_ (a copy)                                                                                              | An exhibitor sent entries to pay by check or cash, or you keyed in a mail-in entry. The exhibitor's receipt is copied to you.                                                               | Review the entry (card 4). Card payments are not copied to you.                                                 |
| _A message from Jordan Ellis, Prairie Spring Trials_ (a copy)                                                                                  | You chose **Email Exhibitor** on an entry. The exhibitor's email is copied to you.                                                                                                          | Nothing to do. It is your record of what you sent.                                                              |
| _Print for the trial box — Prairie Spring Trials before-trial packet (Sat, Apr 11, 2027)_                                                      | The evening before each trial day, or when you choose **Save and email a copy**. Sent to the show's secretaries and the club's admins while **Emailed before-trial packet** is on (card 3). | Open the packet from the email and print it for the trial box. See card 16.                                     |
| _Tonight: print the Prairie Spring Trials packet for Sat, Apr 11, 2027_ or _Today: print the Prairie Spring Trials packet (Sat, Apr 11, 2027)_ | Nobody has marked that day's packet printed yet                                                                                                                                             | Print it, then mark it printed in the before-trial packet. Once one copy is marked printed, the reminders stop. |
| _Prairie Spring Trials: AKC results are due_ followed by the day                                                                               | Up to two days before the registry's deadline for results, if the show is not marked submitted                                                                                              | Choose Open the Finish the show list in the email, then submit (card 24).                                       |
| _Electronic Results —_ followed by the file name (a copy)                                                                                      | You chose **Send to AKC**. The registry gets the file, and you get a copy. Replies from the registry come to you.                                                                           | Keep it as your record of what was sent. It does not confirm the registry accepted it (card 24).                |
| _Support update:_ followed by your request's subject                                                                                           | Someone answered your support request                                                                                                                                                       | Choose Open ticket in the email to read the answer and reply.                                                   |

### Emails you send to exhibitors

Your messages (card 9), entry decisions (card 4), the registration number needed email (card 9) and the waitlist offers (card 7) each reach the exhibitor as an email. The [Exhibitor Guide](https://help.myk9show.com/guides/exhibitor-guide#emails-youll-get) lists what exhibitors receive. Some emails go out without you pressing anything, such as a judge change, a change to an entry, a cancelled show and results being ready. Your club can turn the optional ones off under **Scheduled emails**.

### Email judges their scores

On the **Finish** tab, **Email judges their scores** has one line for each judge on each day. Until that day's initials (or signature) are recorded, the line says so and **Go to initials** takes you there. After that, choose **Email scores**. The **Judge's scores** panel shows the address it goes to; choose **Email scores** there to email the judge a link to the scores, and **Send again** sends it once more. The line then says when it went and to whom. A judge with no email has **Open to save the PDF**, so you can pass it on. The judge's side is in the [Judge and Steward Quickstart](https://help.myk9show.com/guides/judge-steward-guide#emails-youll-get).

## Known gaps and rough edges

Honest list, so nothing surprises you mid-show.

| What            | Status                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| Waitlist offers | Paying for an offer through Stripe is not yet covered by the automated waitlist journey (card 7, MYK9-971) |

---

## Still need help?

More videos for secretaries: [myK9Show - Secretaries](https://www.youtube.com/playlist?list=PLPE_AEgvi2AU).

Full findings behind this guide, including anything fixed recently: `docs/audits/2026-08-28-secretary-task-walk.md`.
