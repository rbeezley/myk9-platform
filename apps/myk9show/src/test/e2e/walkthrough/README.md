# Secretary walkthrough clips (MYK9-2935)

Three narrated screen recordings of the secretary's core tasks, driven by Playwright against the seeded demo.

| Clip                                 | Script                    | Narration and captions              | Resets with              |
| ------------------------------------ | ------------------------- | ----------------------------------- | ------------------------ |
| Set up a show                        | `clips/setUpShow.ts`      | `clips/setUpShow.narration.ts`      | `sql/setUpShow.sql`      |
| Approve entries, build the run order | `clips/approveEntries.ts` | `clips/approveEntries.narration.ts` | `sql/approveEntries.sql` |
| Show-day check-in through results    | `clips/showDay.ts`        | `clips/showDay.narration.ts`        | `sql/showDay.sql`        |

**Words live in the narration file**, one per clip: each line is a step label, the caption and, where the spoken words differ, the narration. Captions follow the secretary guide sections named at the top of each file; edit the guide and the file together.

**Seed data.** Before a clip runs, its setup snapshots the rows it will change and stages the rest (`sql/`). A check restores the snapshot afterwards, so the shared seed is left exactly as found; a recording leaves the finished state on screen.

**Stale-clip check.** `walkthroughClips.spec.ts` (Playwright Regression, nightly) runs every clip's steps with no video or voice. A page change that moves or renames a button a clip clicks makes that step time out, and the clip needs re-recording. Each clip resets its own seed data before and after.

**Re-record** from `apps/myk9show`, on the isolated stack (`pnpm qa:isolated-e2e:prepare`), with the app built against that stack (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the prepare output, then `pnpm build`) and served (`pnpm exec vite preview --port 4173`). The recorder refuses an app that is not served from this machine, or whose scripts name the production project, before it signs in:

```
SUPABASE_DB_URL=<the stack's DB URL> E2E_SECRETARY_PASSWORD=... KOKORO_DIR=<model folder> pnpm walkthrough:record [clip name]
```

The voice is the local Kokoro model (`pip install kokoro-onnx soundfile`; `kokoro-v1.0.onnx` and `voices-v1.0.bin` from the kokoro-onnx GitHub releases). Needs `ffmpeg` and `psql`. Videos land in `walkthrough-out/` (git-ignored). Clip 3 runs on the club demo show, whose ids carry the seed day, so reseed first if it is missing. Build the `packages/*` first (`pnpm --filter "./packages/**" build`).

Clips 1 and 2 show map tiles and Find Shows content that only render with outside network access; in a sandbox the map shows an error.
