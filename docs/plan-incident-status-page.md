# Public status page and in-app incident notice (MYK9-2401)

> **Status:** Active

## What

- `status/` is a static page on GitHub Pages, so it stays up when Vercel or Supabase are down.
- The **Publish status page** workflow posts, clears or republishes. The message is public.
- The app reads `status.json` from Pages (not Supabase), shows one notice under the header,
  and keeps the last answer on the device.
- System health links to the workflow (owner, 2026-12-22: link, no GitHub token in the app).

`features/banner`, named in the issue, is a show page style, so the notice follows the app
shell's own pattern instead.

## Testing

- Unit tests: status build, notice component, status reading, health card.
- After merge: run the workflow once (post, then clear) and load the page and the app.
