# Waitlist spot choice card on Show Desk (MYK9-2834)

> **Status:** Active

The third in-place Needs Attention card (after check-in, MYK9-2829, and review entries, MYK9-2833).
"A spot opened in <class>" becomes a card that answers it: Offer to the next dog, Open waitlist, or
Not now.

Mockups (owner-approved 2026-12-06): https://claude.ai/artifact/By1LzZkYesdPyShwvtBdoo

## Owner decisions (2026-12-06)

1. **Confirm line on Offer.** Tapping "Offer to <dog>" shows one line naming the email and the
   payment window ("gives them 48 hours to pay (until ...)") before it sends. Not undoable.
2. **Lives in Show Desk, where the waitlist pill is.** The dashboard has no waitlist item today, so
   the earlier "dashboard strip" mockup would have added a new item; the owner chose Show Desk.
3. **No "Skip to the following dog".** It does not exist in the waitlist code; it can be its own issue.
4. No "Recommended" pill: the offer is first and filled.

## Duplication question

No new page. The Waitlist tab already offers a spot; the card is a shortcut that calls the same path,
and "Open waitlist" stays.

## How it works

- The offer steps (promote the entry, make the payment link unless the dog was entered by mail, send
  the in-app message) moved out of `useWaitlistManagementData` into `offerWaitlistSpot`, one function
  used by the Waitlist tab's dialog and by the card. Behaviour of the tab is unchanged.
- `useWaitlistWaiting` already gives the classes with a spot and the dog next in line; each open spot
  now also carries the waiting entry's id and how the dog joined.
- `WaitlistSpotChoice` sits above the cockpit in `ShowDeskPanel`, only for a viewer who manages the
  show. It shows only where the pill does: the show offers spots by hand and a dog is waiting.
  Offers that ran out with automatic offering on are refilled by the app and keep only the pill.
- The sent line ("Offer sent to <dog>") is kept by the card itself, because the spot leaves the list
  once it is offered. "Not now" lives in a store keyed by class and next-in-line dog, so a different
  dog coming to the front asks again.
- Offline or on a closed show the offer is disabled with the reason; the link stays. A failure shows
  the Waitlist tab's own wording and keeps the question.
- Nothing here creates a refund, and no migration is added.

## Testing

- `offerWaitlistSpot`: promote, payment link for the promoted entry, no link for a mail-in dog,
  server refusal thrown, warnings when the link or message fails.
- `WaitlistSpotChoice`: ask, confirm line, show's own window, mail-in, send, sent line after the spot
  leaves, failure and the database's own refusal, offline, closed show, Not now, several classes.
- Playwright walk of the Show Desk card: `secretary/waitlistSpotChoiceCard.spec.ts` (MYK9-2844).
