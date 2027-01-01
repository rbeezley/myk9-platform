/** MYK9-3040: a club's first show can start from last year's premium (picked on Start). */
import React, { useRef } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { features } from '@/config/features';
import { useShowsQuery } from '@/hooks/queries/useShowsDatabase';
import { useClubStore } from '@/store/clubStore';
import { useWizardStore } from '@/store/wizardStore';
import { countLabel } from '@/utils/pluralize';
import { hasWorkPastStart } from '@/store/wizardSteps';
import { StartOption } from '@/components/shows/wizard/steps/sections/StartOption';
import { undoImport } from './draft';
import type { PremiumImport, PremiumStep } from './types';
import { cancelPremiumUpload, uploadPremium, usePremiumStatus } from './upload';

const FAILURES: Record<string, string> = {
  file_too_large: 'That file is over 10 MB.',
  too_many_pages: 'That PDF is over 30 pages.',
  bad_file: 'That file is not a PDF we can open.',
  not_a_premium: 'That does not look like a premium list.',
  user_daily: "You have used today's 3 uploads. Try again tomorrow.",
  platform_daily: 'Premium reading is full for today. Try again tomorrow.',
  club_total: 'This club has used all its premium readings.',
  club_has_shows: 'This club already has a show. Clone it instead.',
  club_not_approved: 'This club is still waiting for approval.',
  not_allowed: 'Only a club admin or appointed secretary can do this.',
};

const box = 'rounded-2xl border border-primary/20 bg-primary/5 p-5 space-y-3';

