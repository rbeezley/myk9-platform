# One Add entry, with or without internet (MYK9-3666)

> **Status:** Active

Owner, 2026-12-27: "no one will understand the difference. we need one add entry that is full featured." App paths are under `apps/myk9show/src/`.

**Duplication question:** this deletes a duplicate. Add late entry goes; nothing is added beside Add entry.

## 1. What differs today

| Case                       | Add entry                           | Add late entry (`entryMode=late`)                             |
| -------------------------- | ----------------------------------- | ------------------------------------------------------------- |
| Online save                | `submit_show_entries`               | Device first, then upload                                     |
| No internet                | Fails                               | Saved on the device, uploaded later                           |
| Card                       | Payment link                        | Refused                                                       |
| Full class with a waitlist | Joins the waitlist                  | Screen says waitlist, but the upload enters it over the limit |
| Full class, no waitlist    | Greyed                              | Greyed online; entered over the limit offline                 |
| After entries close        | Allowed (role, not mode)            | Same                                                          |
| Closed-out show            | Reopen first                        | Same                                                          |
| Random draw                | Filed into the draw; needs internet | Same                                                          |
| Day-of fee                 | Shared date rule                    | Same rule                                                     |

## 2. The rule

The wizard has no late mode. `entrySaveTarget` answers one question, on screen and again at the moment of saving: does this staff entry go to the server or to the device?

- **Device** when the device is offline, when the server is known to be unreachable, or when a selected dog (or its registrations) still has unsent writes. The server would refuse an entry for a dog it has not received; the device path already makes the entry wait for the dog.
- **Server** otherwise. Everything Add entry does online today is unchanged.
- **Exhibitors** never use the device path, whatever the URL says.

The on-screen answer drives what is offered: card, the form's money, waiver ticks, device-first person and dog creation. The answer at save decides the path.

## 3. When the connection drops partway

1. **Before the entry is sent** (waivers, enrollment): nothing was filed, so the entry is saved on the device.
2. **While the entry is being sent:** it may have been saved. The attempt keeps its submission id. The server returns the first result for a repeated id, so pressing Save again cannot enter the dog or record the money twice. Until that attempt is settled this entry is not saved on the device, because that would be a second copy. The message says so.
3. **Card chosen, then no internet:** card is withdrawn with the reason. The secretary picks another choice; it is never turned into a different payment.

If the app is closed during (2), the id is lost. A second entry for the same dog and class is still refused by `entries_dog_class_unique_idx`, and its payment with it.

## 4. Full classes

The secretary chooses, per dog and class (owner, 2026-12-27: "Let the secretary choose").

- **Online:** "Join the waitlist" or "Enter anyway, over the limit". Enter anyway sends that line with `submission_source: 'show_desk'`, which the server already accepts from show officials.
- **An entered dog leaves the waitlist** (MYK9-3671, migration `20261227221700`): a trigger removes its waiting row for that class when the entry is created, so an entry sent later from a device is covered too. An offer's own entry is left out. Push the migration before the front end.
- **Joining the waitlist:** the line goes only through `add_to_waitlist`, as a mail-in row, and never with the entries. `submit_show_entries` would turn it into a payable entry when the class has room by then, and cannot queue an owner with no account (everyone added at the desk). The mail-in row is not linked to an owner's account.
- **Nothing changes a choice but the secretary.** When a picked class fills, or a waitlist can no longer be joined (room opened, waitlist closed, no internet), its row asks again and Next waits.
- **The show's total entry limit** makes every class full, counted on the device too.
- **Staff are held to the server's staff rules**: every confirmed judge's day, not only the tightest, and the spots reserved for mail-in entries count as room. One count (`entryCapacity.ts`) serves the server's figures and the device's.
- **Payment asks again** (`usePaymentStepChecks.ts`): a dog taken out there can leave room for one on the waitlist, and a card, the form's money or a waitlist place waits for a dog still being sent. An entry that may already be saved is not asked about: it is sent again as it was.
- **The entry being made counts too**, online and on the device: against the class, its judge's day and the show. The dog that takes the last spot is entered; the next one is asked about.
- **Waitlist only:** nothing is due, so no payment choice is asked for.
- **No internet:** only Enter anyway. The device's own count marks a class that looks full. The class step and the save use the same count, and it includes the entry being made, so two dogs cannot take the last spot unasked. A line that goes over a limit without her choice is not saved. While a dog is still being sent the entry may go either way, so the class step asks when either count is full. Online, lines entered over the limit are sent last, as the count assumes.

## 5. Doors

Remove the Add late entry rows (Show tools, Entry Forms menu) and `useLateEntryReason`. The status card's button becomes Add entry. "late" stays a search word for Add entry. Old `entryMode=late` links open Add entry; the parameters are ignored. Titles, `docs/reference/ui-vocabulary.md`, the secretary and club admin guides and the AskQ copies follow.

PR 6049 and PR 6048 edit `showToolsCatalogue.ts`; this lands after them.

## 6. Not included

- Emailing the exhibitor "entry received" for an entry saved on the device. Late entry sends none today.
- Joining a waitlist or a draw with no internet.

## 7. Testing

- `entrySaveTarget`: online, offline, unreachable, unsent dog, exhibitor with the old link.
- `submitPaymentStep`: each path; a drop before sending saves on the device; a drop during sending keeps the id, refuses the device path, and the next press reuses the id; card is never saved on the device.
- Full class: each choice online, sent source per line, device path offline.
- Doors: no Add late entry anywhere; "late" finds Add entry; old links open it.
- SQL (CI): a repeated submission id returns the first result with one payment; `show_desk` from an official enters a full class.
- Playwright: Add entry offline with a new person and dog, then reconnect and find one entry on the server.
- Real laptop, internet off, after deploy (MYK9-3133).

Review floor: independent (Codex). No auto-merge.
