# Club Admin and Treasurer Guide

**Status:** `verified`
**Audience:** Club administrators and treasurers
**Last verified:** 2026-10-28 — text checked against `main` at `0b537a807`; screenshots C-01, C-03, C-04, C-05 and C-06 recaptured 2026-10-28 against `main` at `542b6fa47`; non-author reviewer still pending. Screenshots retaken 2026-12-29 from an isolated test copy of `main` at `6c50f73c`; the owner approved removing the draft label the same day (MYK9-27), without a non-author walkthrough.
**Verified by:** text accuracy pass (documentation QA checklist, author walkthrough step list: labels, routes and flow steps checked against `apps/myk9show/src`); payout and fee claims last re-checked against `_shared/payoutCalc.ts` and `_shared/platformFee.ts` (MYK9-229), not re-checked in this pass; no browser walkthrough, screenshots re-captured 2026-10-28 from a throwaway local stack (no browser walkthrough of the text)

> **Watch:** [Run your trials without the retyping (2 min 28 s)](https://youtu.be/dW_Qd-ETZQg)

---

## What this guide covers

How to set up your club's profile, assign secretaries to shows, and connect your bank account to receive show payouts.

If you've used other show-management software before, the main change is that entries, payments, and results all flow through one place — you do not need to log into a separate payment processor to see your balance. Exhibitors can pay by card online, and your secretary can also record a Check or Cash payment on an entry.

---

## The platform and Stripe — who does what

Your club receives entry fees through a payment processor called Stripe. Here is the boundary between what myK9Show does and what Stripe does:

| myK9Show does                                                                              | Stripe does                                                             |
| ------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------- |
| Hosts the show and collects entries                                                        | Processes exhibitor credit card payments                                |
| Calculates the amount owed to your club                                                    | Holds the money during the show period                                  |
| Initiates the deposit to your club after the show                                          | Deposits the money into your bank account                               |
| Shows payout history and status                                                            | Sends identity verification requests directly to the treasurer          |
| Charges exhibitors a service fee on top of the entry fee — never deducted from your payout | Deducts its card processing fee from the platform, not from your payout |

**Why Stripe contacts the treasurer directly:** Stripe is legally required to verify the identity of the account holder before releasing funds. This is a U.S. regulatory requirement, not a myK9Show request. When you receive an email from Stripe asking for information, respond directly to them.

### If you asked for a new club

You ask for a club once, on the myK9Show home page. Choose **Add your club**, sign in or create a free account, and fill in the form: the club name is the only thing you must enter. You can add your AKC, UKC or ASCA club numbers, a phone number, your first show date and a message. Your name and email come from your account. Then choose **Add my club**.

The club exists right away, and you are its **Club Admin** and its **Show secretary**. You can build a show and connect the club's bank account the same day. The screen reads "Your club is waiting for myK9Show approval." Nothing is public until myK9Show approves the club, usually within a day. You get an email when you ask and another when the club is approved or not.

If the form says "A club with this name is already on myK9Show", the club is already here. Ask its admin to add you, or email us.

These permissions apply only to your club. They do not give you access to another club's shows.

**What happens next:** after **Add my club** you usually land on your dashboard (if you came from the show wizard, the confirmation screen shows **Back to your show**: choose it to return to your draft). It shows a card titled with your club's name, for example **Get Heartland Scent Work Club's first show published**, with a **Before you can publish** list of what is left. It goes away after your club publishes its first show. [Section 2](#section-2--your-clubs-shows) explains the list on each draft show.

**If your club is already on myK9Show,** do not ask for it again. Ask its club admin to add you (see [Section 3](#section-3--appoint-a-show-secretary), and [Section 7](#section-7--club-members) for adding an admin).

---

## Section 1 — Club Profile Setup

> **Watch:** [How to set up your club's profile (1 min 29 s)](https://youtu.be/EyuKI7pVhwQ)

Your club profile holds the information that flows into every show your club hosts and every AKC results submission: club name, AKC/UKC/ASCA club numbers, mailing address, and contact information. Keeping this current saves corrections later.

**Your club is already in the system** when you first sign in: it was created when you asked for it on the home page. You are here to review and update it, not create it from scratch. If your club is not in myK9Show yet, open the account menu, choose **Account**, then **Request additional access**, and under **Set up a new club** click **Add your club**. A club that is waiting for approval shows "Waiting for myK9Show approval" on its page.

1. Sign in with your Club Admin account.
2. In the sidebar, open **My Club**. Your club's page opens.
3. Open **Actions** at the top of the page and choose **Edit club**. The panel has three tabs: **Basic Info**, **Contact** and **Premium**.
4. Review each field:
   - **Club Logo**, **Club Name** (as it appears on AKC paperwork), **Description** and **Brand Color** on **Basic Info**
   - **AKC club number**, **UKC club number** and **ASCA club number** on **Basic Info** (all optional; these need an internet connection)
   - **Email Address**, **Phone Number**, **Website**, **Street Address**, **City**, **State/Province**, **ZIP Code** and **Country** on **Contact**
   - **Email Address**, **Phone Number**, **Street Address**, **City**, **State/Province** and **ZIP Code** are required, and so is **Country** (it starts as United States). **Website** is optional. If you change anything on the club profile and a required field is blank, the panel names it and nothing is saved. A save that changes only a club number skips this check.
5. Update any field that is out of date → click **Save Changes**. If the club numbers cannot be saved, the panel tells you which part was saved and stays open so you can try again.

**Withdrawal Refund Policy.** At the bottom of **Basic Info** is your club's default refund policy for withdrawn entries. Every show your club hosts uses it unless the show sets its own. Choose what the club keeps after a show's full-refund cutoff (a flat office fee or a percentage of the entry fee), enter the amount, and add notes if you like. Exhibitors see the policy before they pay. This block has its own **Save policy** button: **Save Changes** does not save it. Leave the amount blank and withdrawals after the cutoff go to manual review.

![Edit Club panel — Basic Info tab with club name and description](../screenshots/C-01.png)

Changes take effect immediately on all future shows. Existing shows that have already been submitted to AKC are not retroactively changed.

**Venue details.** Your club saves the show vet, emergency line, hospitals, hotels, campgrounds, places to eat and directions once for each venue, and a show's premium prints them. On your club's page, choose **Open venue details** (under the club's name), or open **Edit club** and then **Premium**. Choose **New Venue** and name it exactly as the first line of the show's location reads. From a show, **Edit show**, then **Premium**, links straight to them.

---

## Section 2 — Your Club's Shows

The **Shows** page lists every show your club is hosting or has hosted. To start a new show for your club, open your club's page and use **Actions → Add show for this club**.

1. In the sidebar, open **My Club**, then **Our Shows**. (**Shows** in the sidebar opens every show you can see.) Your club's page also lists them on its **Shows** tab, with **Upcoming** and **Past** buttons above the list.
2. Each show is listed with its name, dates, and entry status.
3. Click a show to open it.

![Shows list filtered to your club, with one row for each show](../screenshots/C-02.png)

**Before you can publish.** Every draft show carries a list headed **Before you can publish**. It shows only what stands in the way. Most lines link to the place to fix them. A line that waits on someone else says who: myK9Show, Stripe or your club's admins. The same list appears on the show's page, on the wizard's **Review** step and on the **Show Created!** screen. The lines you may see are:

- "Your club is waiting for myK9Show approval." Waiting on myK9Show, usually about a day.
- "Your club has not finished setting up payouts." or "Stripe is reviewing your club's bank account." See [Section 4](#section-4--connect-your-bank-account-to-receive-payouts).
- "Publish the premium list, or turn on "We publish our own premium list"." On a saved show this line links to the **Premium List** card on the show's **Details** tab. On the wizard's **Review** step, before a new show is saved, it has no link: choose **Add Show**, then publish the premium from the saved show's **Details** tab.
- "Set when entries open and close."
- "Entries have to open before they close."
- "Turn online entries on." Only an older draft saved with online entries off shows this. There is no switch for it any more: email [support@myk9show.com](mailto:support@myk9show.com).

Publish is refused until every line is gone, and the refusal names what is missing. The list goes away when the show is published.

**You manage your club's shows.** Opening one of your club's shows gives you the same five tabs a secretary gets, and each tab is a real page with its own address, not a panel:

| Tab             | What you can do there                                                                                                                                                                                                            |
| --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Show Desk**   | The show home: the schedule, each class's work and checklist, trials and classes (add, edit, delete); Add trial, Select classes and the show tools are under **Show tools** in the top bar. Called Overview before November 2026 |
| **Entry Forms** | Approve entries, record payments, handle pulls, refunds, move-ups and the waitlist                                                                                                                                               |
| **Finish**      | What is left after the classes: judges' initials, submit results to the registry, then close the show. Classes are posted on Show Desk                                                                                           |
| **Reports**     | Print any of the show's reports. The everyday ones are listed under **Before**, **During**, **Results** and **Financials**, and the rest are under **More reports**                                                              |
| **Details**     | The show's facts, read only: where it is, entry fees, the withdrawal policy, officials and judges. The **Premium List** card that publishes the premium list is here                                                             |

The **Edit show** button beside the show's name opens the show's edit panel. It appears only for shows you manage; it does not expand your permissions.

**Three jobs stay with the trial secretary:**

- **Typing in entries on someone's behalf.** **Add entry** (under **Show tools**) is shown to you greyed out, with the reason **"Trial secretary access only"** — visible, so you can see it exists, but not yours to use.
- **Entering scores from paper.** **Score this class**, in the class's **⋯** menu on **Show Desk**, is greyed out for the same reason. Scoring belongs to the judge and the secretary; once a class is complete you can read its scores on **Show Desk**: click the class and they show under its checklist.
- **Volunteer scheduling.** **Volunteers** under **Show tools**, which goes straight to volunteer scheduling, is greyed out for the same reason; the scheduling page itself is the secretary's. A new show has no **Volunteers** row at all until volunteer tracking is switched on (below).

If you follow a link into one of those pages anyway, you land on a page that says **"Trial secretary access only"** and explains why, with a way back — not a dead end.

If your club needs any of those done, ask your secretary — or grant secretary access to the person who will do them (see [Section 3](#section-3--appoint-a-show-secretary)).

The show tools are listed under **Show tools** on every tab of the show, in the same order. One show tool missing from **Show tools** is switched off for that show, not withheld from you. If every show tool is missing (no **Show day** or **Logistics** group at all), Show Desk has not loaded, which happens when the show is opened offline before its schedule was ever loaded on this device: reconnect, and the tools come back once the schedule loads (if Show Desk shows **Try schedule again**, choose it). In **Show tools → Edit show → Venue, rules & features**, the **This show uses…** switches decide which show tools appear: **Exhibitor self check-in** shows **Self check-in**, **Judges score on devices** shows **Access codes**, and **Volunteer tracking** shows **Volunteers**. A new show starts with the first two on and volunteer tracking off. Nothing is deleted when a switch is off.

---

## Section 3 — Appoint a Show Secretary

> **Watch:** [How to give a secretary access to your shows (58 s)](https://youtu.be/BNQ7XEewrhw)

Show access is managed from the **Members** tab of your club's page, from the **Add** menu and each person's action menu, not from the show itself. This is how you give **someone else** the operational role — you do not grant it to yourself. Your own club admin role already covers your club's shows (see [Section 2](#section-2--your-clubs-shows)).

When you appoint someone to show access, they can manage any of your club's shows, and they get the three things your own role does not carry: entering on an exhibitor's behalf (mail-in, phone, walk-up) and late entries, entering results from paper scoresheets, and volunteer scheduling. Everything else — entries, run order, show-day operations, results, and registry submission — they share with you.

**The person does not need to be a club member.** Appointment is the grant, and club membership is not checked, so you can appoint a hired or professional secretary who is not on your roster. A member whose membership lapses, is suspended, or is resigned keeps show access until you revoke it.

**To appoint anyone with a myK9Show account:** open **My Club** → **Members**, click **Add**, choose **Appoint show secretary**, search for the person by name or email, select them, and click **Appoint**. A person who is not on your member list shows a **Not a club member** badge. That is only a note: you can still appoint them.

**To appoint someone already on your member list:**

1. In the sidebar, open **My Club**, then **Members**.
2. Find the person you want to make secretary.
3. Click **⋯** (the action menu) next to their name.
4. Under **Show secretary**, click **Appoint show secretary**.

![Members tab — people with the Show secretary badge on those who can run shows](../screenshots/C-03.png)

The person's row now shows a **Show secretary** badge (key icon) indicating active show access. To see only your secretaries, open the **View** list above the table and choose **Show secretaries**; people who are not club members are listed there too. They can sign in and immediately access show management for all of your club's shows.

**When someone asks for access:** an exhibitor can ask your club for secretary access from **Request additional access**. Every active club admin of your club receives an email with their name, email address, and reason. The request also appears in the card above the Members list under **Show secretary requests**, which shows a count while requests are waiting. Click **Approve** to appoint them, or **Deny** to decline, optionally with a reason. The requester is emailed either way, and your reason is included in the email. They also see the decision, and your reason, when they return to **Request additional access**.

**To revoke access:** open the same **⋯** menu and click **Revoke show secretary**, and confirm. The person loses management access immediately. If they are a club member, they stay one.

> **Note:** Show access is club-wide — anyone you appoint can manage all of your club's shows, not just one. There is no show-by-show secretary access: naming someone as an official on one show is paperwork only and grants nothing. Judges are assigned to shows or classes separately and do not need to be club members.

---

## Section 4 — Connect Your Bank Account to Receive Payouts

Before your club can receive entry fee revenue, a treasurer needs to complete Stripe's onboarding. This takes about 10 minutes and only needs to be done once per club. The bank step needs a club admin. If your treasurer is not one yet, add them first (see [Section 7](#section-7--club-members), **Add → Add admin by email**), then point them to this section: the steps below are theirs.

**Have this ready before you start:**

- Your club's EIN (it's on the club's tax paperwork). No EIN? You can still connect: see step 3.
- The club's legal name and mailing address
- One of the club's checks — use the club's bank account, not a personal one
- The treasurer's name, date of birth, home address, and Social Security number (at least the last 4 digits)

> **Why the SSN?** Stripe is required by law to verify the identity of the account representative. Stripe handles identity verification and usually starts with the last 4 digits. If it cannot verify the person that way, it may ask for more, such as the full number. Enter it only on Stripe's own pages.

**Steps:**

1. In the sidebar, open **My Club**, then **Payments**. Your club's page opens on its **Payments** tab, in a card called **Bank account**.
2. The card reads "No bank account is connected yet, so your club can't receive entry fees. Connecting takes about 10 minutes." Click **Connect bank account**.
3. Answer **Does your club have its own tax ID number (EIN)?** with **Yes, the club has an EIN** or **No, the club doesn't have one**. Your answer tells Stripe what kind of account to set up, so Stripe does not ask you to choose a type of business. With **No**, Stripe sets the account up in the treasurer's own name, with their Social Security number. Getting an EIN is free on the IRS website, and most clubs prefer to keep club money under the club's own tax ID.
4. Review the checklist on screen — confirm you have everything listed. It says myK9Show never sees or stores the identity details, and that this takes about 10 minutes; you can stop and resume later.
5. Click **Continue to Stripe** → you leave myK9Show and enter Stripe's onboarding form.
6. Fill in the rest as prompted. When you finish, Stripe returns you to myK9Show.

![C-04: Payments tab — Bank account card with the Connect bank account button](../screenshots/C-04.png)

**A secretary who is not a club admin cannot connect the bank.** On the show's **Before you can publish** list, the payouts line can name the club's admins and offer **Email them the link**. That opens an email draft addressed to the admins, which the secretary sends. The Payments link is in the email's body: follow it from the email. Watch for that email, and for the line to clear once payouts are enabled.

Once onboarding is complete, the Payments tab shows a **Payouts enabled** badge, the bank's name and the last four digits of the account. Your club's entry fees are sent to its bank account within five business days of each show's last day. You do not need to request it.

_Onboarding incomplete?_ If you close the browser mid-way, return to **Payments** and click **Finish setting up** to pick up where you left off. If the setup link expired, click **Continue to Stripe**.

_Account under review?_ Stripe sometimes reviews new accounts before enabling payouts. The Payments tab will show **Under review by Stripe**, with an **Add missing information** button in case Stripe asked for more. This typically resolves within 1–2 business days. If it takes longer, contact Stripe directly — they handle verification, not myK9Show.

---

## Section 5 — Payout Timing and History

> **Watch:** [Payouts: when they arrive and where to see them (1 min 19 s)](https://youtu.be/rVbhUuGNZTA)

Entry fees are sent to your club's bank account within five business days of each show's last day. You do not need to request it. The Payments tab shows each show's payout as a sentence that says when.

**When does the deposit arrive?**

Within five business days (Monday to Friday) of your show's last day. During the launch period myK9Show checks each payout before it is sent, and your club's first payout is always released after a short review. Once it is sent, your bank usually posts it the next business day.

**What is the deposit amount?**

> Total online entries collected − any refunds issued by your secretary

**Your club receives 100% of entry fees.** The service fee is never deducted from your payout: exhibitors pay it on top of the entry fee at checkout, and it covers Stripe's card processing plus running the platform. See [How our fees work](https://myk9show.com/fees) for the split.

**Example:** 40 entries at $32 each = $1,280 collected. After a $32 refund for one withdrawn entry, your club receives $1,248.

**Viewing past payouts:**

1. In the sidebar, open **My Club**, then **Payments**.
2. The **Show reconciliation** card lists each show with three figures and a sentence that says when the club is paid. **Collected** is the online entry fees, **Refunded** is what went back to exhibitors, and **Paid** is what was sent to your club's bank account. The figures match the deposit: in the example above the show reads Collected $1,280.00, Refunded $32.00, Paid $1,248.00. Until the payout is sent, the last figure reads **To transfer**, and while it is on its way it reads **Being sent**. A show with nothing to send shows no paid figure. If your club paid an exhibitor back itself after the payout and your secretary recorded it, the show also reads **Refunded by the club** with the amount; **Paid** does not change. A sent payout also shows its Stripe transfer id, which you can copy if you contact us about it.

![C-05: Payments tab — Payouts enabled, with the Show reconciliation card showing a show's Collected, Refunded and To transfer figures](../screenshots/C-05.png)

What each show can say, for a show whose last day is December 9:

| The show reads                                                                              | What it means                                                                                                                                                                                                                                                                                |
| ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Paid within five business days of December 9.                                               | The show has not ended yet                                                                                                                                                                                                                                                                   |
| Paid by December 16.                                                                        | The show is over and the payout has not been sent yet                                                                                                                                                                                                                                        |
| Being checked by myK9Show. Paid by December 16.                                             | myK9Show is checking the payout before it is sent. Nothing for you to do                                                                                                                                                                                                                     |
| Being sent now. Paid by December 16.                                                        | The transfer is in progress                                                                                                                                                                                                                                                                  |
| Sent December 12. Usually in your account the next business day.                            | The deposit has left; look for it on your bank statement                                                                                                                                                                                                                                     |
| We couldn't send this. We're on it, and you don't need to do anything. Paid by December 16. | A transfer attempt failed for a reason on our side. myK9Show tries again each night and is alerted                                                                                                                                                                                           |
| Your bank account needs attention. See Bank account above.                                  | Stripe could not pay into your club's bank account. Check the **Bank account** card at the top of the page, and choose Change bank account there, or sign in at express.stripe.com (see Section 6). myK9Show tries again each night, and the payout keeps failing until the account is fixed |
| Waiting for your club's bank account. See Bank account above.                               | Your bank setup is not finished. Connect it from the **Bank account** card at the top of the page                                                                                                                                                                                            |
| Your payout is taking longer than usual. We'll be in touch by email.                        | The five business days have passed and the payout has not been sent. We will email your club                                                                                                                                                                                                 |
| Nothing to send. Every entry fee for this show was refunded.                                | Every online entry fee for the show went back to the exhibitors, so there is no payout. This holds even if an earlier attempt failed                                                                                                                                                         |
| Nothing to send. This show has no online entry fees to pay out.                             | No entry fees for the show were paid online, so there is no payout                                                                                                                                                                                                                           |
| Payout figures not available yet.                                                           | Stripe has a charge on record for the show, but myK9Show has no payout figures for it. The row shows no amounts and no payout date rather than guess. Contact us if it does not fill in                                                                                                      |

**Need itemized records?** Open the show, go to the **Entry Forms** tab, and export from there — you do not need to ask the secretary. The **Reports** tab also carries the Financial Report, which sits under the **Financials** heading because it is as useful while entries are open as it is at reconciliation.

---

## Section 6 — Common Treasurer Questions

**"Stripe is asking for my SSN — is this normal?"**
Yes. Stripe requires identity verification for all account representatives before enabling payouts. They usually start with the last 4 digits, and may ask for more if they cannot verify the person that way. This is a legal requirement, not a myK9Show policy.

**"When will we get paid?"**
Within five business days of your show's last day. Your bank usually posts it the next business day after it is sent. See [Section 5](#section-5--payout-timing-and-history).

**"Stripe says our account is under review. What do we do?"**
Wait 1–2 business days. Stripe reviews new accounts before enabling payouts. If it takes longer, contact Stripe directly at the email address they provided during onboarding.

**"How do we update our bank account in Stripe?"**
Once set-up is finished, the **Bank account** card shows the bank's name, the last four digits and the email Stripe signs the club in with. myK9Show never sees or keeps the full numbers. Choose **Change bank account**, confirm your password, and Stripe opens the club's own Stripe page. Stripe sends a code to the phone of the person who connected the bank, or to the email shown on the card, so that person makes the change, signed in to myK9Show as themselves. Never pass a Stripe code to anyone else. On Stripe's page, add the new account in payout settings and make it the default. The next deposit goes there.

**"Our treasurer is leaving. How do we hand over?"**
Make the new treasurer a club admin first (see [Section 7](#section-7--club-members)). Then the departing treasurer, signed in to myK9Show as themselves, chooses **Change bank account**, enters Stripe's code, and changes the phone number and email in Stripe's account settings to the new treasurer's. If the departing treasurer is already gone, the new treasurer chooses **Change bank account**, then "I no longer have access to this phone number" on Stripe's sign-in page, and Stripe emails a code to the address shown on the card. If no one at the club can read that email, email support@myk9show.com with the club's name and the new treasurer's name.

**"What if we need to refund an entry after the show?"**
Your secretary handles refunds from the show's **Entry Forms** tab. Once your club's payout for a show has been sent, refunds to the exhibitor's card can no longer be issued in myK9Show. Any refund after that is your club's to pay the exhibitor directly, and your secretary records it from the same place, so the Financial Report shows it as **Refunded by the club**.

**"What does the service fee cover?"**
Two things: Stripe's card processing, which myK9Show neither sets nor receives, and myK9Show's own share, which funds the platform your show runs on. It is charged to the exhibitor on top of the entry fee and is never taken out of your payout. The current rate and an approximate split are on the Payments tab and at [How our fees work](https://myk9show.com/fees).

---

## Section 7 — Club Members

> **Watch:** [How to manage your club's members (1 min 42 s)](https://youtu.be/reReXPD9smM)

The **Members** tab is one list of everyone with a part in your club: members, admins, show secretaries and officers. Each person who is a member has a **Type** (Full Member, Associate, Junior or Honorary) and a **Status** (Active, Lapsed, Suspended or Resigned). Use it to add members, change their type or status, and give or take away admin access, show access and officer titles. A person who holds a role shows a badge beside their name (**Admin**, **Show secretary**, or an officer title such as **President**). A person with a role who is not a club member shows **Not a club member** and has no membership options in their menu.

> **Note:** This is not a general membership roster. It lists only people who have been added to your club in myK9Show, plus anyone you have made an admin, secretary or officer. Membership alone does not let anyone set up or run shows; that is appointing a **Show secretary** (Section 3).

**View current members:**

1. In the sidebar, open **My Club**, then **Members**. Your club's page opens on its **Members** tab.
2. The list shows each person with their type and status. Use **View** to switch between **All**, **Admins**, **Show secretaries** and **Officers**, use the **Status** filter for **Active**, **Lapsed**, **Suspended** or **Resigned**, or search by name or email.

![Club Members tab — one list of members, with the View and Status filters and the Add button](../screenshots/C-06.png)

**Membership requests:** exhibitors can ask to join your club from **Request additional access**. Every active club admin of your club receives an email about each request. Waiting requests appear in a card above the list under **Membership requests**, with a count. **Approve** adds the person to the member list as an active member, without show access. **Deny** declines, with an optional reason. The requester is emailed either way, and your reason is included. A denied person cannot send the same request again, but you can still add them yourself at any time.

**Add a member:**

1. On the Members tab, click **Add**, then **Add member**.
2. Search for the person by name or email and select them.
3. Choose a **Membership Type**.
4. Click **Add Member** — they are on the roster immediately.

![Add Member dialog — name/email search filtered to fixture accounts, with membership type selector](../screenshots/C-07.png)

If the person does not appear in the search, they may not have a myK9Show account yet. Ask them to sign up first, then add them once their account is active.

**Change a member's type or status, or remove them:**

1. Find the member in the list → open their **⋯** action menu.
2. Choose **Change Type** or **Change Status** and pick the new value, or choose **Remove Member**.
3. For **Remove Member**, confirm with **Remove member**. They are off the roster immediately.

**Admins:**

Give another person club admin access, for example your treasurer. Club admins can edit the club, manage members, appoint secretaries and open Payments.

1. On the Members page, click **Add**, then **Add admin by email**. For someone already in the list, open their **⋯** menu and choose **Make admin** instead.
2. Type the email on their myK9Show account and click **Add admin**.
3. Confirm "Add (their email) as an admin of (your club)?" with **Add admin**. They become an admin at once.

The person needs a myK9Show account first. To take access away, open their **⋯** menu, choose **Remove admin** and confirm. To see only your admins, choose **Admins** in the **View** list. A club always keeps at least one admin, so the last one cannot be removed. Changing admins may ask you to type your password again.

**Officers:**

Officer titles are the club's formal positions. Open a person's **⋯** menu and choose **Set officer title**, then pick a **Position** (President, Vice President, Club secretary, Treasurer or Board Member) and click **Assign Officer**. The title shows as a badge beside the person's name. To list someone who has no myK9Show account, click **Add**, then **Add officer by name**, and type their name. Titles print in your premium list and change nothing else: they do not change what anyone can do in the app. To take a title away, open the person's **⋯** menu and choose **Remove** followed by the title. A person can hold more than one title. **Event Committee** is its own card under the list.

---

## Emails you'll get

Every email below comes from myK9Show. The subjects use an example club, Heartland Scent Work Club, and an example person, Pat Jones. Emails from Stripe come from Stripe: see [The platform and Stripe — who does what](#the-platform-and-stripe--who-does-what). Sign-in, sign-up and password emails are the same for everyone: see [Emails you'll get](https://help.myk9show.com/guides/exhibitor-guide#emails-youll-get) in the Exhibitor Guide.

### Requests to review

Every active admin of the club gets these.

| Subject                                                                       | When it comes                                | What to do                                                                                                     |
| ----------------------------------------------------------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| _Pat Jones is waiting for club membership at Heartland Scent Work Club_       | Someone asked to join your club              | Choose Review the request in the email, then approve or deny it. See [Club Members](#section-7--club-members). |
| _Pat Jones is waiting for show-secretary access at Heartland Scent Work Club_ | Someone asked your club for secretary access | Choose Review the request in the email. See [Appoint a show secretary](#section-3--appoint-a-show-secretary).  |

### Your own requests

| Subject                                                    | When it comes                          | What to do                                                                                                                 |
| ---------------------------------------------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| _We received your club request: Heartland Scent Work Club_ | You asked to add a new club            | Nothing to do. myK9Show reviews it, usually within a day. See [If you asked for a new club](#if-you-asked-for-a-new-club). |
| _Your club is ready: Heartland Scent Work Club_            | myK9Show approved your new club        | Publish your first show and connect the bank account.                                                                      |
| _Update on your club setup request_                        | myK9Show did not approve your new club | Read the note, if there is one. Email support with questions.                                                              |
| _Club-admin access approved_                               | You were given club admin access       | Nothing to do. Your club's admin pages are open to you.                                                                    |

### Payouts

Every active admin of the club gets these, and so does the club's own email address.

| Subject                                                                   | When it comes                                                              | What to do                                                                                                                                                |
| ------------------------------------------------------------------------- | -------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| _Action needed: connect Heartland Scent Work Club's bank account_         | A show's money is ready to send and the club has no bank account connected | Connect it: see [Connect your bank account](#section-4--connect-your-bank-account-to-receive-payouts). The money waits until you do.                      |
| _Action needed: Heartland Scent Work Club's bank account needs attention_ | Stripe turned payouts off for the club's account, or a deposit failed      | Open the Payments tab from the link in the email and follow what Stripe asks for. See [Payout timing and history](#section-5--payout-timing-and-history). |
| _$412.50 on its way to Heartland Scent Work Club_                         | A show's payout was sent to the club's bank                                | Nothing to do. See [Payout timing and history](#section-5--payout-timing-and-history) for when it lands.                                                  |

### Show day and support

| Subject                                                                  | When it comes                                                                                               | What to do                                                                                                     |
| ------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| _Print for the trial box — (show name) before-trial packet (trial date)_ | The evening before each trial day of your club's shows, while the show uses the emailed before-trial packet | Usually nothing: the show's secretary prints it. It is a copy in case devices or the internet fail on the day. |
| _Support update:_ followed by your request's subject                     | Someone answered your support request                                                                       | Choose Open ticket in the email to read the answer and reply.                                                  |

---

## Still need help?

More videos for club admins: [myK9Show - Clubs](https://www.youtube.com/playlist?list=PLaQC7JPEUmoE).

- [Secretary Guide](https://help.myk9show.com/guides/secretary-guide) — for the person managing show day
- Support: [support@myk9show.com](mailto:support@myk9show.com)

---

## Screenshot Checklist

All shots to be captured and added to `docs/training/screenshot-shot-list.md`. Status as of 2026-12-07 (dates are each file's last capture in git) (stale = the app no longer looks like the caption; recapture before `verified`):

| Shot ID | Section | Description                                                 | Status                        |
| ------- | ------- | ----------------------------------------------------------- | ----------------------------- |
| C-01    | § 1     | Club Settings form — all fields visible                     | captured 2026-12-29 (MYK9-27) |
| C-02    | § 2     | Club Admin → Shows list                                     | captured 2026-12-29 (MYK9-27) |
| C-03    | § 3     | Members page — member row with Show secretary badge         | captured 2026-12-29 (MYK9-27) |
| C-04    | § 4     | Payments page — pre-onboarding "Connect bank account" state | captured 2026-12-29 (MYK9-27) |
| C-05    | § 5     | Payments page — Show reconciliation card                    | captured 2026-12-29 (MYK9-27) |
| C-06    | § 7     | Club Members page — members list                            | captured 2026-12-29 (MYK9-27) |
| C-07    | § 7     | Add Member dialog                                           | captured 2026-12-29 (MYK9-27) |
