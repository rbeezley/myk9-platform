# AskQ app help: the model picks guide blocks, the server prints them

> **Status:** Complete

Issue: MYK9-2574. Owner decision 2026-11-28 (convergence stop, option 1): "the model picks, the server copies".

## The design today, and why it is that way

AskQ's app help (support mode) answers only from the user guides. MYK9-1775 found the model inventing app behaviour, such as refund steps that do not exist. MYK9-1679 then made the server check the answer, and the check works like this:

- The model replies `SUPPORT_ANSWER`, then 1 to 3 `SUPPORT_QUOTE [<guide id>]: "<passage>"` lines.
- `supportQuoteEvidence.ts` accepts the answer only if every passage is a word-for-word run of the named guide, 8 to 120 words long.
- The server shows only the verified passages. Anything else the model wrote is discarded.

The guarantee is right: a user sees guide text and nothing else. The mechanism is fragile, because the model must copy text exactly, and that fails in ways nobody can predict. Two patches this week each fixed one way it fails:

- #4464 lets a short whole step pass the length check.
- #4504 retries once when a passage is reworded.

On production the same exhibitor question still passes, fails, then passes (log, 2026-11-27 and 2026-11-28). The add-a-dog answer is six numbered steps with a screenshot between them, so "at most 3 passages of at most 120 words" is too few for it, and `too_many_quotes` follows.

## The shape proposed

The model chooses blocks. It never copies text.

1. **Blocks.** A new `guideBlocks.ts` splits each guide into numbered blocks. A block is a blank-line-separated chunk: a paragraph, a bold Q&A, or a whole list. A list stays one block, nested items included. Images and `> **Watch:**` lines are not blocks. **A Markdown table is split by row:** each body row is its own block, displayed as one line of `Header: cell` pairs. For example, the status table row becomes "Status: Pending review · What it means: …". A label never loses its value, and the pipes and separator dashes never reach the user. Each block gets a stable id, `<guide id>#<n>`, plus its section heading. The split is deterministic, so the prompt and the lookup always agree. It is computed once per cold start from `ASKQ_GUIDES`.
2. **Prompt.** `buildGuidesPrompt` shows each guide with a `[<guide id>#<n>]` tag before every block. The support-mode instructions become: reply `SUPPORT_ANSWER`, then one `SUPPORT_BLOCK [<id>]` line per block that answers the question, in the order a user would follow them, at most 6. If no block answers, reply `SUPPORT_HANDOFF`. The handoff rule for one person's own money (MYK9-2572) stays as written.
3. **Server.** `parseSupportAnswer` reads the block ids and handles each case:
   - It looks ids up only in the role-scoped guides that `buildGuidesPrompt` showed this caller. That keeps the MYK9-1775 boundary: an exhibitor's answer can never print a block from `secretary-guide` or `club-admin-guide`, even when the id exists in the full cache. Such an id counts as unknown.
   - It drops unknown ids and repeats. They are logged, and they never cause a refusal.
   - It keeps the first 6 ids if the model sent more. Truncating is better than refusing.
   - If no valid id remains, it hands off.
   - It prints the blocks verbatim from the guide. Markdown is cleaned as `toDisplayPassage` does now, but list structure is kept, so numbered steps stay on their own lines.
   - Consecutive blocks from one guide are grouped under "From the <guide title>:", as now.
   - `guideSources` keeps its shape, so `AskQSources` and the history projection do not change.
4. **Deleted:** the token matcher, the whole-passage rules, `MIN_QUOTE_WORDS`, `MIN_WHOLE_PASSAGE_WORDS`, `MAX_QUOTE_TOKENS`, the `quote_not_in_guide` retry in `sourceAnswerers.ts`, and `guideQuoteRetry.test.ts`. Their log markers are replaced:
   - `support_block_unknown` when an id was dropped,
   - `support_block_truncated` when picks were cut to 6,
   - `support_handoff` when no valid id remained.

The anti-invention guarantee is unchanged, and it now holds by construction: the server can print only text that sits in the guide asset.

## Options weighed

- **Delete the gate** (the model answers in its own words). Rejected: MYK9-1775 showed invented refund steps reaching exhibitors.
- **Do nothing or defer.** Rejected: a real exhibitor sees "no verified guide answer" on a question the guide answers, at random. Every exhibitor-guide golden question is exposed.
- **Raise the limits again** (more quotes, longer quotes). Rejected: it would be the third patch on this flow in a week, and copy errors would remain.
- **Whole sections instead of blocks.** Rejected: guide sections run 200 to 600 words (Club Admin averages about 350), far too long for "Does Stripe need my SSN?". Blocks keep an answer to the size of the question.

## Risks

- **The model picks a block that is true but does not answer the question.** The user then sees accurate guide text that misses the point. Today's design has the same risk. The golden questions measure it.
- **Prompt size.** One tag per block, about 600 blocks across 4 guides, adds about 3,000 tokens. That is acceptable against the roughly 25,000-token guide context.
- **A guide edit renumbers blocks.** Ids are computed from the same asset in one request, so nothing persists across a deploy. History stores the printed text, not ids.

## Testing phase

1. **Unit tests for `guideBlocks.ts`:**
   - a list stays one block;
   - images and Watch lines are excluded;
   - ids are stable for the same input;
   - every non-empty prose line of every guide lands in exactly one block;
   - a real guide table row, such as the exhibitor status table's "Pending review" row, displays as `Header: cell` pairs, with no pipes or dashes.
2. **Parser tests:**
   - valid ids are printed verbatim, in order, and grouped by guide;
   - unknown ids are dropped;
   - one `secretary-guide` block id is printed for a staff caller and dropped for an exhibitor, in both the answer and its sources;
   - more than 6 picks are cut to 6;
   - no valid id means a handoff;
   - prose outside the `SUPPORT_BLOCK` lines is never printed.
3. **Golden fixtures.** Rewrite `addDogGolden.test.ts` and `leaveClassGolden.test.ts` as block-pick answers. Add the SSN question (`club-admin-guide`, "Why the SSN?").
4. **Production, after `ask-myk9show` deploys:** golden questions Q1 to Q8, with Q1 and Q2 asked 3 times each from an exhibitor account and from an admin account (MYK9-2574 criteria). Then read `chatbot_query_log` for the new markers.
