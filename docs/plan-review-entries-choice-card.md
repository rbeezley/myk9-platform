# Review-entries choice card on the dashboard (MYK9-2833)

> **Status:** Active

The second in-place Needs Attention card, after check-in (MYK9-2829). The dashboard item "N pending
entries" becomes a card that answers it: Accept, Waitlist, Decline, or Open entry.

Mockups (owner-approved 2026-12-06): https://claude.ai/artifact/By1LzZkYesdPyShwvtBdoo

## Owner decisions (2026-12-06)

1. **Lives in the dashboard Needs attention strip**, not Show Desk.
2. **Four choices:** Accept (first, filled), Waitlist, Decline, Open entry (the existing link).
3. **One registration at a time**, oldest first: each tap is about one named exhibitor and dogs.
4. **Decline is hidden on a paid form.** Decline writes only the entry status and queues no refund,
   and a rejected paid form is in no refund queue, so a one-tap Decline would drop a paid exhibitor
   out of every queue. A paid form is declined on the review screen. Nothing here creates a refund.
5. **No "Skip" action.** It does not exist in the waitlist code; it can be its own issue.

## Duplication question

No new page. The card is a shortcut onto the review screen's own status changes; `Open entry` stays.

## How it works

- `ReviewEntriesChoice` reads the show through the Entries page's own hooks
  (`useEntryManagementData`, `useEntryManagementActions`, the decision-email hooks), so Accept and
  Waitlist get the same Undo toast and the same decision-email step (send, preview or none, by the
  show's plan) as the review screen. Decline is the same status change.
- Eligibility is the Entries page's `needs-review` queue. A form that is also missing information is
  never answered by the card (the review screen's checklist says what is missing).
- Whenever the card cannot be trusted (loading, a failed read, a closed show, nothing it may answer)
  the plain link is shown, so the item never disappears. Offline the buttons are disabled with the
  reason and the link stays.
- Undo is the review screen's toast, not a second one on the card.
- The email preview is rendered outside the card, so deciding the last form does not unmount it; the
  strip keys the card by show, not by its count text.
- The dashboard's pending count is NOT re-read during the visit (Codex round 2: a timer cannot know
  the Undo toast's pause, and one show's refresh could remove another show's card under an open
  preview). The card stays on screen after the last form as "All entries reviewed", the strip keeps
  review cards for the whole visit, and the count is re-read when the card goes away, if a decision
  or Undo changed it.
- The card reads the show with `rememberShow: false`, so it never changes the Entries page's last show.
- The detail line starts with the show's name.

## Testing

- Unit: `reviewCardModel` (next form, answerable count, paid and unknown-money Decline rule, wording).
- Component: `ReviewEntriesCard` (choice order, paid form, offline, busy) and `ReviewEntriesChoice`
  (status each button sends, fallback while loading, on error and on a closed show).
- Strip: a review item is handed to the card and keeps its link as the fallback.
- Not done here: a Playwright walk of the dashboard card (needs a seeded show with pending forms).
