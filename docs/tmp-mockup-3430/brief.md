# Design critique: judge names on the entry class step (MYK9-3430)

Temporary files, not for merge. Images: computer.png, phone.png, phone-large-text.png (real app, 390px wide; large text is 150%).

Problem: an exhibitor may not want to show under a certain judge, and the class step showed no judge names.
Audience: many are older, use phones, and are not technical. One thumb, at home or at a show.

Proposed rules:
1. One judge for every class in a trial: one line under the trial day, "Judge Pat Donovan, all classes". Rows unchanged.
2. No judge for any class in a trial: one line, "Judge to be announced".
3. Otherwise every class row says "Judge <name>" or "Judge to be announced" under the class name, spanning under the price.
4. A failed judge read shows nothing.
Wording matches "Classes offered" on the show Details tab.

Out of scope: public show page, filtering by judge.
Questions: Is the judge findable at the moment of choosing? Is anything repeated too much or missing? What happens with a collapsed trial, "Apply to all trials"/"Same as previous" copying a class into a trial with a different judge, the selected row, and screen readers?
Answer with: must-change (at most 3), nice-to-have, and approve or not.
