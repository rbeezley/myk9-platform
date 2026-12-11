# Secretary walkthrough clips (MYK9-2935)

Three narrated screen recordings of the secretary's core tasks, driven by Playwright against the seeded demo.

| Clip                                 | Script                    | Narration and captions              | Stages its seed with     |
| ------------------------------------ | ------------------------- | ----------------------------------- | ------------------------ |
| Set up a show                        | `clips/setUpShow.ts`      | `clips/setUpShow.narration.ts`      | `sql/setUpShow.sql`      |
| Approve entries, build the run order | `clips/approveEntries.ts` | `clips/approveEntries.narration.ts` | `sql/approveEntries.sql` |
| Show-day check-in through results    | `clips/showDay.ts`        | `clips/showDay.narration.ts`        | `sql/showDay.sql`        |

**Words live in the narration file**, one per clip: each line is a step label, the caption and, where the spoken words differ, the narration. Captions follow the secretary guide sections named at the top of each file; edit the guide and the file together.

**Stale-clip check.** The `Walkthrough clips` workflow (weekly, on demand, and on a pull request that touches the clips) runs `pnpm walkthrough:check` on a throwaway Supabase stack. It runs every clip's steps with no video or voice and asserts what each step saved (the show with its trial and classes, the accepted entries and the cash ledger line, the run order, the two qualified results with their times and places). A page change that moves or renames a button a clip clicks makes that step fail, and the clip needs re-recording. The check changes rows and leaves them, so it runs only where the database is thrown away.

**Safety.** Before anything is staged or typed, the runner refuses a database that is not this machine's (`SUPABASE_DB_URL`), an app not served from this machine, and an app whose `myk9-supabase-origin` marker is not the isolated stack's API URL (`VITE_SUPABASE_URL`).

**Re-record.** From the repository root, prepare the stack with `pnpm qa:isolated-e2e:prepare`, build the app for it (`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from the prepare output, then `pnpm build`) and serve it (`pnpm --dir apps/myk9show exec vite preview --port 4173`). Then, from `apps/myk9show`:

```
SUPABASE_DB_URL=<the stack's DB URL> VITE_SUPABASE_URL=<its API URL> E2E_SECRETARY_PASSWORD=... KOKORO_DIR=<model folder> pnpm walkthrough:record [clip name]
```

The voice is the local Kokoro model (`pip install kokoro-onnx soundfile`; `kokoro-v1.0.onnx` and `voices-v1.0.bin` from the kokoro-onnx GitHub releases). Needs `ffmpeg` and `psql`. Videos land in `walkthrough-out/` (git-ignored). Clip 3 runs on the club demo show, whose ids carry the seed day, so reseed first if it is missing. Build the `packages/*` first (`pnpm --filter "./packages/**" build`).

Clip 1 shows map tiles that only load with outside network access; in a sandbox the map shows an error.
