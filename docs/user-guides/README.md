# User Guides

Index of all customer-facing guides and their current status. Every guide listed here maps to one or more workflows in [`workflow-source-map.md`](workflow-source-map.md).

**Status values:** `planned` → `source-mapped` → `qa-draft` → `walkthrough-needed` → `draft-ready` → `drafted` → `verified` → `published`

`qa-draft` marks a disposable draft written during development as a testing instrument — it never ships directly to customers. When drafting reveals friction, the **app** changes and the draft is cheerfully rewritten. The arrow always points from app → doc, never the reverse. See the plan's [QA-Draft Mode](../plans/2026-06-12-user-documentation-support-plan.md#qa-draft-mode-documentation-as-a-testing-instrument) section.

**Phase 0 readiness gate** applies to final customer-facing guides with screenshots. Support-operations docs (in `../support/`) are NOT gated here — they depend on the support workflow, not UI stability.

---

## Planned Guides

| Title                                               | Audience                | Status     | Priority | Notes                                                                                                                                                                                         |
| --------------------------------------------------- | ----------------------- | ---------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Secretary Guide](secretary-guide.md)               | Trial secretaries       | `qa-draft` | high     | Text re-verified against `main` 2026-11-04; screenshots recaptured 2026-12-04 (MYK9-2758); S-01, S-02, S-07, S-10, S-12, S-15, S-25 retaken 2026-12-10 (MYK9-2880); non-author review pending |
| [Exhibitor Guide](exhibitor-guide.md)               | Dog exhibitors          | `qa-draft` | high     | Text re-verified against `main` 2026-10-28; E-02 and E-04 to E-17 recaptured 2026-12-10 (MYK9-2880); E-01, E-08 (2026-06) and E-03 (2026-11-20) older; non-author review pending              |
| [Ringside Quickstart](judge-steward-quickstart.md)  | Judges, stewards        | `qa-draft` | medium   | Text re-verified against `main` 2026-10-28; J-02, J-03, J-06 recaptured 2026-12-10 (MYK9-2880), J-04/J-05 2026-11-03; J-01 still 2026-06-25; live walk pending                                |
| [Club Admin & Treasurer Guide](club-admin-guide.md) | Club admins, treasurers | `qa-draft` | medium   | Text re-verified against `main` 2026-10-28; all 7 screenshots recaptured 2026-12-04 (MYK9-2758); non-author review pending                                                                    |

## Planned Outlines (safe to draft now — gate only blocks publication with screenshots)

| Title                                                              | Status     | Source file                                           |
| ------------------------------------------------------------------ | ---------- | ----------------------------------------------------- |
| [Secretary Guide Outline](secretary-guide-outline.md)              | `qa-draft` | `docs/journeys/secretary.md`, golden path checklist   |
| [Exhibitor Guide Outline](exhibitor-guide-outline.md)              | `qa-draft` | `docs/journeys/exhibitor.md`, golden path checklist   |
| [Ringside Quickstart Outline](judge-steward-quickstart-outline.md) | `qa-draft` | Secretary golden path § Part 6; gated on flag removal |
| [Club Admin Guide Outline](club-admin-guide-outline.md)            | `qa-draft` | `docs/roles/club-admin.md`, stripe-treasurer-guide.md |

## Supporting Files

| File                                                           | Purpose                                                                |
| -------------------------------------------------------------- | ---------------------------------------------------------------------- |
| [workflow-source-map.md](workflow-source-map.md)               | Maps user workflows → canonical routes (layered on `pageDirectory.ts`) |
| [writing-style.md](writing-style.md)                           | Style, tone, and structure rules for all customer-facing docs          |
| [documentation-qa-checklist.md](documentation-qa-checklist.md) | Verification checklist for final guides before `verified` status       |

---

## Do Not Document Yet

Workflows that are unstable, ungated, or not ready for customer-facing documentation. Do not write final guides for these until they pass the Phase 0 gate.

| Workflow                                        | Reason                                                                 |
| ----------------------------------------------- | ---------------------------------------------------------------------- |
| Stripe live-mode onboarding                     | Sandbox only; live mode not yet activated                              |
| Judge scoring / ringside (myK9Show `/at-show`)  | At-show exhibitor flow is stable; judge/steward scoring still maturing |
| Public results release (pre-release visibility) | RLS fix for exhibitor self-read of withheld results still open         |
| AKC/UKC judge pre-load                          | Directory not yet imported                                             |

---

## Secretary Role Priority

Per the plan, secretary/show-day documentation is the highest-priority customer-facing track. A first-time secretary should be able to run a complete show using only the secretary guide + the support library. Draft the secretary guide outline first, walk it against the live app, and file every friction finding before moving to the exhibitor guide.
