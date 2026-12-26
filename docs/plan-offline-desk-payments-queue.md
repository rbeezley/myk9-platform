# Offline cash and check payments through the upload queue (MYK9-2479)

> **Status:** Active

Linear: MYK9-2479 (part 1 of 3, parent MYK9-1936; parts 2 and 3 are MYK9-2480 and MYK9-2481). Restarted 2026-12-26 when Richard un-parked it. App paths are under `apps/myk9show/src/`, queue paths under `packages/replication/src/`.

## 0. Why a third design, and what it does not repeat

Two earlier tries failed review on the same two things:

- **#4461 (Nov 27, 8 Codex rounds)** used the upload queue but built a replicated `desk_payments` table, four payment states and a hold on form-wide changes. Rounds 6 to 8 each found a P1 in the hold or in the reader behind it, which waited on live account lookups (`readAsCurrentUser`). Plan: [`archive/plan-offline-desk-payments.md`](archive/plan-offline-desk-payments.md), [`archive/plan-offline-desk-payments-shared-device.md`](archive/plan-offline-desk-payments-shared-device.md).
- **#5207 (Dec 13, 4 rounds)** dropped the queue for its own localStorage store and sender loop. Every round's P1 was about which account a kept payment is sent under, because it resolved the session again in the middle of a save.

What changed since: the queue now has what both lacked. Its owner stamp is read synchronously from the saved sign-in (`requireQueueOwnerUserId`, MYK9-1204 and MYK9-3602), its local reads use that same owner offline (MYK9-2337), an upload sends only entries stamped with the account whose live session it holds (`holdForPassOwner`, `holdAfterOwnerChange`), and a queued RPC with per-RPC permanent codes has shipped three times since (class change #5348, late entry #5361, paper waivers #5649). This design adds nothing to how ownership works. It uses the queue as those three do.

## 1. Shape

- **Only a typed amount is saved on the device.** Record Payment (the Partial Payment dialog: amount, cash or check, received date, check number). "Paid in Full" by cash or check sends no amount (the server fills in the due), so it stays online-only. Offline, its menu item is disabled with "Offline: use Record payment and type the amount." Paid in Full: Online, Payment Due and refunds stay online-only, as today.
- **One id, one call.** The queued write is `record_enrollment_payment` with the same arguments the dialog sends today, including the client payment id the dialog already holds (`usePaymentAttemptId`). The server records an id once and answers a repeat with the form as it stands (MYK9-1936 step 1, live since Nov 26). So any number of sends, direct or queued, record the payment once. No migration.
- **Which path, decided once per submit.**
  - The app knows it is offline (`onlineManager.isOnline()` false or `navigator.onLine` false): queue it. No direct request is made.
  - Otherwise send it directly, as today, with one 10-second deadline for the whole call. A refusal (22023, 42501) is shown as today and nothing is saved on the device. Any other failure (a transport error, a 5xx, no answer in 10 s) is queued under the same id with the same arguments. If the first request did land, the queued send returns the recorded payment and writes nothing.
- **The account, captured once.** At the start of the submit the dialog reads the queue owner once (`resolveLocalQueueOwner`, the saved sign-in, no network). `queueMutation` gets a new optional `expectedAuthUserId`: inside its queue lock, if the owner it would stamp is not that account, it writes nothing and throws. The dialog then stays open and says the account changed; it never stamps the payment to someone else. Nothing reads the session again after that, and the queue already sends an entry only under its stamped account.
- **The queue entry.** Table name `show_payments`, operation `INSERT`, row id = the client payment id, `data` = the RPC arguments (no `rpc.args`, as paper waivers do), `rpc: { name: 'record_enrollment_payment' }`, `showId` stamped. `record_enrollment_payment` is added to `RPC_PERMANENT_CODES` with `22023`, so a refusal stops at once and is never retried. 42501 stays as the queue treats it today.
- **On the form, never inside the balance.** The total, paid and due stay the server's figures (owner, 2026-11-26). Under them, one line per payment this account has waiting for this form: "Cash $25.00, received Dec 26, saved on this device. Not in the balance yet. It sends on its own when the connection returns. Do not record it again." Read from `getPendingMutationsForTable('show_payments')` and `getFailedMutations()`, filtered by `p_enrollment_id`. Another account's waiting payments for the form show as a count from the device-wide read (`readDeviceUnsentWork`, which needs no account lookup).
- **After it sends.** When an upload pass acknowledges a `show_payments` entry, the entries list and `['show-payments', showId]` refresh, so the balance moves and the line goes in the same render.
- **Refused later.** Decision card (§ 4, question 2).
- **Payment Due and Paid in Full: Online while one waits.** Decision card (§ 4, question 1).
- **Received date.** The dialog refuses a date after today before saving, because a queued payment meets the server's date check only when it sends.
- **Sign-out.** The existing warning already counts queued work; it says payments are among it.

## 2. Designed with parts 2 and 3 in mind

- **Part 2 (MYK9-2480):** close-out, Financial Report line and Show Desk pill read the same queue entries by `showId`. No second store.
- **Part 3 (MYK9-2481):** a payment on a late entry not yet synced is the same queue entry with `dependsOn` = the entry's unsent writes, and a new `record_entry_form_payment(p_entry_id, …)` RPC (its own migration). The queue already orders dependent writes (paper waivers before entries).

## 3. Not included

Card payments at the table, any change to what the Financial Report counts, a second tab refreshing its balance when another tab's payment sends (accepted in #4461 round 4), and parts 2 and 3.

## 4. Owner questions

1. **Payment Due or Paid in Full: Online on a form with a payment waiting on this device.** (a) Hold the change while any account on this device has one waiting (the Nov 27 rule; it is where rounds 6 to 8 found their P1s). (b) Allow it, with a warning in the confirm dialog that the waiting payment will still be recorded when it sends (the rule already accepted for a payment waiting on another device).
2. **What she sees when the server refuses a saved payment later** (for example the show was deleted, or the form is gone). The line turns red with the reason and "Not recorded", and offers Remove; Remove appears only for that proven refusal. A payment that stopped for any other reason offers Try again, never Remove.

## 5. Testing

- Unit: the submit path (offline queues with no request; online refusal saves nothing; transport error, 5xx and timeout queue under the same id; account changed refuses to queue); `queueMutation` with `expectedAuthUserId`; `RPC_PERMANENT_CODES` for the payment RPC; the form lines (own, other-account count, refused, stopped); refresh after an acknowledged upload; Paid in Full disabled offline; the received-date check.
- Replay twice: the same queued payment sent twice (first answer lost) records one ledger row. The server half is `supabase/tests/myk9_677_show_payments_ledger_test.sql`; the client half sends the same id both times.
- Manual (offline device walk on MYK9-3133 after deploy): DevTools offline, record $25 cash, see the line under an unchanged balance, go online, see the line clear and the balance move, one ledger row.
