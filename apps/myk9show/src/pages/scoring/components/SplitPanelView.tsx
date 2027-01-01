import { useLayoutEffect, useMemo, useRef } from 'react';
import { Card } from '@/components/ui/card';
import { ClassEntryRow } from './ClassEntryRow';
import { EntryPanel, type SaveHandler } from './EntryPanel';
import { sortByExhibitorOrder } from '../paper-scoring-types';
import { nextUnscoredAfter } from '../paperScoresheetHelpers';
import type { ScoresheetSportType } from '@myk9/scoring-ui';
import type { ScoringEntry } from '../types';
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
  onDraftChange?: ((entry: ScoringEntry | null) => void) | undefined;
  /** A dog listed only for its unsaved input: not part of the class's progress. */
  heldEntryId?: string | undefined;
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
  onDraftChange,
  heldEntryId,
  unsentIds,
  isSaving,
  timeRule,
  sportType,
}: SplitPanelViewProps) {
  const sorted = useMemo(() => sortByExhibitorOrder(entries), [entries]);
  const selectedEntry = sorted.find(e => e.entryId === selectedEntryId) ?? null;
  const inClass = sorted.filter(entry => entry.entryId !== heldEntryId);
  const allEntriesScored = inClass.length > 0 && inClass.every(entry => entry.isScored);

  // On a phone the run list is a short box above the panel (MYK9-3902), so the dog being
  // scored is kept inside it. Only the list scrolls, never the page.
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const list = listRef.current;
    const row = list?.querySelector('[data-active="true"]');
    if (!list || !row) return;
    const box = list.getBoundingClientRect();
    const { top, bottom } = row.getBoundingClientRect();
    if (top < box.top) list.scrollTop -= box.top - top;
    else if (bottom > box.bottom) list.scrollTop += bottom - box.bottom;
  }, [selectedEntryId]);

  return (
    <div className="flex flex-col gap-4 md:h-full md:flex-row">
      <Card
        ref={listRef}
        data-testid="paper-run-list"
        className="max-h-56 shrink-0 overflow-y-auto p-2 space-y-1 md:max-h-none md:flex-1 md:shrink"
      >
        {sorted.map(entry => (
          <ClassEntryRow
            key={entry.entryId}
            entry={entry}
            isActive={entry.entryId === selectedEntryId}
            showPlacement={allEntriesScored}
            notSent={unsentIds?.has(entry.entryId)}
            onClick={() => onSelectEntry(entry.entryId)}
          />
        ))}
      </Card>

      {selectedEntry && (
        <Card className="w-full shrink-0 overflow-y-auto md:w-80" key={selectedEntry.entryId}>
          <EntryPanel
            entry={selectedEntry}
            settings={settings}
            onSave={onSave}
            onSaveAndNext={onSaveAndNext}
            onClearResult={onClearResult}
            onFormOpen={onFormOpen}
            onFormClose={onFormClose}
            onDraftChange={onDraftChange}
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
