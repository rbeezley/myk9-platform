# Plan: Copy classes from another trial (MYK9-3049)

> **Status:** Active

Parent: MYK9-3043 / MYK9-3044. Builds on top of MYK9-3047 (six-step wizard), which changes the same Classes step. Do not start code until 3047 is merged.

## Duplication question

Does this duplicate an existing page? No. The only other copy path is clone-from-show (`cloneFromShow.ts`), which copies whole shows. This is a per-trial control on the Classes step and reuses the same class item shape.

## Root cause of the three review rounds

The wizard holds two judge truths: `trial.classes[i].judgeId` (per trial, per class) and `judgeAssignments` (one show-wide map keyed by class NAME). Cloned shows fill only the first, so every path that reads the map (`judgeAssignments[cls.className] || previousClass?.judgeId`) either drops judges or, when the map is set, overrides a different trial's judge. "No judge" cannot be expressed in the map at all. The picker has a third truth (`rawTrialStates.selectedClasses`) that is empty when a cloned trial's template cannot be recovered.

## Design

1. **`trial.classes` is the single source of truth** for class list, per-class judge (`judgeId`, where `undefined` means no judge) and customizations.
2. **The picker is derived**, not stored: `selectedClasses` for a trial is computed from `trial.classes` (via `buildRetainedClassDefinition`) plus the template for display. Picker edits go through one pure function, `applyPickerSelection(trial.classes, selected, templateId)`, that keeps an existing class item (judge, customizations) when its identity key survives and only creates items for newly picked classes.
3. **Judge edits write the trial's own class item** by identity key. The show-wide `judgeAssignments` map stays only as the default used when a NEW class is first added, never read for an existing class and never to override another trial.
4. **Copy is a pure function** `planTrialCopy(source: WizardClassItem[], target: WizardClassItem[])` returning `{ adds, removes, result }`. Preview and copy both call it on the same `trial.classes` snapshot, so they cannot disagree. `result` is: source items (class list, `judgeId` including none, customizations) in source order; for a class already on the target, the target's customizations win over the source's except judge. Fees are re-applied from the show fee map (one fee per class), never copied.
5. **UI:** per trial, a "Copy from another trial" menu listing the other trials, then an inline confirm card "Adds: ... Removes: ... Judge and caps are copied. Fees are per class and do not change." with Copy / Cancel (mockup `myk9-3043/mockup.html`, section 1). No emojis.

## Acceptance (from the issue)

Cloned 3-trial show with different judges per trial: copy keeps the right judge on every class, before and after a later class edit.

## Testing phase

- Unit: `planTrialCopy` (adds/removes, no judge preserved, target customizations survive, fees untouched); `applyPickerSelection` (judge and customizations survive an edit; a trial whose template is unrecovered keeps its classes).
- Component: Classes step on a cloned 3-trial fixture with different judges and an unrecoverable template: preview text, copy, then edit a class, assert every `judgeId`.
- Run shuffled suite per CLAUDE.md. Codex review (large diff).