/** The upload choice on the Start step: offered, or grayed with the reason it is not. */
export const PremiumStartCard: React.FC = () => {
  const clubId = useWizardStore(state => state.show.clubId);
  const record = useWizardStore(state => state.premiumImport);
  const atStart = useAtStart();
  const cloneIdle = useWizardStore(state => state.cloneHydration.status === 'idle');
  // A cloned draft still copies its source's settings on save, so it takes no premium.
  const cloned = useWizardStore(state => Boolean(state.cloneSourceShowId));
  const club = useClubStore(state => state.clubs.find(c => c.id === clubId));
  const { status, fileName, code } = usePremiumStatus();
  const { data: shows, isLoading, isError } = useShowsQuery();
  const input = useRef<HTMLInputElement>(null);

  if (!features.premiumImport) return null;

  if (status === 'reading') {
    return (
      <div className={box} role="status">
        <p className="flex items-center gap-2 text-sm font-medium text-foreground">
          <Loader2 className="h-4 w-4 animate-spin" />
          Reading {fileName}
        </p>
        <p className="text-sm text-muted-foreground">
          This can take up to a minute. The form below is paused until it finishes.
        </p>
        <Button type="button" variant="outline" size="touch" onClick={cancelPremiumUpload}>
          Cancel
        </Button>
      </div>
    );
  }

  // Only a first show: a club with one can copy it, the same job from better data.
  const unavailable = record
    ? `Already filled from ${record.fileName}.`
    : !clubId
      ? 'Choose the host club first.'
      : shows?.some(show => show.clubId === clubId)
        ? "For a club's first show. Copying an earlier show brings more, with nothing misread."
        : isError
          ? 'We could not check for earlier shows.'
          : !club?.authorizedAt
            ? 'This club is still waiting for approval.'
            : !cloneIdle || cloned || !atStart
              ? 'Only for a new show that has not been started.'
              : null;
  if (unavailable || isLoading) {
    return (
      <StartOption title="Upload last year's premium" disabled>
        {unavailable ?? 'Checking this club.'}
      </StartOption>
    );
  }

  return (
    <div className={box}>
      <input
        ref={input}
        type="file"
        accept="application/pdf,.pdf"
        aria-label="Premium PDF"
        className="sr-only"
        tabIndex={-1}
        onChange={event => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file && club) void uploadPremium(file, clubId, club.name);
        }}
      />
      <h3 className="text-base font-semibold text-foreground">
        {status === 'failed' ? 'We could not read that PDF' : "Upload last year's premium"}
      </h3>
      <p className="text-sm text-muted-foreground">
        {status === 'failed'
          ? `${FAILURES[code] ?? 'Try another copy of the premium.'} Nothing was changed. You can fill in the form by hand.`
          : 'Upload it and we fill in what we can. You review it before the show is created. Filling in the form by hand works just as well.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="touch" className="gap-2" onClick={() => input.current?.click()}>
          <FileUp className="h-4 w-4" />
          {status === 'failed' ? 'Choose another PDF' : 'Choose a PDF'}
        </Button>
        {status === 'failed' && (
          <Button type="button" variant="ghost" size="touch" onClick={cancelPremiumUpload}>
            Fill in by hand
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        Your PDF is sent to Anthropic, an AI service, to be read. myK9Show does not keep the PDF.
        Anthropic normally deletes it within 30 days. Details filled in are kept in your draft.
        Upload the premium only, not filled-in entry forms. Up to 10 MB and 30 pages.
      </p>
    </div>
  );
};

function attention(record: PremiumImport) {
  const judges = record.judges.filter(judge => !judge.judgeId);
  const total = record.unmatchedClasses.length + judges.length + record.feeNotes.length;
  const title = [
    record.unmatchedClasses.length > 0 &&
      countLabel(record.unmatchedClasses.length, 'class', 'classes'),
    judges.length > 0 && countLabel(judges.length, 'judge'),
    record.feeNotes.length > 0 && countLabel(record.feeNotes.length, 'fee note'),
  ]
    .filter(Boolean)
    .join(' and ');
  const page = (n: number) => (n > 0 ? ` (page ${n})` : '');
  const added = Object.keys(record.classEvidence).length;
  const lines = [
    ...(added > 0 ? [`${countLabel(added, 'class', 'classes')} added.`] : []),
    ...record.unmatchedClasses.map(c => `"${c.text}"${page(c.page)} was not matched.`),
    ...judges.map(
      j => `Judge "${j.name}"${page(j.page)} was not found. Add them on the Officials step.`
    ),
    ...record.feeNotes.map(note => `Also printed: "${note.text}"${page(note.page)}.`),
  ];
  return { title: total > 0 ? `${title} ${total === 1 ? 'needs' : 'need'} attention` : '', lines };
}

const STEP_LABELS: Record<PremiumStep, string> = {
  fees: 'Fees (Entries step)',
  judges: 'Judges (Officials step)',
  classes: 'Classes (Classes step)',
};

/** Upload and undo are for the very start: nothing past Basics has been touched yet. */
const useAtStart = () => useWizardStore(state => !hasWorkPastStart(state.completedSteps));

const subheading = 'text-sm font-semibold text-foreground';

const ImportSummary: React.FC<{ record: PremiumImport; canUndo: boolean }> = ({
  record,
  canUndo,
}) => {
  const { title, lines } = attention(record);
  return (
    <div className={box}>
      <div>
        <h3 className="text-base font-semibold text-foreground">Filled from {record.fileName}</h3>
        <p className="text-sm text-muted-foreground">
          An AI read your premium, so it can be wrong. Review it for this year&apos;s show.
        </p>
      </div>
      {record.notes.map(note => (
        <p key={note} className="text-sm text-warning">
          {note}
        </p>
      ))}
      {lines.length > 0 && (
        <div>
          {title && <h4 className={subheading}>{title}</h4>}
          <ul className="text-sm text-muted-foreground">
            {lines.map((line, index) => (
              <li key={index}>{line}</li>
            ))}
          </ul>
        </div>
      )}
      {record.needs.length > 0 && (
        <div>
          <h4 className={subheading}>Review before you create the show</h4>
          <ul className="text-sm text-muted-foreground">
            {record.needs.map(step => (
              <li key={step}>{STEP_LABELS[step]}</li>
            ))}
          </ul>
        </div>
      )}
      <p className={subheading}>Enter this year&apos;s dates and event numbers</p>
      {canUndo && (
        <Button type="button" variant="outline" size="touch" onClick={undoImport}>
          Undo upload
        </Button>
      )}
    </div>
  );
};

/** What the premium filled, at the top of Basics. */
export const PremiumImportSummary: React.FC = () => {
  const record = useWizardStore(state => state.premiumImport);
  const atStart = useAtStart();
  return features.premiumImport && record ? (
    <ImportSummary record={record} canUndo={atStart} />
  ) : null;
};
