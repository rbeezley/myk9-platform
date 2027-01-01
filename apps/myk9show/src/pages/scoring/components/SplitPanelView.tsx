import { useMemo } from 'react';
import { Card } from '@/components/ui/card';
import { ClassEntryRow } from './ClassEntryRow';
import { EntryPanel, type SaveHandler } from './EntryPanel';
import { sortByExhibitorOrder } from '../paper-scoring-types';
import { nextUnscoredAfter } from '../paperScoresheetHelpers';
import type { ScoresheetSportType } from '@myk9/scoring-ui';
import type { ScoringEntry } from '../types';
import type { PaperDraftStore } from '../hooks/usePaperDrafts';
import type { DeskTimeRule, SessionSettings } from '../paper-scoring-types';

interface SplitPanelViewProps {
  entries: ScoringEntry[];
  settings: SessionSettings;
  selectedEntryId: string | null;
  onSelectEntry: (entryId: string | null) => void;
  onSave: SaveHandler;
  onSaveAndNext: SaveHandler;
  onClearResult?: (() => void | Promise<boolean>) | undefined;
  onFormOpen?: ((entryId: string, stamp: string | undefined, pulled?: number) => void) | undefined;
  onFormClose?: (() => void) | undefined;
  /** Keeps each dog's unsaved input while its form is away. */
  drafts?: PaperDraftStore | undefined;
  /** Dogs listed only for their unsaved input: not part of the class's progress. */
  heldIds?: ReadonlySet<string> | undefined;
  /** Dogs with something entered and not saved. */
  draftIds?: ReadonlySet<string> | undefined;
  /** Dogs whose score has not reached the server. */
  unsentIds?: ReadonlySet<string> | undefined;
  isSaving: boolean;
  timeRule?: DeskTimeRule | undefined;
  sportType?: ScoresheetSportType | null | undefined;
}

export function SplitPanelView({
  entries,
  settings,
  selectedEntryId,
  onSelectEntry,
  onSave,
  onSaveAndNext,
  onClearResult,
  onFormOpen,
  onFormClose,
  drafts,
  heldIds,
  unsentIds,
  draftIds,
  isSaving,
  timeRule,
  sportType,
}: SplitPanelViewProps) {
  const sorted = useMemo(() => sortByExhibitorOrder(entries), [entries]);
  const selectedEntry = sorted.find(e => e.entryId === selectedEntryId) ?? null;
  const inClass = sorted.filter(entry => !heldIds?.has(entry.entryId));
  const allEntriesScored = inClass.length > 0 && inClass.every(entry => entry.isScored);

  return (
    <div className="flex gap-4 h-full">
      <Card className="flex-1 overflow-y-auto p-2 space-y-1">
        {sorted.map(entry => (
          <ClassEntryRow
            key={entry.entryId}
            entry={entry}
            isActive={entry.entryId === selectedEntryId}
            showPlacement={allEntriesScored}
            notSent={unsentIds?.has(entry.entryId)}
            notSaved={draftIds?.has(entry.entryId)}
            onClick={() => onSelectEntry(entry.entryId)}
          />
        ))}
      </Card>

      {selectedEntry && (
        <Card className="w-80 shrink-0 overflow-y-auto" key={selectedEntry.entryId}>
          <EntryPanel
            entry={selectedEntry}
            settings={settings}
            onSave={onSave}
            onSaveAndNext={onSaveAndNext}
            onClearResult={onClearResult}
            onFormOpen={onFormOpen}
            onFormClose={onFormClose}
            drafts={drafts}
            onClose={() => onSelectEntry(null)}
            hasNext={nextUnscoredAfter(entries, selectedEntry.entryId) !== null}
            isSaving={isSaving}
            timeRule={timeRule}
            sportType={sportType}
          />
        </Card>
      )}
    </div>
  );
}
