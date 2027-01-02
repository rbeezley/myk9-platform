# Training journal upgrade (MYK9-3912)

> **Status:** Complete

Owner, 2027-01-01: add the details police K9 handlers log, and suggest what to train from the dog's results. Everything stays in the dog page's Training Journal. Only scent work is built now; other sports may follow.

## Steps (one issue and PR each)

1. **MYK9-3913, journal fixes.** Pick elements and date. `sport_tag` holds the sport, `goals` holds the elements. The unsaved Difficulty picker is removed and returns in step 3.
2. **MYK9-3914, "What to work on".** Plain rules, no AI: element qualifying rate, entered but not practiced lately, title progress. Released results only. Rules are keyed by sport.
3. **MYK9-3915, search details.** A nullable JSON column on `training_journal_entries`, shaped per sport: hides (0 = blank), odor, found, false alerts, hide age, weather, blind, distractions, difficulty. Migration.
4. **MYK9-3916, non-qualifying reasons.** The result view releases `disqualification_reason` to the dog's own handler or owner once released. Migration; also serves MYK9-3911 item 1. Independent review.

## Testing

Unit tests for what is saved (step 1) and for each suggestion rule (step 2); behavioral SQL tests for the column and the view's visibility (steps 3 and 4); an exhibitor walk at 375 px.

## Limits

The journal is online-only. Making it work offline is not part of this plan.
