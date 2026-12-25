# Check-in desk: split pane and easy to find (MYK9-3588)

> **Status:** Complete

## Why

On show day a secretary at the registration table needs the Check-in desk at once, and needs to
check someone in within seconds. The desk was reachable only through Show tools, and showed every
exhibitor's cards in one long page.

The owner approved "Version B" of the mockup on 2026-12-25.

## What changes

- **Show Desk, on show days:** an "Open check-in desk" button in the schedule's heading row, with
  "X of Y dogs checked in". No extra banner, no seventh tab.
- **Entry Forms:** an "Entry forms | Check-in desk" switch replaces "Back to entry forms" on the desk.
  Waitlist and the other lists keep their back link.
- **The desk:** exhibitor list beside the chosen exhibitor; below 720px of room the two take turns.
  One-line progress, search that selects a single match, All / Not checked in / Checked in, a show
  day picker, amber partial status, and Undo after a check-in.

## Decisions

- The big check-in buttons work only for today's classes. A single run on another day can still be
  set by hand, as before (owner, 2026-12-25).
- A search that matches one exhibitor selects them. On a phone the row is highlighted and Enter or a
  tap opens it.
- Search takes focus on a mouse or trackpad only, so a touch screen does not raise its keyboard.

## Non-goals

Database, permission, money or status-rule changes; Show tools shortcut; other Entry Forms lists.

## Testing

- Unit and component tests: day and tally rules, the split pane, the view switch, the Show Desk button.
- Existing Check-in desk tests updated for picking an exhibitor first.
- Browser specs in the isolated local stack: `ringsidePhoneWalk` (desk), `batch1Followups` (chip),
  `entry-management-cockpit`, `showWorkbenchPhoneOverlap`, `disposable-entry`.
- Walked at 1366x768, 1180x820, 820x1180 and 390x844 in light and dark.
