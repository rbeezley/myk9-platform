# Start a club's first show from last year's premium (MYK9-3040)

> **Status:** Active

Design only, waiting on the owner's approval. Mockups: project files `premium-import-3040/`.

## What it does

A card on the wizard's Basics step takes a premium PDF. An edge function reads it and returns proposed
values. Nothing is saved until the secretary creates the show.

**Not a duplicate of clone:** the card shows only when the host club has no show to clone, which is
where the clone picker is hidden. One pre-fill and review surface, no new page.

## What is filled

| From the premium | Rule |
| --- | --- |
| Show name, organization, location | Filled, marked Check. No map pin. Host club is never changed; a different club name is reported. |
| Entry fee, day of show fee, junior fee | Filled only when there is one plain amount. Tiers or discounts: left blank, the premium's words quoted. |
| Trials and classes | AKC, UKC, ASCA scent work. Matched to the registry's class list; unmatched classes are listed, never guessed. |
| Judges | Preselected only on one exact name match among qualified judges. Otherwise listed. Never created. |
| Chairman and other officials | Listed only. |
| Dates (show, trial, entry window) | Filled only if still in the future, otherwise blank. |
| Event numbers, limits, waivers, premium wording | Not read in this version. |

Every filled value carries its page and quote, shown on Basics and again beside the field on its own
step (the Basics banner cannot jump to later steps, MYK9-3047). The quote is the model's own reading
(API citations cannot be combined with structured output), so the page number is what she checks.

## Cost

PDF pages cost about 3,000 to 4,600 input tokens each (text plus page image).

| Model | 10 pages | 30 pages |
| --- | --- | --- |
| Claude Sonnet 5.6 ($2 / $10 per million) | about 15 cents | about 40 cents |
| Claude Haiku 5.5 ($0.10 / $0.50) | under 1 cent | 5 to 10 cents (higher rate past 100k tokens) |

Estimates, not measured. Start on Sonnet 5.6; move to Haiku only if it scores as well on the test set.

## Abuse limits

- Signed-in club admin or appointed secretary of an **approved** club that has **no show yet**. Checked on the server.
- PDF only, 10 MB, 30 pages, checked on the server before the model is called.
- 3 uploads per user per day, 5 per club in total, 20 per day for the whole platform (worst day about $8).
- Each attempt is reserved in a table before the call (the `premium_generation_attempts` pattern).
- Set a monthly spend limit on the Anthropic key (shared with AskQ).
- The premium is untrusted text: no tools, fixed output schema, values validated, React escapes quotes.

## Privacy

- The PDF goes from the browser to the function to Anthropic. We store neither the file nor its text;
  the filled values and short quotes live in her wizard draft.
- Anthropic deletes API inputs and outputs within 30 days by default
  ([retention](https://privacy.claude.com/en/articles/7996866-how-long-do-you-store-my-organization-s-data),
  [training](https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training)).
- The privacy policy names no AI provider today. Add one line before release.

## Build

1. `extract-premium` edge function, attempts table (migration), server checks.
2. Wizard: upload card, pre-fill through clone hydration. Add a source kind (`show` or `premium`) so
   nothing that copies settings or waivers from a source show runs for an import.
3. Class mapping per registry and judge matching in the browser.
4. Quotes beside fields on Entries, Officials and Classes; privacy line; secretary guide.

## Testing

- Unit: fee rules, date rule, class mapping, judge matching, every limit and refusal.
- Component: card shown and hidden, reading, failure, cancel, the review banner.
- Test set of at least 10 real premiums with expected values, scored per field before release.
  A wrong fee or class filled without a flag blocks release.
- Browser walk at computer and phone widths.
