import { isResultFinal } from '@myk9/core';
import type { DbClass, DbEntry } from '@/types/database-mappings';
import type { ShowJudgeAssignment } from '@/types/judge-types';
import type { ReportScope } from '@/lib/reports/types';
import { isListedOnReport, reportEntryOutcome } from '@/lib/reports/akcReportAccounting';

import {
  buildPaperworkClassFacts,
  paperworkEntryInScope,
} from '../../../../../../supabase/functions/_shared/paperwork/rowDescriptors.ts';
import { isReportEntryHeld } from '@/pages/secretary/ReportsPage/reportHeldEntries';
import { withPaperworkJudge } from './paperworkClassJudge';
import {
  buildPrintedSheetDescriptor,
  isPrintedSheetReportId,
  type PrintedSheetRows,
} from './printedSheetDescriptor';
import { buildResultPaperworkDescriptor, type PaperworkDescriptor } from './paperworkPrintState';

/**
 * A NUMERIC column reaches this file as a number from one read path and as its text from another
 * (Reports reads `mapReplicatedEntryToDbRow` rows as stored; Results and Overview read
 * `toSecretaryEntry` rows, which coerce). The fingerprint hashes the facts' text, so `"42.31"` and
 * `42.31` would make a just-recorded print read as stale on the other page (MYK9-1031).
 */
function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * The placement a printed sheet shows. A tie a laptop placed itself and still awaiting its coin
 * flip prints unplaced (`withLocalPlacementRows`), so the fingerprint must hash it unplaced too, or
 * a reprint after reconnecting reads as changed (MYK9-3162).
 */
function printedPlacement(entry: {
  final_placement?: unknown;
  placement_unplaced_on_print?: unknown;
}): number | null {
  return entry.placement_unplaced_on_print === true ? null : numberOrNull(entry.final_placement);
}

export function buildReportPaperworkDescriptor(input: {
  reportId: string;
  scope: ReportScope;
  classes: readonly DbClass[];
  entries: readonly DbEntry[];
  /** `show.assignedJudges`: the sheet's judge fallback, so the fingerprint hashes the printed name. */
  assignedJudges: ReadonlyArray<ShowJudgeAssignment> | undefined;
  /**
   * The check-in sheet and scoresheet hash what they print, from the rows the PDF is built from
   * (MYK9-2103); without them those two reports have no descriptor. The results reports read
   * `classes` and `entries`.
   */
  printedSheets?: PrintedSheetRows | undefined;
}): PaperworkDescriptor | null {
  if (isPrintedSheetReportId(input.reportId)) {
    // An empty descriptor (nothing prints) is returned as is: it compares against a record, and
    // the paths that record refuse it (`isEmptyDescriptor`).
    return input.printedSheets
      ? buildPrintedSheetDescriptor({
          reportId: input.reportId,
          scope: input.scope,
          rows: input.printedSheets,
          assignedJudges: input.assignedJudges,
        })
      : null;
  }
  const classes = withPaperworkJudge(input.classes, input.assignedJudges);
  const inScope = input.entries.filter(entry => paperworkEntryInScope(entry, input.scope, classes));
  // The results sheet prints only the dogs the AKC XML lists (and no held entry), so only those
  // are fingerprinted: a draft entry changes nothing printed, a released hold adds a dog.
  const selected =
    input.reportId === 'results-sheet'
      ? inScope.filter(entry =>
          isListedOnReport({
            resultText: entry.result_status,
            ...(entry.entry_status ? { entryStatus: entry.entry_status } : {}),
            checkInStatus: entry.check_in_status,
            finalPlacement: printedPlacement(entry),
            leftBeforeAcceptance: entry.left_before_acceptance === true,
            awaitingRegistrationNumber: isReportEntryHeld(entry),
          })
        )
      : inScope;
  if (selected.length === 0) return null;
  const classById = new Map(classes.map(classItem => [classItem.id, classItem] as const));
  const baseClassFacts = buildPaperworkClassFacts(selected, classById);
  // MYK9-2763: the results sheet's title flips to "Results" once the judge has initialled, so a
  // print made before that (or after an Undo) is out of date. Only the results sheet changes:
  // the labels print no title.
  const classFacts =
    input.reportId === 'results-sheet'
      ? baseClassFacts.map(item => {
          const classItem = classById.get(item.classId);
          return {
            ...item,
            facts: {
              ...item.facts,
              resultFinal: isResultFinal(
                classItem?.results_released_at,
                classItem?.judge_signed_off_at
              ),
            },
          };
        })
      : baseClassFacts;

  if (input.reportId === 'results-sheet' || input.reportId === 'result-labels') {
    return buildResultPaperworkDescriptor(
      input.reportId,
      input.scope,
      selected.map(entry => {
        // Only the results sheet prints the element time; labels do not, so they ignore it.
        const elementTimeSeconds =
          input.reportId === 'results-sheet' ? numberOrNull(entry.element_time_seconds) : null;
        return {
          entryId: entry.id,
          classId: entry.class_id ?? '',
          dogId: entry.dog_id ?? '',
          armband: entry.armband == null ? null : Number(entry.armband),
          resultStatus: entry.result_status,
          placement: printedPlacement(entry),
          searchTimeSeconds: numberOrNull(entry.search_time_seconds),
          ...(elementTimeSeconds !== null ? { elementTimeSeconds } : {}),
          totalFaults: numberOrNull(entry.total_faults),
          ...(input.reportId === 'results-sheet'
            ? {
                sheetOutcome: reportEntryOutcome({
                  resultText: entry.result_status,
                  ...(entry.entry_status ? { entryStatus: entry.entry_status } : {}),
                  checkInStatus: entry.check_in_status,
                  finalPlacement: printedPlacement(entry),
                }),
              }
            : {}),
          trialId: classById.get(entry.class_id ?? '')?.trial_id ?? undefined,
        };
      }),
      classFacts
    );
  }

  return null;
}
