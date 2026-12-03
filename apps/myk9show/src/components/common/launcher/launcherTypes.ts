import type { ReactNode } from 'react';
import type { SearchableRow } from '@/features/command-menu/launcherModel';

/** One launcher row, whatever it came from: a registry action, a place, or a record. */
export interface LauncherRowData extends SearchableRow {
  icon: ReactNode;
  /** The second line, when the label is not enough on its own. Not shown on a greyed row. */
  description?: string | undefined;
  /** Greyed, with this as its second line; selecting it does nothing. */
  disabledReason?: string | undefined;
  /** The registry's status pill ("2 urgent"), never on a greyed row. */
  badge?: string | undefined;
  badgeTone?: 'routine' | undefined;
  destructive?: boolean | undefined;
  /** A registered keyboard shortcut ("C D"), shown only when the row has no badge. */
  shortcut?: string | undefined;
  testId?: string | undefined;
  /** Absent on a greyed row. */
  select?: (() => void) | undefined;
}

/** One labelled group of rows in the browse view. */
export interface LauncherGroupData {
  id: string;
  heading: string;
  rows: LauncherRowData[];
}
