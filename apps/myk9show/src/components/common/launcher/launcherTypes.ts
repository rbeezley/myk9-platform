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
  testId?: string | undefined;
  /** Absent on a greyed row. */
  select?: (() => void) | undefined;
  /** Left out of the browse view; typed results and My Tools still offer it (MYK9-3660). */
  typedOnly?: true;
  /** The tool id she may star into My Tools (MYK9-3255); absent on rows that cannot be starred. */
  favoriteId?: string | undefined;
  /** The greyed reason is her role here, not the show's state now: My Tools leaves it out. */
  roleLocked?: true | undefined;
  /** In My Tools now; drawn as a filled star and said as "In My Tools". */
  starred?: boolean | undefined;
  /** The star beside the row (pointer and touch): toggles without opening the tool. */
  toggleFavorite?: (() => void) | undefined;
}

/** One labelled group of rows in the browse view. */
export interface LauncherGroupData {
  id: string;
  heading: string;
  rows: LauncherRowData[];
  /** The rows act on the open show (its tools, its entries); a typed result names that show. */
  showScoped?: boolean | undefined;
}
