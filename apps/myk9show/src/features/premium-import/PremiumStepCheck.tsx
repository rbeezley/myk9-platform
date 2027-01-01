/** MYK9-3040: "is this right for this year?" on the step that holds what the premium filled. */
import React from 'react';
import { Button } from '@/components/ui/button';
import { useWizardStore } from '@/store/wizardStore';
import { confirmPremiumStep } from './draft';
import type { PremiumImport, PremiumStep } from './types';

const COPY: Record<PremiumStep, { question: string; confirm: string }> = {
  fees: {
    question: "Are these fees right for this year's show?",
    confirm: 'Yes, these fees are right',
  },
  judges: {
    question: 'Are these judges judging this year?',
    confirm: 'Yes, these judges are right',
  },
  classes: {
    question: 'Are these the classes you are offering this year?',
    confirm: 'Yes, these classes are right',
  },
};

const where = (page: number) => (page > 0 ? ` Check page ${page} of your PDF.` : '');

function lines(record: PremiumImport, step: PremiumStep): string[] {
  if (step === 'fees') {
    const fees = record.filled.filter(filled => filled.key.endsWith('Fee'));
    const preEntryOnly =
      fees.some(f => f.key === 'preEntryFee') && !fees.some(f => f.key === 'dayOfShowFee');
    return [
      ...fees.map(f => `${f.label} ${f.shown}. Read as "${f.quote}".${where(f.page)}`),
      ...(preEntryOnly ? ['No day-of-show fee was read, so it follows the pre-entry fee.'] : []),
      ...record.feeNotes.map(note => `The premium also says "${note.text}".${where(note.page)}`),
    ];
  }
  if (step === 'judges') {
    return [
      ...record.judges.map(judge =>
        judge.judgeId
          ? `${judge.name} is selected.${where(judge.page)}`
          : `${judge.name} was not selected: no single judge on file with that name. Add them below, or ask your secretary.${where(judge.page)}`
      ),
      ...record.officials.map(
        person => `The premium lists ${person.name} as ${person.role}.${where(person.page)}`
      ),
    ];
  }
  return [
    `${record.addedClassCount} classes were filled in.`,
    ...record.unmatchedClasses.map(
      cls => `Not matched, so not added: "${cls.text}".${where(cls.page)}`
    ),
  ];
}

export const PremiumStepCheck: React.FC<{ step: PremiumStep }> = ({ step }) => {
  const record = useWizardStore(state => state.premiumImport);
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
            {lines(record, step).map((line, index) => (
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
