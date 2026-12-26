# Offline cash and check payments through the upload queue (MYK9-2479)

> **Status:** Active

Linear: MYK9-2479 (part 1 of 3, parent MYK9-1936; parts 2 and 3 are MYK9-2480 and MYK9-2481). Restarted 2026-12-26 when Richard un-parked it. App paths are under `apps/myk9show/src/`, queue paths under `packages/replication/src/`. Revision 3. Codex design critique: revision 1 got 7 P1 and "restructure"; revision 2 got 4 new P1 and 3 P2 and "build after changes" (logs on the Mac: `~/tmp/codex-design-2479.log`, `~/tmp/codex-design-2479-r2.log`). § 1A lists the revision 3 changes.

## 0. Why a third design, and what it does not repeat

- **#4461 (Nov 27, 8 Codex rounds)** used the queue but added a replicated `desk_payments` table, a second direct send path and a form-wide hold whose reader waited on live account lookups. Rounds 6 to 8 each found a P1 there. Plans: [`archive/plan-offline-desk-payments.md`](archive/plan-offline-desk-payments.md), [`archive/plan-offline-desk-payments-shared-device.md`](archive/plan-offline-desk-payments-shared-device.md).
- **#5207 (Dec 13, 4 rounds)** used its own localStorage store and sender. Every P1 was about which account a payment is sent under, because the session was resolved again in the middle of a save.
- **Revision 1 of this plan** kept a direct first send. Codex: a reload during that request loses the id (a second payment), and the direct send uses the shared client, not the captured account.

So this revision has exactly **one send path, the queue, for every typed desk payment, online or not**, and **one local reader, one IndexedDB transaction with no account lookup**.

## 1. Shape

### Saving

- **What is queued.** Record Payment (the Partial Payment dialog: amount, cash or check, received date, check number). The queue entry is written **before any network request**: table `show_payments`, operation `INSERT`, row id = the client payment id the dialog already holds (`usePaymentAttemptId`), `data` = exactly the `record_enrollment_payment` arguments sent today, `rpc: { name: 'record_enrollment_payment' }`, `showId` stamped. The entry is never edited after it is written. Once written, a reload cannot mint a second id for the same money: the form shows the saved payment (below), and the hold stops a second full payment.
- **The account, captured once and only from the device.** The dialog submit passes `requirePersistedOwner: true` and `expectedAuthUserId` (the persisted sign-in read once when Save is pressed) to `queueMutation`. Under the async write lock (`acquireMutationWriteLock`), the queue reads the persisted account synchronously. If none is persisted, or it is not the expected account, nothing is written and the dialog says "This device's sign-in changed. Sign in again, then record the payment." No live `getSession()` is used on this path.
- **Sending.** After writing, the dialog asks the queue to send that row now (`sendRowNow`), which runs a normal upload pass. The pass sends an entry only under a live session for its stamped account (`holdForPassOwner`, `holdAfterOwnerChange`), so the payment is never sent as anyone else. There is no other way a desk payment reaches the server.
- **Waiting in the dialog.** The dialog waits up to 10 seconds for that row to leave the queue:
  - **Acknowledged:** the form's entries reload from the server (`loadEntries`) and `['show-payments', showId]` refreshes; the dialog closes as it does today. The balance is the server's.
  - **Refused:** see "Refused" below.
  - **Offline, or no outcome in 10 s:** the dialog closes and the form shows the saved line. Toast: "Saved on this device. Not confirmed yet: it sends on its own. Do not record it again."
- **One server rule makes every resend safe.** `record_enrollment_payment` records an id once and returns the form for a repeat (MYK9-1936 step 1, live since Nov 26). `record_enrollment_payment` is added to `RPC_PERMANENT_CODES` with `22023`, so a refusal is not retried.
- **Paid in Full by cash or check** keeps its own online dialog with no amount (the server fills in the due); it is never queued. Offline it is disabled. It is also subject to the hold below.

### Reading what is on the device

- **One reader.** A new queue store read, `readTableEntriesForDevice('show_payments')`, opens ONE IndexedDB transaction over the pending and failed stores and returns every entry with its owner, state and stored error code. No account lookup. The app groups it by `p_enrollment_id`: the signed-in account's entries in full, other accounts' as a count. "Signed in" is the persisted account, read synchronously. If the read fails, the result is `unknown`, never empty.
- **On the form, never inside the balance.** The total, paid and due stay the server's figures (owner, 2026-11-26). Under them, one line per payment of this account for this form: "Cash $25.00, received Dec 26. Not confirmed yet. It sends on its own. Do not record it again." Another account's: "1 payment saved on this device by another account is not confirmed yet." `unknown`: "Payments saved on this device could not be read."
- **After it sends.** On `replication:upload-complete`, an open form re-reads the device entries. When a line's entry has gone, the line reads "Confirmed. Updating the balance." until the entries reload succeeds, then it goes. A second tab is not refreshed (accepted since #4461 round 4).

### The hold (owner rule, 2026-11-27, kept)

Paid in Full (cash, check and online) and Payment Due do not run on a form while this device holds an unconfirmed payment for it, from any account, or while the device read is `unknown`. The check runs when the dialog opens and again at its confirm, through one function used by both entry points (the payment menu and `EntryFormChecklist`). Copy, own payment: "A payment for this form is saved on this device and not confirmed yet. Wait until it is confirmed." Another account's: "This device cannot confirm a payment for this form that was saved under another account. That account needs to sign in on this device." Record Payment and refunds stay open. A payment waiting on another device still lands later, on top (accepted 2026-11-27).

