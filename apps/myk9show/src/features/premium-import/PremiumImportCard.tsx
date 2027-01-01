/** MYK9-3040: a club's first show can start from last year's premium (Basics step). */
import React, { useRef } from 'react';
import { FileUp, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { features } from '@/config/features';
import { useShowsQuery } from '@/hooks/queries/useShowsDatabase';
import { useClubStore } from '@/store/clubStore';
import { useWizardStore } from '@/store/wizardStore';
import { countLabel } from '@/utils/pluralize';
import { undoImport } from './draft';
import type { PremiumImport } from './types';
import { cancelPremiumUpload, uploadPremium, usePremiumUpload } from './upload';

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

export const PremiumImportCard: React.FC = () => {
  const clubId = useWizardStore(state => state.show.clubId);
  const record = useWizardStore(state => state.premiumImport);
  // Upload and undo are for the very start: nothing past Basics has been touched yet.
  const atStart = useWizardStore(state => state.completedSteps.length === 0);
  const cloneIdle = useWizardStore(state => state.cloneHydration.status === 'idle');
  // A cloned draft still copies its source's settings on save, so it takes no premium.
  const cloned = useWizardStore(state => Boolean(state.cloneSourceShowId));
  const club = useClubStore(state => state.clubs.find(c => c.id === clubId));
  const { status, fileName, code } = usePremiumUpload();
  const { data: shows, isLoading, isError } = useShowsQuery();
  const input = useRef<HTMLInputElement>(null);

  if (!features.premiumImport) return null;
  if (record) return <ImportSummary record={record} canUndo={atStart} />;

  // Only a first show: a club with one has Clone, which is the same job from better data.
  const firstShow = !isLoading && !isError && !shows?.some(show => show.clubId === clubId);
  if (
    status !== 'reading' &&
    (!club?.authorizedAt || !firstShow || !cloneIdle || cloned || !atStart)
  )
    return null;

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
        {status === 'failed' ? 'We could not read that PDF' : "Have last year's premium?"}
      </h3>
      <p className="text-sm text-muted-foreground">
        {status === 'failed'
          ? `${FAILURES[code] ?? 'Try another copy of the premium.'} Nothing was changed. You can fill in the form by hand.`
          : 'Upload it and we fill in what we can. You review it before the show is created. Filling in the form by hand works just as well.'}
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="touch"
          className="gap-2"
          onClick={() => input.current?.click()}
        >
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

function headline(record: PremiumImport): string {
  const unselectedJudges = record.judges.filter(judge => !judge.judgeId).length;
  const parts = [
    record.unmatchedClasses.length > 0 &&
      countLabel(record.unmatchedClasses.length, 'class', 'classes'),
    unselectedJudges > 0 && countLabel(unselectedJudges, 'judge'),
    record.feeNotes.length > 0 && countLabel(record.feeNotes.length, 'fee note'),
  ].filter(Boolean);
  if (parts.length === 0) return `Filled in from ${record.fileName}. Check it over.`;
  const total = record.unmatchedClasses.length + unselectedJudges + record.feeNotes.length;
  return `${parts.join(' and ')} ${total === 1 ? 'needs' : 'need'} attention`;
}

const ImportSummary: React.FC<{ record: PremiumImport; canUndo: boolean }> = ({
  record,
  canUndo,
}) => (
  <div className={box}>
    <h3 className="text-base font-semibold text-foreground">{headline(record)}</h3>
    {record.notes.map(note => (
      <p key={note} className="text-sm text-warning">
        {note}
      </p>
    ))}
    {record.filled.length > 0 && (
      <ul className="space-y-2">
        {record.filled
          .filter(filled => !filled.key.endsWith('Fee'))
          .map(filled => (
            <li key={filled.key} className="text-sm">
              <span className="font-medium text-foreground">
                {filled.label}: {filled.shown}
              </span>
              <span className="block text-muted-foreground">
                Needs review. Read as &ldquo;{filled.quote}&rdquo;. Check page {filled.page} of your
                PDF.
              </span>
            </li>
          ))}
      </ul>
    )}
    <p className="text-sm text-muted-foreground">
      Review before you create the show: fees (Entries step), judges (Officials step) and classes
      (Classes step). Enter this year&apos;s dates and event numbers.
    </p>
    {canUndo && (
      <Button type="button" variant="outline" size="touch" onClick={undoImport}>
        Undo upload
      </Button>
    )}
  </div>
);
