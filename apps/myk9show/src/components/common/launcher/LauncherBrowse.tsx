import { Command } from 'cmdk';
import { cn } from '@/lib/utils';
import type { LauncherLayout } from '@/features/command-menu/launcherModel';
import { LauncherRow } from './LauncherRow';
import type { LauncherGroupData } from './launcherTypes';

/** cmdk's heading element, at the 14px caption step (docs/INTENT.md: nothing below 14px). */
export const LAUNCHER_HEADING_CLASS =
  '[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground';

/** Literal classes, so Tailwind sees each one. Index is the column count. */
const GRID_COLUMNS = ['', 'sm:grid-cols-1', 'sm:grid-cols-2', 'sm:grid-cols-3'] as const;

/** One headed group of rows: a browse column's group, or a typed result's (MYK9-2764). */
export function LauncherGroup({
  group,
  testIdPrefix = 'header-action-group',
}: {
  group: LauncherGroupData;
  testIdPrefix?: string;
}) {
  return (
    <Command.Group
      heading={group.heading}
      className={LAUNCHER_HEADING_CLASS}
      data-testid={`${testIdPrefix}-${group.id}`}
    >
      {group.rows.map(row => (
        <LauncherRow key={row.id} row={row} />
      ))}
    </Command.Group>
  );
}

/**
 * The view before typing: the page's groups in columns that follow the content, then Create new.
 * On a desktop Create new is a quiet bar along the bottom; on a phone its rows end the sheet.
 */
export function LauncherBrowse({ layout }: { layout: LauncherLayout<LauncherGroupData> }) {
  const { columns, create } = layout;
  return (
    <>
      {columns.length > 0 && (
        <div
          className={cn('grid grid-cols-1 gap-x-4 gap-y-2', GRID_COLUMNS[columns.length])}
          data-testid="launcher-columns"
          data-columns={columns.length}
        >
          {columns.map(column => (
            <div key={column.map(group => group.id).join('|')} className="min-w-0">
              {column.map(group => (
                <LauncherGroup key={group.id} group={group} />
              ))}
            </div>
          ))}
        </div>
      )}
      {create && (
        <Command.Group
          heading={create.heading}
          className={cn(
            LAUNCHER_HEADING_CLASS,
            columns.length > 0 && 'mt-2 border-t border-border pt-1',
            // The bar: heading and items on one wrapping line from sm up.
            'sm:[&_[cmdk-group-items]]:flex sm:[&_[cmdk-group-items]]:flex-wrap sm:[&_[cmdk-group-items]]:gap-1'
          )}
          data-testid={`header-action-group-${create.id}`}
        >
          {create.rows.map(row => (
            <LauncherRow key={row.id} row={row} inline />
          ))}
        </Command.Group>
      )}
    </>
  );
}