The hold's earlier P1s came from its reader waiting on a live account lookup and from reading one account. This reader does neither.

### Refused

- **The error code is kept.** A failed queue entry stores its SQLSTATE (new `errorCode` field), not only its category.
- **A refusal is not proof.** The RPC checks permission and a deleted show before it de-duplicates, so a replay can be refused for a payment already recorded. So on any refusal of a payment (in the dialog or later), the app looks it up on the ledger by `client_payment_id` (`show_payments`, a read the secretary already has):
  - **Found:** it is recorded. The entry is settled (removed from the queue) and the form reloads.
  - **Refused with 42501 (not allowed):** never Remove, whatever the lookup says, because the same missing permission can hide the ledger row. The line says "Not sent: this account is not allowed to record payments for this show." with **Try again**.
  - **Refused with 22023 and not found:** the line turns red: "Not recorded: <reason>." with **Remove**. In the dialog, the dialog stays open with today's message instead, and the entry is removed, so the money is typed again if still wanted.
  - **The lookup cannot run:** the line says "Not confirmed. Try again." with **Try again**, never Remove.
- **Stopped for any other reason** (retries exhausted, sign-in lapsed): "Not sent. Try again." with **Try again** (`retryFailedMutation`), never Remove.
- **Generic Discard never removes a payment.** The sync-failure notice and its Discard / Discard all skip `show_payments` entries and say "Payments are on their entry forms." Remove on the form line is the only way, and only after the ledger lookup says "not found".

### Other

- **Received date** after today is refused in the dialog before saving.
- **Sign-out warning** names payments: "N payments are saved on this device and not confirmed."

## 1A. Revision 3 changes (Codex design round 2)

1. **The balance after an acknowledgement is proven, not assumed.** Built without changing the entries read: a form whose money did not load already shows "not available" (MYK9-1968), never a zero. After a payment leaves the queue, the ledger is asked by `client_payment_id`; when it holds the payment the line reads "Confirmed. Updating the balance." and clears only once the form's paid figure moves from the value it had while the payment waited (Hide covers a payment the balance already held). When the money did not load it reads "Confirmed. The balance could not be loaded. Restart the app to see it." When the ledger cannot be asked, the line says the payment is no longer on this device and to check the form's payments before recording it again.
2. **The lines follow every queue event.** The device read reruns on mount and on `replication:upload-complete`, `replication:sync-failed`, enqueue, Try again, Remove and settlement. A pass with only a refused payment therefore turns its line red at once.
3. **One dialog opening, one attempt.** While Record Payment is saving, its fields, Cancel and dismissal are disabled until the entry is written to the device. Each opening has its own attempt token; a completion only closes or changes the opening that started it, never a newer one.
4. **The hold is a lock, not a snapshot.** Every desk ledger action on a form (Record Payment's enqueue, Paid in Full cash/check/online, Payment Due) runs inside one per-form device lock, `navigator.locks.request('myk9-desk-ledger:<enrollmentId>')` (all tabs). The held actions read the device entries inside the lock and keep it until their request settles. If a held action's answer is lost ("could not confirm"), a payment recorded after it is real money and lands on top, as today online.
5. **Copy.** A payment whose retries stopped or whose sign-in was refused reads "Payment not confirmed. Automatic retries stopped. Do not record it again." with Try again (plus "This account is not allowed to record payments for this show." for 42501). Never "Not sent".
6. **The Record Payment dialog** shows the waiting-payment line inside it and hides the projected balance and "This will mark the entry form paid" while this form has an unconfirmed or unreadable device payment.
7. **Sign-out** counts payments separately from other changes, from the same snapshot, so nothing is counted twice.

**Accepted for part 1:** a payment whose form is deleted on the server is reachable only through the sign-out count and the failure notice until part 2 (MYK9-2480) adds the device list on close-out. A 22023 for a deleted enrollment means its ledger rows went with it, so "not found" is true there.

## 2. Designed with parts 2 and 3 in mind

- **Part 2 (MYK9-2480):** close-out, Financial Report line and Show Desk pill use the same device reader by `showId`; a payment whose form is gone stays reachable there (Codex's "reachable when the form disappears").
- **Part 3 (MYK9-2481):** a payment on a late entry not yet synced is the same queue entry with `dependsOn` = the entry's unsent writes, sent by a new `record_entry_form_payment(p_entry_id, …)` (its own migration).

## 3. Not included

Card payments at the table, any change to what the Financial Report counts, a second tab's refresh, parts 2 and 3.

## 4. Owner question

What she sees when a saved payment is refused later (card in the thread): the red line with Remove only after the ledger check, as § 1 "Refused".

## 5. Testing

- Queue (`packages/replication`): `queueMutation` with `requirePersistedOwner` / `expectedAuthUserId` (no persisted account, changed account, under the async lock); `readTableEntriesForDevice` (one transaction, owners, failed entries with `errorCode`, a failing read); `RPC_PERMANENT_CODES` for the payment RPC; the error code stored on failure.
- App: the dialog (written before any request; acknowledged, refused found/not found, timeout, offline); a reload after the write shows the line and not a fresh form; the hold from both entry points, at open and at confirm, own / other account / unknown; the lines (own, other count, refused, stopped, confirmed-updating); generic Discard skips payments; Paid in Full disabled offline; the received-date check; the sign-out count.
- Replay twice: the same entry sent twice with the first answer lost records one ledger row (server half: `supabase/tests/myk9_677_show_payments_ledger_test.sql`).
- Manual, offline device walk on MYK9-3133 after deploy.
