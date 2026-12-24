import {
  isUnsetJudgeName,
  judgeSortValue,
  judgeNameOrUnsetLabel,
  UNSET_JUDGE_STORED_TEXT,
} from '@/utils/classJudgeDisplay';
import { StatusBadge, getStatusDescriptor } from '@/components/status';
import { shouldShowSection } from '@/components/classes/ClassDetailsMain.helpers';
import { compareClockTimes } from '@myk9/core';
import { buildFullClassLabel } from '@/features/_shared/classLabel';
import { compareLevels } from '@/utils/schedule-summary';
import { pastClassStatusLabel } from '@/utils/pastClassStatus';
import type { ColumnDef } from '@/components/ui/data-table';
import type { ClassInfo } from './classInfo';

/** "Novice A": the level and, when the class has one, its section. */
function levelLabel(cls: ClassTableRow): string {
  return buildFullClassLabel(
    { level: cls.level, section: shouldShowSection(cls) ? cls.section : '' },
    '',
    cls.level
  );
}

// The Time column sorts through the one clock-time order in @myk9/core: two unscheduled
// classes compare equal and an unscheduled class sorts after a scheduled one.
export { compareClockTimes };

export interface ClassTableRow extends ClassInfo {
  trialLabel: string;
}

/** The words the Status column shows, also used by the CSV export (MYK9-3464). */
export function classStatusText(cls: ClassInfo): string {
  return pastClassStatusLabel(cls) ?? getStatusDescriptor('class', cls.status).label;
}

interface ClassColumnOptions {
  hideRing: boolean;
}

/**
 * The public / exhibitor Classes table's columns. Managing classes is the show home's schedule
 * (Select classes, MYK9-1324), so this table only reads.
 */
export function buildClassesTabColumns({
  hideRing,
}: ClassColumnOptions): ColumnDef<ClassTableRow, unknown>[] {
  const cols: ColumnDef<ClassTableRow, unknown>[] = [];
  cols.push(
    {
      accessorKey: 'trialLabel',
      header: 'Trial',
      meta: { responsiveHide: 'md' as const },
    },
    {
      accessorKey: 'element',
      header: 'Element',
      // The "My entry" badge is shown beside the element, so it is part of what the column shows.
      meta: {
        searchValue: (row: unknown) => {
          const cls = row as ClassTableRow;
          return cls.userHasEntry ? `${cls.element} My entry` : cls.element;
        },
      },
      cell: ({ row }) => (
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span>{row.original.element}</span>
          {row.original.userHasEntry && (
            <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              My entry
            </span>
          )}
        </div>
      ),
    },
    {
      accessorKey: 'level',
      header: 'Level',
      // Shown as "Novice A": the level and its section.
      meta: {
        searchValue: (row: unknown) => {
          return levelLabel(row as ClassTableRow);
        },
      },
      sortingFn: (rowA, rowB) => compareLevels(rowA.original.level, rowB.original.level),
      // One text node, so the label reads "Novice A" to search, copy and screen readers.
      cell: ({ row }) => levelLabel(row.original),
    },
    {
      id: 'judgeName',
      accessorFn: row => judgeSortValue(row.judgeName),
      sortUndefined: 'last' as const,
      header: 'Judge',
      meta: {
        responsiveHide: 'md' as const,
        // An unassigned class shows "No judge yet"; search finds that label and the stored "TBD".
        searchValue: (row: unknown) => {
          const { judgeName } = row as ClassTableRow;
          return isUnsetJudgeName(judgeName)
            ? `${judgeNameOrUnsetLabel(judgeName, { compact: true })} ${UNSET_JUDGE_STORED_TEXT}`
            : judgeName;
        },
      },
      // Display only: the cell says "No judge yet" (short form, this column is narrow).
      cell: ({ row }) => (
        <span className="text-muted-foreground">
          {judgeNameOrUnsetLabel(row.original.judgeName, { compact: true })}
        </span>
      ),
    },
    {
      accessorKey: 'time',
      header: 'Time',
      // "9:00 AM" sorts after "10:00 AM" as text; sort by clock time, unscheduled last.
      sortingFn: (rowA, rowB) => compareClockTimes(rowA.original.time, rowB.original.time),
      meta: { responsiveHide: 'sm' as const },
    }
  );

  if (!hideRing) {
    cols.push({
      accessorKey: 'ring',
      header: 'Ring',
      meta: { responsiveHide: 'sm' as const },
    });
  }

  cols.push(
    {
      accessorKey: 'status',
      header: 'Status',
      // Shown as "Not started" for a stored "Scheduled".
      meta: {
        searchValue: (row: unknown) => classStatusText(row as ClassTableRow),
      },
      cell: ({ row }) => (
        <StatusBadge
          family="class"
          status={row.original.status}
          label={classStatusText(row.original)}
          className="px-2 py-0.5 rounded text-xs font-medium"
          variant="outline"
        />
      ),
    },
    {
      accessorKey: 'entryCount',
      header: 'Entries',
      cell: ({ row }) => row.original.entryCount ?? '—',
    }
  );

  return cols;
}
