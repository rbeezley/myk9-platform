# Poster and Magazine public show page redesign (MYK9-3366)

> **Status:** Complete

Richard approved Poster D and Magazine D on 2026-12-22. Mockups: https://claude.ai/artifact/2b1KdigKZM1SdHzget6LBc

## Scope

Public show page only, for the `poster` and `magazine` styles. Keep their two identities distinct and their
photograph-free layouts intentional. Keep every existing section, entry state and action.

Includes: club logo (initials emblem when none), accessible club color, event names that always fit, the
existing cover photograph, and data the app already holds. Poster also fixes MYK9-3367 (clipped name).

Not included: new information (MYK9-3368); the premium PDF, entry blank, entry-received screen and email
(MYK9-3369). `posterColors`/`magazineColors` stay as they are because those surfaces import them: the landing
pages get their own theme module.

## Data

The public show read already returns the club's logo and accent color, and `showMappers` puts them on
`show.logoUrl` and `show.accentColor` (the show's own value first). No read change, migration or policy
change. Derive fill, on-fill text and readable ink from the color (contrast >= 4.5), with the style's own
color when there is none.

## Pull requests, in order

1. **Visual check for all eight styles** (`apps/myk9show/src/test/e2e/public-style-visual.spec.ts`, run by
   `scripts/qa/public-style-visual.sh`): hermetic
   fixtures, full page, 1280 and 390 wide. Baselines are made from the base commit and compared with the
   branch on the same machine; no PNGs are committed (font rendering differs between machines).
2. **Poster D**, including the shared club logo, color and name-fitting helpers. Closes MYK9-3367.
3. **Magazine D**.

No shared component changes before PR 1 is in place. After PR 2 and PR 3 the six other styles must be
pixel-identical to the base.

## Testing

- Unit: color derivation (light, dark and mid club colors), date block (one day, range, across months and
  years), logo fallback.
- Existing landing and entry-gating tests stay green; entry states (open, not yet open, closed, no classes,
  cancelled, card payments paused) keep their copy and actions.
- The visual check above, plus the phone-width overflow spec.
