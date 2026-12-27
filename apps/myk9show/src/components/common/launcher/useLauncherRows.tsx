import { useCallback, useMemo, startTransition, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Building,
  Calendar,
  ClipboardList,
  Dog,
  LayoutDashboard,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { PERMISSIONS, UserRole } from '@/types/auth-types';
import { useCurrentActions } from '@/features/actions/useCurrentActions';
import { ACTION_ICONS } from '@/features/actions/actionIcons';
import type { AppAction } from '@/features/actions/actionRegistry';
import { useCommandMenuContext } from '@/features/command-menu/commandMenuContextStore';
import { buildContextualNavigationCommands } from '@/features/command-menu/contextualCommands';
import {
  CREATE_GROUP_ID,
  groupRankedRows,
  launcherMatch,
  MAX_DATA_RESULTS,
  rankLauncherRows,
} from '@/features/command-menu/launcherModel';
import { useRosterWanted } from './useRosterWanted';
import { useCommandPaletteData } from '@/components/common/useCommandPaletteData';
import {
  ENTRY_ROW_PREFIX,
  useLauncherEntryRows,
  type LauncherEntriesStatus,
} from './useLauncherEntryRows';
import type { LauncherGroupData, LauncherRowData } from './launcherTypes';
import { isFavoriteEligible } from '@/features/command-menu/showToolFavorites';

const ICON_CLASS = 'h-5 w-5';

function iconOf(Icon: LucideIcon): ReactNode {
  return <Icon className={ICON_CLASS} aria-hidden="true" />;
}

/** The fields an optional value may add, kept out of the object when absent. */
function optional<K extends string, V>(key: K, value: V | undefined): Partial<Record<K, V>> {
  return value === undefined || value === '' ? {} : ({ [key]: value } as Record<K, V>);
}

interface PlaceDef {
  id: string;
  label: string;
  description: string;
  href: string;
  icon: LucideIcon;
  keywords: string[];
}

/**
 * The places the side menu already lists. Found by typing only (owner, 2026-12-03): the browse view
 * opens on the page's actions. "People", the word the side menu and ui-vocabulary use (MYK9-2755).
 */
const PLACES: readonly PlaceDef[] = [
  {
    id: 'nav-dogs',
    label: 'Dogs',
    description: 'View all dogs',
    href: '/dogs',
    icon: Dog,
    keywords: ['dogs', 'pets', 'animals'],
  },
  {
    id: 'nav-people',
    label: 'People',
    description: 'View all people',
    href: '/people',
    icon: Users,
    keywords: ['people', 'contacts', 'owners', 'users'],
  },
  {
    id: 'nav-shows',
    label: 'Shows',
    description: 'View all shows',
    href: '/shows',
    icon: Calendar,
    keywords: ['shows', 'events', 'competitions'],
  },
  {
    id: 'nav-clubs',
    label: 'Clubs',
    description: 'View all clubs',
    href: '/clubs',
    icon: Building,
    keywords: ['clubs', 'organizations'],
  },
  {
    // A place, not an action (CRUD standard decision 6).
    id: 'nav-show-management',
    label: 'Home',
    description: 'Your shows as secretary',
    href: '/secretary/dashboard',
    icon: LayoutDashboard,
    keywords: ['secretary', 'dashboard', 'manage', 'show management', 'my shows'],
  },
];

/** Typed places and a registered page's lists share one heading; records another (MYK9-2764). */
const GO_TO_GROUP = { id: 'go-to', heading: 'Go to' } as const;
const ENTRIES_GROUP = { id: 'show-entries', heading: 'Entries in this show' } as const;
const RECORDS_GROUP = { id: 'records', heading: 'Dogs, people, shows and clubs' } as const;

export interface LauncherRows {
  /** The page's action groups, in menu order, for the browse view. */
  groups: LauncherGroupData[];
  /**
   * Typed results under their headings (MYK9-2764): each action keeps its own group, places sit
   * under Go to, records under their own. Labels that start with the query come first, grouped;
   * then the rest, grouped, so a heading may appear twice. Empty while the query is empty.
   */
  results: LauncherGroupData[];
  /** Whether this show's entries could be searched; 'loading' and 'error' are not "no match". */
  entriesStatus: LauncherEntriesStatus;
  /** The viewer manages the open show, so its menu is the show's tools: My Tools applies. */
  isShowToolsMenu: boolean;
  /** The show the page's rows act on, when the viewer manages it. */
  showName: string | undefined;
  showDates: string | undefined;
}

/**
 * Every row the launcher can show. The page's actions come from `useCurrentActions`, the one list
 * the registry resolves (MYK9-630), greyed items included with their reason (MYK9-2754). Places,
 * a registered page's filtered lists and records are search-only.
 */
export function useLauncherRows(
  search: string,
  onOpenChange: (open: boolean) => void,
  /** Whether the launcher is showing; the dog roster read waits for the first open. */
  open = true
): LauncherRows {
  const navigate = useNavigate();
  const { userWithRoles, hasPermission } = useAuthContext();
  const { groups: actionGroups, route, showName, showDates, isShowToolsMenu } = useCurrentActions();
  const postShowId = route?.kind === 'show' ? route.showId : undefined;
  const context = useCommandMenuContext();

  const roles = userWithRoles?.roles ?? [];
  // /secretary/dashboard is gated on SECRETARY or SITE_ADMIN.
  const isShowManagementStaff =
    roles.includes(UserRole.SECRETARY) || roles.includes(UserRole.SITE_ADMIN);
  const canBrowsePeople =
    hasPermission(PERMISSIONS.USER_READ) ||
    roles.includes(UserRole.SECRETARY) ||
    roles.includes(UserRole.SITE_ADMIN);

  /** Runs a row's act and closes the launcher, as one transition. */
  const choose = useCallback(
    (act: () => void) => () =>
      startTransition(() => {
        act();
        onOpenChange(false);
      }),
    [onOpenChange]
  );

  const allGroups = useMemo<LauncherGroupData[]>(() => {
    const toRow = (action: AppAction): LauncherRowData[] => {
      const { href, run, disabledReason } = action;
      // A registry item with neither a place nor an act is a bug: no dead row.
      if (!disabledReason && href === undefined && !run) return [];
      return [
        {
          id: action.id,
          kind: 'action',
          label: action.label,
          keywords: [
            ...(action.aliases ?? []),
            ...(action.description ? [action.description] : []),
          ],
          icon: iconOf(ACTION_ICONS[action.icon]),
          testId: `launcher-action-${action.id}`,
          ...optional('description', action.description),
          ...optional('disabledReason', disabledReason),
          ...optional('badge', action.badge),
          ...optional('badgeTone', action.badgeTone),
          ...optional('destructive', action.destructive),
          ...optional('typedOnly', action.typedOnly),
          // A show tool she may star into My Tools (MYK9-3255), on the show's own menu only.
          ...(isShowToolsMenu && !action.typedOnly && isFavoriteEligible(action)
            ? { favoriteId: action.id }
            : {}),
          ...optional('roleLocked', action.roleLocked),
          ...(disabledReason
            ? {}
            : {
                select: choose(() => {
                  if (href !== undefined) navigate(href);
                  else run?.();
                }),
              }),
        },
      ];
    };
    return actionGroups
      .map(group => ({ id: group.id, heading: group.heading, rows: group.actions.flatMap(toRow) }))
      .filter(group => group.rows.length > 0);
  }, [actionGroups, choose, navigate, isShowToolsMenu]);

  // The browse view leaves out the rows that only a search should find (MYK9-3656).
  const groups = useMemo(
    () =>
      allGroups
        .map(group => ({ ...group, rows: group.rows.filter(row => !row.typedOnly) }))
        .filter(group => group.rows.length > 0),
    [allGroups]
  );

  const places = useMemo<LauncherRowData[]>(() => {
    return [
      ...PLACES.filter(
        place =>
          (place.id !== 'nav-people' || canBrowsePeople) &&
          (place.id !== 'nav-show-management' || isShowManagementStaff)
      ).map((place): LauncherRowData => ({
        id: place.id,
        kind: 'navigation',
        label: place.label,
        description: place.description,
        keywords: place.keywords,
        icon: iconOf(place.icon),
        select: choose(() => navigate(place.href)),
      })),
    ];
  }, [canBrowsePeople, choose, isShowManagementStaff, navigate]);

  // The filtered lists a registered page offers (Entry Forms' queues), found by typing.
  const contextual = useMemo<LauncherRowData[]>(
    () =>
      buildContextualNavigationCommands(context).map(command => ({
        id: command.id,
        kind: 'navigation',
        label: command.label,
        keywords: [...(command.aliases ?? []), ...(command.sublabel ? [command.sublabel] : [])],
        icon: iconOf(command.href ? ClipboardList : ArrowRight),
        ...optional('description', command.sublabel),
        select: choose(() => {
          if (command.href) navigate(command.href);
          else void command.run?.();
        }),
      })),
    [choose, context, navigate]
  );

  const rosterWanted = useRosterWanted(open);
  const records = useCommandPaletteData(canBrowsePeople, navigate, onOpenChange, rosterWanted);
  const { rows: entryRows, status: entriesStatus } = useLauncherEntryRows(
    postShowId,
    search,
    onOpenChange
  );
  const recordRows = useMemo<LauncherRowData[]>(
    () =>
      records.map(record => ({
        id: record.id,
        kind: 'data',
        label: record.title,
        keywords: [...(record.keywords ?? []), ...(record.subtitle ? [record.subtitle] : [])],
        icon: record.icon,
        ...optional('description', record.subtitle),
        select: record.action,
      })),
    [records]
  );

  // Which heading each action row sits under, for the typed results.
  const actionGroup = useMemo(
    () =>
      new Map(
        allGroups.flatMap(group =>
          group.rows.map(row => [row.id, { id: group.id, heading: group.heading }] as const)
        )
      ),
    [allGroups]
  );

  // The groups whose rows act on the open show: its tool groups, not the global Create new.
  const showToolGroupIds = useMemo(
    () =>
      new Set(
        isShowToolsMenu
          ? allGroups.filter(group => group.id !== CREATE_GROUP_ID).map(group => group.id)
          : []
      ),
    [allGroups, isShowToolsMenu]
  );

  const results = useMemo<LauncherGroupData[]>(() => {
    if (!search.trim()) return [];
    // Entries (at most three, capped in their hook) and directory records each keep their own
    // limit, so a dog with several entries never pushes its profile out of the results.
    let records = 0;
    const ranked = rankLauncherRows(
      [
        ...allGroups.flatMap(group => group.rows),
        ...contextual,
        ...places,
        ...entryRows,
        ...recordRows,
      ],
      search,
      Number.POSITIVE_INFINITY
    ).filter(
      row =>
        row.kind !== 'data' || row.id.startsWith(ENTRY_ROW_PREFIX) || ++records <= MAX_DATA_RESULTS
    );
    // Prefix matches form the first band, so they stay on top once grouped.
    return groupRankedRows(
      ranked,
      row => {
        if (row.id.startsWith(ENTRY_ROW_PREFIX)) return ENTRIES_GROUP;
        return row.kind === 'data' ? RECORDS_GROUP : (actionGroup.get(row.id) ?? GO_TO_GROUP);
      },
      row => (launcherMatch(row, search)?.prefix ? 0 : 1)
    ).map(({ id, group, rows }) => ({
      id,
      heading: group.heading,
      rows,
      // The open show's own tools and entries; Create new, places and records are global, so they
      // never carry the show's name (MYK9-3316).
      ...(showName && (group.id === ENTRIES_GROUP.id || showToolGroupIds.has(group.id))
        ? { showScoped: true }
        : {}),
    }));
  }, [
    actionGroup,
    allGroups,
    contextual,
    entryRows,
    places,
    recordRows,
    search,
    showName,
    showToolGroupIds,
  ]);

  return { groups, results, entriesStatus, showName, showDates, isShowToolsMenu };
}
