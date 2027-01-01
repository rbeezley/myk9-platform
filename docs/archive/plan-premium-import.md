# Start a club's first show from last year's premium (MYK9-3040)

> **Status:** Abandoned

The owner shelved this on 2027-01-01: not worth the support issues it could cause. The built code was
removed again. Its database migration was never applied, and `20270101194500` drops what it would have created. It is kept in git history:
PR #6310 (commit `2079b7507b`) and the screen changes in closed PR #6313.

## What it does

A card on the wizard's Basics step takes a premium PDF. An edge function reads it and returns proposed
values. Nothing is saved until the secretary creates the show.

**Not a duplicate of clone:** the card shows only when the host club has no show to clone, which is
where the clone picker is hidden. One pre-fill and review surface, no new page.

## What is filled

| From the premium                                | Rule                                                                                                          |
| ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| Show name, organization, location               | Filled, marked Check. No map pin. Host club is never changed; a different club name is reported.              |
| Entry fee, day of show fee, junior fee          | Filled only when there is one plain amount. Tiers or discounts: left blank, the premium's words quoted.       |
| Trials and classes                              | AKC, UKC, ASCA scent work. Matched to the registry's class list; unmatched classes are listed, never guessed. |
| Judges                                          | Preselected only on one exact name match among qualified judges. Otherwise listed. Never created.             |
| Chairman and other officials                    | Listed only.                                                                                                  |
| Dates (show, trial, entry window)               | Filled only if still in the future, otherwise blank.                                                          |
| Event numbers, limits, waivers, premium wording | Not read in this version.                                                                                     |

## Review

- Basics shows a short summary: what needs attention first, then what to review. No long report; each
  correction is made on its own step.
- Fees, judges and classes are **Needs review** until she confirms each on its step ("Yes, these fees
  are right for this year's show"). Review lists what is left and Create show stays off until done.
- Each filled field shows what was read and the page to check. The wording is the model's own reading
  (API citations cannot be combined with structured output), so the PDF page is the authority.
- Fees are flagged when the premium has a discount, junior or per-class price. A blank day of show fee
  follows the pre-entry fee, so say so when none was found.
- Judges keep the clone rule: confirm they are judging this year. Adding a missing judge depends on
  permission; when she cannot, say who can.
- "Undo upload" puts the form back as it was before the upload. Upload and undo are offered only until the first Next on Basics.
- A failed read changes nothing and offers another file or filling in by hand.

## Cost

PDF pages cost about 3,000 to 4,600 input tokens each (text plus page image).

| Model                                    | 10 pages       | 30 pages                                     |
| ---------------------------------------- | -------------- | -------------------------------------------- |
| Claude Sonnet 5.6 ($2 / $10 per million) | about 15 cents | about 40 cents                               |
| Claude Haiku 5.5 ($0.10 / $0.50)         | under 1 cent   | 5 to 10 cents (higher rate past 100k tokens) |

Estimates, not measured. Start on Sonnet 5.6; move to Haiku only if it scores as well on the test set.

## Abuse limits

- Signed-in club admin or appointed secretary of an **approved** club that has **no show yet**. Checked on the server.
- PDF only, 10 MB, 30 pages, checked on the server before the model is called.
- 3 uploads per user per day and 20 per day for the whole platform (worst day about $8). 10 successful
  reads per club; failed reads and rejected files do not count toward that.
- Each attempt is reserved in a table before the call (the `premium_generation_attempts` pattern).
- Set a monthly spend limit on the Anthropic key (shared with AskQ).
- The premium is untrusted text: no tools, fixed output schema, values validated, React escapes quotes.

## Privacy

- The PDF goes from the browser to the function to Anthropic. We store neither the file nor its text;
  the filled values and short quotes live in her wizard draft. The upload card says so, and asks for
  the premium only, not filled-in entry forms.
- Anthropic deletes API inputs and outputs within 30 days by default
  ([retention](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data),
  [training](https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training)).
- The privacy policy names no AI provider today. Add one line before release.

## Build

1. `extract-premium` edge function, attempts table (migration), server checks.
2. Wizard: upload card, pre-fill through clone hydration. Add a source kind (`show` or `premium`) so
   nothing that copies settings or waivers from a source show runs for an import.
3. Class mapping per registry and judge matching in the browser.
4. Review states and quotes on Entries, Officials, Classes and Review; privacy line; secretary guide.

## Testing

- Unit: fee rules, date rule, class mapping, judge matching, every limit and refusal.
- Component: card shown and hidden, reading, failure, cancel, the summary, Create blocked until reviewed, undo upload.
- Test set of at least 10 real premiums with expected values, scored per field before release.
  A wrong fee or class filled without a flag blocks release.
- Browser walk at computer and phone widths.
