## Why

Tracking [MYK9-3157](https://linear.app/myk9-platform/issue/MYK9-3157). Request received on the existing implementation: “Let's go ahead and ship MYK9-3157 through completion.”

At launch, secretaries and stewards need to know if a tap took effect and whether an edit has left the device. A link would take them away from the task. This change duplicates no surface.

## What Changes

- Fade changed check-in icons once and give inline feedback for schedule saves.
- Wait for a successful queue read and an idle sync before displaying “All changes saved”.
- Keep the same information and controls with reduced motion.

## Capabilities

### Modified Capabilities

- `motion-language` gains show-day feedback scenarios.

## Impact

Only myK9Show presentation and tests change. No new screens, persistence changes, network writes, list movement or animation dependencies.
