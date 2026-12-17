## ADDED Requirements

### Requirement: Show-day state feedback

The app SHALL keep check-in, save and sync feedback readable without motion, use the state duration for brief transitions, and distinguish a device save from sync completion.

#### Scenario: Check-in changes in place

- **WHEN** a check-in status changes repeatedly
- **THEN** only changed icons fade, with no initial replay, control replacement or animation under reduced motion
- **PROOF** apps/myk9show/src/components/common/CheckInStatusIndicator.test.tsx :: animates only changed icons

#### Scenario: A secretary retries a start time

<!-- prettier-ignore -->
- **WHEN** a local save fails and the secretary retries
- **THEN** the editor retains the value, exposes the failure and confirms local storage only after success
- **PROOF** apps/myk9show/src/components/schedule/__tests__/ClassStartTimeEditor.test.tsx :: keeps a failed edit available

#### Scenario: A device checks its queue

<!-- prettier-ignore -->
- **WHEN** the queue is loading or unreadable, changes remain queued or sync is running
- **THEN** the header and account status withhold confirmation until the read succeeds, sync finishes and no unsent work remains
- **PROOF** apps/myk9show/src/hooks/useGlobalSyncStatus.test.ts :: does not confirm an empty queue
- **PROOF** apps/myk9show/src/components/shows/ShowDetails/__tests__/ShowSyncStatus.test.tsx :: waits for sync to finish
- **PROOF** apps/myk9show/src/test/components/layout/AccountMenuContent.test.tsx :: describes queued edits as local
