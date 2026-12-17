import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Printer } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { useTrialSecretaryOnlyReason } from '@/features/actions/TrialSecretaryAccessContext';
import {
  getCockpitEntryFormsHref,
  getCockpitPaperScoringHref,
  getShowHomeHref,
} from './cockpitRoutes';
import { PlacementNotices } from '@/features/placements/PlacementNotices';
import { useClassFinishedOnThisLaptop } from '@/features/placements/useClassFinishedOnThisLaptop';
import { FocusedClassResults } from './FocusedClassResults';
import { ClassActualStartEditor } from './ClassActualStartEditor';
import { ClassStepBar } from './ClassStepBar';
import { resolveClassStepAction, type ClassStepAction } from './classStepActions';
import {
  BUNDLED_DOCUMENTS,
  buildClassSteps,
  PRINT_BUNDLE_ID,
  type ClassStep,
} from './classStepBarModel';
import { NO_ENTRIES_DETAIL, noEntriesFix } from './classStepReadiness';
import { ClassPrintPanel } from './ClassPrintPanel';
import { CockpitPaperworkRow } from './CockpitPaperworkRow';
import { buildClassChecklist, summarizeClassChecklist } from './classChecklist';
import type { SecretaryCockpitClass, SecretaryCockpitPaperwork } from './secretaryCockpitTypes';

const HEADING_CLASS = 'text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground';

const NO_TICKS: ReadonlySet<string> = new Set();

const RESULT_SHEETS = new Set(['results-sheet', 'result-labels']);

