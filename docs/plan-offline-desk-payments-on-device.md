# Offline desk payments, kept on the device (MYK9-2479)

> **Status:** Active

Linear: MYK9-2479 (part 1 of 3, parent MYK9-1936). This replaces the queue design in [`archive/plan-offline-desk-payments.md`](archive/plan-offline-desk-payments.md) § 2 and § 4 item 1, which was closed after eight Codex rounds (#4461). Restarted 2026-12-13 under the owner's resume trigger: shrink the scope first.

**Owner decision (2026-12-13, decision card): "Save on device, auto-send as same user".**

## 1. Shape

- **One write.** Every desk payment is sent through `record_enrollment_payment`, the same online call the dialog has always made, with the client payment id the dialog already gives it (MYK9-1936). The server records one id once and answers a repeated id with the form as it left it. No background mutation queue, no second send path, no migration.
- **Kept on the device.** A Partial Payment (an amount she typed) that cannot reach the server is kept in this browser's localStorage under its id: at once when the browser is offline, or after a transport error, a server error or 10 seconds without an answer. The dialog closes and says so. A refusal (22023, 42501) is never kept: nothing was recorded, and the dialog keeps saying why, as today. "Paid in Full" by cash or check (no typed amount) is never kept.
- **Sent as the same account.** `DeskPaymentSender` (app-wide) sends the signed-in account's kept payments when that account is known, when the browser comes back online, and every 30 seconds while any wait. The signed-in account is read again before each send, so an account switch never sends the earlier account's money. Another account's payments wait until it signs in here.
- **Storage.** One localStorage key per payment, written once; a refusal or a refused account is a separate key. Two tabs never overwrite each other's payments, and a late note never brings back a settled one.
- **Bound to the account.** Every desk payment write, the dialog's first send included, reads the auth session at that moment and sends through a client bound to that session's token (`createSessionBoundSupabaseClient`), so the account checked is the account that sends (Codex round 3). A kept copy is stamped with that same account; one saved offline with the stored session's account. A later send is made only when the live session is that account, and each payment is read again just before its send.
- **One wording.** Every kept payment's line says it may not be in the balance yet, sends on its own with the same id, and must not be recorded again: once any send has begun it may have landed (Codex rounds 1 and 2). Only the toast at the save tells offline from no answer. If the device cannot keep it, the dialog stays open with the same id.
- **Every payment gets its try.** Each run sends each of the account's payments in turn; none that keeps failing can hold up another. A storage error while noting an outcome or dropping a settled payment never stops a send or turns a recorded payment into a failure.
- **Other tabs.** A recorded answer is passed to other tabs (BroadcastChannel), so their open forms show the new balance.
- **Never inside the balance.** The form's total, paid and due stay the server's figures. Under them, one line per kept payment says it is not in the balance yet and sends on its own, with **Send now**. Another account's payments show as a count only.
- **Refused.** A send the server refuses (22023) is marked with its reason and never sent again; only then is **Remove** offered, after a second confirmation. A 42501 is noted on the line and tried again, because a lapsed session can also raise it; the account's other payments still send.
- **Form-wide changes wait.** Paid in Full (cash, check, online) and Payment Due do not open while this device holds an unsent payment for the form, any account's: the server's balance does not include it yet. Partial Payment stays open.
- **Dates.** A received date after today is refused in the dialog, because a kept payment meets the server's check only when it sends.
- **Sign-out.** The warning counts kept payments. They stay on the device after sign-out.

**Accepted, not handled here:** a kept payment that lands after another device marked the form Payment Due or Paid in Full: Online lands on top, the same as recording it online later (see MYK9-2516). A form whose server row was deleted refuses the send; Remove is then the way out.

## 2. Not included

The close-out group, Financial Report line and Show Desk pill (MYK9-2480), which also lists every payment on the device, so one whose form was deleted stays reachable, and a payment on a late entry not yet synced (MYK9-2481).

## 3. Testing

- Unit: `features/payments/deskPayments/__tests__` (store, sender, send outcomes including replay-twice under one id, the timeout, a refusal, a 42501, an account switch mid-run), `hooks/__tests__/useEnrollmentLedgerActions.deskKeep.test.ts` (offline keeps with no request, captive Wi-Fi keeps after one send, a refusal is never kept, Paid in Full is never kept), `EnrollmentCard.deskPaymentHold.test.tsx` and `DeskPaymentLines.test.tsx`.
- Manual: in DevTools, go offline, record a Partial Payment, see the line under an unchanged balance, go online, see it clear and the balance change, with one ledger row.
