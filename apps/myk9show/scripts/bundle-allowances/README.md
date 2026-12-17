# Precache allowances

The precache ceiling is `PRECACHE_BASE_KB` in `../check-bundle-budget.js` plus the sum of the files in this folder (MYK9-3166).

A PR that needs room adds ONE file here, named for its issue: `MYK9-1234.json`, with `{"issue":"MYK9-1234","kb":8,"reason":"why this cannot shrink"}`. Never edit the base number in a feature PR: two PRs doing that conflict with each other. The check fails on a file that breaks the rules, and when the total passes the cap the allowances are folded into the base in one PR.