export function ClassChecklistSection({
  showId,
  sourceClass,
  paperwork,
  timeZone,
  onCommand,
  printTrackingInUse,
  canManageShow,
  trialDate,
  classLabel,
  editingStart: controlledStart,
  onEditingStartChange,
  compact = false,
  aside,
}: {
  showId: string;
  sourceClass: SecretaryCockpitClass;
  paperwork: readonly SecretaryCockpitPaperwork[];
  timeZone: string;
  onCommand: (commandId: string) => void;
  /** From the cockpit snapshot (MYK9-1620). False drops "Not confirmed printed" on the rows. */
  printTrackingInUse: boolean;
  /** Class started opens the actual-start editor only for someone who can manage the show. */
  canManageShow: boolean;
  /** The trial's date, which the actual-start editor reads a typed clock time against. */
  trialDate: string;
  /**
   * The class's full label ("Container Novice A"), as its header says it. `sourceClass.name` drops
   * the section, so two sections of one trial would read alike in the Hide confirmation.
   */
  classLabel?: string | undefined;
  /**
   * The class whose actual-start editor is open. Held by the focused-class panel so the header's
   * Actual timing field opens the same editor the Class started step does.
   * Omit both and the section keeps the state itself.
   */
  editingStart?: string | null;
  onEditingStartChange?: (classId: string | null) => void;
  /**
   * The laptop's one-line next step above the entries (MYK9-2968): the print records wait behind
   * Show steps (or the next step's own Show print records) so the line stays one line.
   */
  compact?: boolean;
  /** The dog in the ring, at the end of the one-line next step. */
  aside?: ReactNode;
}) {
  // Keyed by class by the caller, so Show steps belongs to one class (MYK9-2380).
  const [stepsOpen, setStepsOpen] = useState(false);
  const returnTo = getShowHomeHref({
    showId,
    state: { statuses: [], focusedClassId: sourceClass.id },
  });
  const scoringHref = getCockpitPaperScoringHref({ classId: sourceClass.id, returnTo });
  const secretaryOnlyReason = useTrialSecretaryOnlyReason();
  const items = buildClassChecklist({ ...sourceClass, paperwork });
  const checklistIds = new Set<string>(items.map(item => item.id));
  const otherPaperwork = paperwork.filter(item => !checklistIds.has(item.reportId));
  const summary = summarizeClassChecklist(items);
  const stepSheets = items.filter(item => item.paperwork);
  // Sheets ticked for one batch, and the sheets the open print panel is showing. Print on a row
  // previews just that sheet; "Print selected" previews every ticked sheet in one panel. Both
  // belong to the class they were made for: this section stays mounted while the focused class
  // changes on desktop, and a selection made for one class must never print another.
  const classId = sourceClass.id;
  const [tickedFor, setTickedFor] = useState<{ classId: string; ids: ReadonlySet<string> }>({
    classId,
    ids: new Set(),
  });
  const [printFor, setPrintFor] = useState<{ classId: string; ids: readonly string[] } | null>(
    null
  );
  // A class change spends both for good (reset during render), so returning to the class later
  // does not bring an old selection back either.
  if (tickedFor.classId !== classId) setTickedFor({ classId, ids: NO_TICKS });
  if (printFor && printFor.classId !== classId) setPrintFor(null);
  const ticked: ReadonlySet<string> = tickedFor.classId === classId ? tickedFor.ids : NO_TICKS;
  const printIds = printFor?.classId === classId ? printFor.ids : null;
  const setPrintIds = (ids: readonly string[] | null) =>
    setPrintFor(ids === null ? null : { classId, ids });
  // The print records are open when the Print paperwork card asked for them (or the user opened
  // them); like the ticks, that belongs to one class and is spent on a class change.
  const [recordsFor, setRecordsFor] = useState<{ classId: string; open: boolean }>({
    classId,
    open: false,
  });
  if (recordsFor.classId !== classId) setRecordsFor({ classId, open: false });
  const recordsOpen = recordsFor.classId === classId && recordsFor.open;
  const recordsRef = useRef<HTMLDetailsElement>(null);
  const recordsSummaryRef = useRef<HTMLElement>(null);
  const recordsId = useId();
  // Each press of the card bumps the token; the effect runs after the open render, so the revealed
  // rows are what gets scrolled into view, and a second press scrolls again.
  const [recordsRequest, setRecordsRequest] = useState(0);
  const showRecords = () => {
    setRecordsFor({ classId, open: true });
    setRecordsRequest(count => count + 1);
  };
  useEffect(() => {
    if (recordsRequest === 0) return;
    recordsRef.current?.scrollIntoView?.({ block: 'nearest' });
    recordsSummaryRef.current?.focus();
  }, [recordsRequest]);
  const printable = paperwork.filter(item => Boolean(item.printHref));
  // A complete class shows its scores and its one post-and-print step here (MYK9-2693).
  // A class this laptop placed offline is finished before the server updates its status, and a
  // score undone since then reopens it even while the cached status still says complete (MYK9-3162).
  const finishedHere = useClassFinishedOnThisLaptop(showId, sourceClass.id);
  const finished =
    items.length > 0 && (finishedHere ?? sourceClass.lifecycle === 'complete') && canManageShow;
  // The one-line checklist keeps the records behind Show steps, so only where that button exists
  // (a class with steps); a cancelled class with paperwork shows them outright (MYK9-2968).
  const recordsBehindSteps = compact && items.length > 0;
  const [localStart, setLocalStart] = useState<string | null>(null);
  const editingStart = onEditingStartChange ? (controlledStart ?? null) : localStart;
  const setEditingStart = onEditingStartChange ?? setLocalStart;
  // Same reset as the ticks above: the editor must not reopen on returning to a class.
  if (!onEditingStartChange && localStart !== null && localStart !== classId) setLocalStart(null);
  const startStepRef = useRef<HTMLButtonElement>(null);
  // Where focus lands when the editor closes and no step control holds it (opened from Class
  // settings while the steps are hidden and Class started is not the Next step).
  const stepsToggleRef = useRef<HTMLButtonElement>(null);
  const labelFor = new Map<string, string>(items.map(item => [item.id, item.label]));
  const panelItems = printable
    .filter(item => printIds?.includes(item.reportId))
    .map(item => ({ ...item, label: labelFor.get(item.reportId) ?? item.label }));
  const tickedPrintable = printable.filter(item => ticked.has(item.reportId));
  const rowProps = (item: SecretaryCockpitPaperwork) =>
    item.printHref
      ? {
          onPrint: () => setPrintIds([item.reportId]),
          // The result sheets print on their own from the Results section above: the batch panel
          // would refuse them (MYK9-2693).
          ...(!RESULT_SHEETS.has(item.reportId) && {
            selected: ticked.has(item.reportId),
            onSelectedChange: (checked: boolean) =>
              setTickedFor(current => {
                const next = new Set(current.classId === classId ? current.ids : NO_TICKS);
                if (checked) next.add(item.reportId);
                else next.delete(item.reportId);
                return { classId, ids: next };
              }),
          }),
        }
      : {};

  // The three documents usually printed together lead the section and sit side by side; the
  // armband labels live outside the checklist and the two sheets inside it.
  const bundledIds: readonly string[] = BUNDLED_DOCUMENTS.map(doc => doc.reportId);
  const bundledRows = BUNDLED_DOCUMENTS.flatMap(doc => {
    const other = otherPaperwork.find(item => item.reportId === doc.reportId);
    if (other) return [{ key: other.reportId, item: other }];
    const sheet = stepSheets.find(step => step.id === doc.reportId);
    return sheet?.paperwork
      ? [{ key: sheet.id, item: { ...sheet.paperwork, label: sheet.label } }]
      : [];
  });
  const otherRest = otherPaperwork.filter(item => !bundledIds.includes(item.reportId));
  const sheetRest = stepSheets.filter(step => !bundledIds.includes(step.id));
  const renderRow = ({ key, item }: { key: string; item: SecretaryCockpitPaperwork }) => (
    <CockpitPaperworkRow
      key={key}
      item={item}
      timeZone={timeZone}
      onCommand={onCommand}
      printTrackingInUse={printTrackingInUse}
      {...rowProps(item)}
    />
  );

  // MYK9-2982: a class confirmed to have no entries has nothing to print; say so and, for someone
  // who can manage the show, link the step to Entry Forms on this class.
  const steps = buildClassSteps(items, paperwork).map<ClassStep>(step =>
    noEntriesFix(step, sourceClass)
      ? {
          ...step,
          detail: NO_ENTRIES_DETAIL,
          ...(canManageShow && {
            fix: {
              href: getCockpitEntryFormsHref({ showId, classId: sourceClass.id }),
              label: 'Open Entry Forms',
            },
          }),
        }
      : step
  );
  const actionFor = (step: ClassStep): ClassStepAction | null =>
    step.id === PRINT_BUNDLE_ID
      ? step.fix
        ? { kind: 'link', ...step.fix }
        : null
      : resolveClassStepAction(
          items.find(item => item.id === step.id)!,
          {
            paperwork,
            canManageShow,
            scoringHref,
            secretaryOnlyReason,
          }
        );

  return (
    <>
      {/* MYK9-3130: the reconnect notice stays reachable whatever state the server left the class in. */}
      {canManageShow && <PlacementNotices showId={showId} classId={classId} />}
      {items.length > 0 && (
        <section aria-labelledby="class-checklist-heading">
          <h3 id="class-checklist-heading" className="sr-only">
            Class checklist
          </h3>
          <ClassStepBar
            steps={steps}
            summary={summary}
            actionFor={actionFor}
            onPrint={reportId => setPrintIds([reportId])}
            onOpenRecords={showRecords}
            recordsId={recordsId}
            recordsOpen={recordsOpen}
            onEditStart={() => setEditingStart(classId)}
            editorTriggerRef={startStepRef}
            toggleRef={stepsToggleRef}
            quietNext={finished}
            readiness={sourceClass}
            compact={compact}
            aside={aside}
            expanded={stepsOpen}
            onExpandedChange={setStepsOpen}
          />
          {canManageShow && (
            <ClassActualStartEditor
              classId={classId}
              className={sourceClass.name}
              trialDate={trialDate}
              timeZone={timeZone}
              hasStart={Boolean(sourceClass.actualStart)}
              open={editingStart === classId}
              onOpenChange={next => {
                setEditingStart(next ? classId : null);
                // Closing (save, clear or cancel) hands the keyboard back to the step that opened it.
                if (!next) (startStepRef.current ?? stepsToggleRef.current)?.focus();
              }}
            />
          )}
        </section>
      )}
      {/* INTENT: a class is checked, posted and printed where it is run (MYK9-2693, decision 1).
          Its judge's initials stay on Results, once per judge per day (decision 2). */}
      {finished && (
        <FocusedClassResults
          showId={showId}
          classId={classId}
          className={classLabel ?? sourceClass.name}
          timeZone={timeZone}
          canPrintResults={printable.some(item => item.reportId === 'results-sheet')}
          onPrint={ids => setPrintIds(ids)}
        />
      )}
      {tickedPrintable.length > 0 && (
        <Button
          type="button"
          className="min-h-11 w-full sm:w-auto"
          onClick={() => setPrintIds(tickedPrintable.map(item => item.reportId))}
        >
          <Printer className="mr-2 h-4 w-4" aria-hidden="true" />
          {`Print selected (${tickedPrintable.length})`}
        </Button>
      )}
      {/* Armband labels first: exhibitors need them before check-in (owner, MYK9-1233). The
          sheets behind the steps keep their print record here (Undo, history, tick to print
          together), because the step bar only opens the preview. */}
      {(otherPaperwork.length > 0 || stepSheets.length > 0) &&
        (!recordsBehindSteps || stepsOpen || recordsOpen) && (
          <details
            id={recordsId}
            ref={recordsRef}
            className="group"
            open={recordsOpen}
            onToggle={event => setRecordsFor({ classId, open: event.currentTarget.open })}
          >
            <summary
              ref={recordsSummaryRef}
              className={`${HEADING_CLASS} flex min-h-11 cursor-pointer items-center`}
            >
              {otherPaperwork.length === 0
                ? 'Print records'
                : stepSheets.length === 0
                  ? `Other paperwork (${otherPaperwork.length})`
                  : `Other paperwork and print records (${otherPaperwork.length + stepSheets.length})`}
              <ChevronDown
                className="ml-2 h-4 w-4 -rotate-90 transition-transform group-open:rotate-0"
                aria-hidden="true"
              />
            </summary>
            <div className="mt-2 space-y-2">
              {bundledRows.map(renderRow)}
              {otherRest.map(item => renderRow({ key: item.reportId, item }))}
              {otherRest.length > 0 && sheetRest.length > 0 && (
                <p className="pt-1 text-xs font-medium text-muted-foreground">Print records</p>
              )}
              {sheetRest.map(item =>
                renderRow({
                  key: item.id,
                  item: { ...item.paperwork!, label: item.label },
                })
              )}
            </div>
          </details>
        )}
      <ClassPrintPanel
        open={printIds !== null && panelItems.length > 0}
        showId={showId}
        trialId={sourceClass.trialId}
        classId={sourceClass.id}
        classLabel={classLabel ?? sourceClass.name}
        items={panelItems}
        onClose={() => {
          setPrintIds(null);
          setTickedFor(current => ({
            classId,
            ids: new Set(
              [...(current.classId === classId ? current.ids : NO_TICKS)].filter(
                id => !printIds?.includes(id)
              )
            ),
          }));
        }}
      />
    </>
  );
}
