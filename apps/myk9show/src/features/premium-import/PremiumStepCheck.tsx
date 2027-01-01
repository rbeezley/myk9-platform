/** MYK9-3040: "is this right for this year?" on the step that holds what the premium filled. */
import React from 'react';
import { Button } from '@/components/ui/button';
import { getWizardClassIdentityKey } from '@/components/shows/wizard/steps/ClassSelectionStep.helpers';
import { useWizardStore, type WizardState } from '@/store/wizardStore';
import { formatCurrency } from '@/utils/format';
import { confirmPremiumStep } from './draft';
import type { PremiumImport, PremiumStep } from './types';

const COPY: Record<PremiumStep, { question: string; confirm: string }> = {
  fees: {
    question: "Are these fees right for this year's show?",
    confirm: 'Yes, these fees are right',
  },
  judges: {
    question: 'Are these the judges and officials for this year?',
    confirm: 'Yes, these are right',
  },
  classes: {
    question: 'Are these the classes you are offering this year?',
    confirm: 'Yes, these classes are right',
  },
};

const where = (page: number) => (page > 0 ? ` Check page ${page} of your PDF.` : '');

type Draft = Pick<WizardState, 'show' | 'trials' | 'judgeDetails'>;

/** What will be saved, from the draft as it is now, beside what the premium said. */
function lines(record: PremiumImport, step: PremiumStep, draft: Draft): string[] {
  const { show, trials, judgeDetails } = draft;
  if (step === 'fees') {
    const fees = record.filled.filter(filled => filled.key.endsWith('Fee'));
    return [
      ...fees.map(
        f =>
          `${f.label} is now ${formatCurrency(Number(show[f.key] ?? 0))}. The premium read "${f.quote}".${where(f.page)}`
      ),
      ...(show.preEntryFee > 0 && !show.dayOfShowFee
        ? ['There is no day-of-show fee, so it follows the pre-entry fee.']
        : []),
      ...record.feeNotes.map(note => `The premium also says "${note.text}".${where(note.page)}`),
    ];
  }
  if (step === 'judges') {
    return [
      ...show.judgeIds.map(id => {
        const page = record.judges.find(judge => judge.judgeId === id)?.page ?? 0;
        return `${judgeDetails[id]?.name ?? 'A judge'} is selected.${where(page)}`;
      }),
      ...record.judges
        .filter(judge => !judge.judgeId || !show.judgeIds.includes(judge.judgeId))
        .map(judge => `The premium names ${judge.name}, who is not selected.${where(judge.page)}`),
      ...record.officials.map(
        person => `The premium lists ${person.name} as ${person.role}.${where(person.page)}`
      ),
    ];
  }
  return [
    ...trials.flatMap((trial, index) =>
      trial.classes.map(item => {
        const read = record.classEvidence[`${trial.id}|${getWizardClassIdentityKey(item)}`];
        const source = read ? ` Read as "${read.text}".${where(read.page)}` : '';
        return `Trial ${index + 1}: ${String(item.customizations.className)}.${source}`;
      })
    ),
    ...record.repeatedClasses.map(
      cls => `Printed more than once, added once: "${cls.text}".${where(cls.page)}`
    ),
    ...record.unmatchedClasses.map(
      cls => `Not matched, so not added: "${cls.text}".${where(cls.page)}`
    ),
  ];
}

export const PremiumStepCheck: React.FC<{ step: PremiumStep }> = ({ step }) => {
  const record = useWizardStore(state => state.premiumImport);
  const show = useWizardStore(state => state.show);
  const trials = useWizardStore(state => state.trials);
  const judgeDetails = useWizardStore(state => state.judgeDetails);
  if (!record?.needs.includes(step)) return null;
  const confirmed = record.confirmed.includes(step);

  return (
    <div className="mb-6 rounded-2xl border border-warning/30 bg-warning/10 p-5 space-y-3">
      <h3 className="text-base font-semibold text-foreground">
        {confirmed ? "Checked: from last year's premium" : COPY[step].question}
      </h3>
      {!confirmed && (
        <>
          <p className="text-sm text-muted-foreground">They come from last year&apos;s premium.</p>
          <ul className="space-y-1 text-sm text-foreground">
            {lines(record, step, { show, trials, judgeDetails }).map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
          <Button type="button" size="touch" onClick={() => confirmPremiumStep(step)}>
            {COPY[step].confirm}
          </Button>
        </>
      )}
    </div>
  );
};
