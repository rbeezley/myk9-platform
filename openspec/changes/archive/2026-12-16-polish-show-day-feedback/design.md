## Context

The show header uses ShowSyncStatus and OfflineReadyBadge. The account menu also reads useGlobalSyncStatus. The existing CheckInStatusBadge already transitions.

## Goals and non-goals

Preserve the calm secretary and steward experience from docs/INTENT.md. Keep the existing replicated class update and permissions. No new controls or decorative loops.

## Decisions

- Replace only the changing content in CheckInStatusIndicator and the sync labels. Use the 200 ms state token and motion-safe utilities. Leave buttons and links mounted.
- ClassStartTimeEditor confirms device storage after the local write. Preserve edits on failure and restore focus without taking it from another control.
- Read useUnsentWorkState to distinguish a loading or failed read from a known empty queue. Retain existing score counts and recovery links.

## Risks and verification

A stale queue can falsely reassure a secretary. Test first read, failures and pending sync with zero rows. Verify rapid edits, focus, narrow screens and reduced motion. Simulated acknowledgements cannot establish production delivery. After deployment check the authenticated workflow with test data and record remaining evidence in Linear.

[EXPANDED] At 390 px, type a new time and press Save once before leaving the input. Keep the clock preview space reserved so blur cannot move Save past the pointer. Verify the failure message, single retry, stored value and restored focus. Repeat at 1440 px, with normal and reduced motion. If live test writes are unavailable, keep acceptance in review and record the missing evidence.
