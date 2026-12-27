import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuthContext } from '@/hooks/useAuthContext';
import { useOnlineStatus } from '@/lib/networkUtils';
import { MY_TOOLS_GROUP_ID } from '@/features/command-menu/launcherModel';
import {
  favoriteButtonLabel,
  favoriteChangeMessage,
  MY_TOOLS_HEADING,
  MY_TOOLS_VALUE_PREFIX,
  resolveMyTools,
} from '@/features/command-menu/showToolFavorites';
import {
  favoritesNeedSync,
  followOtherTabs,
  readDeviceFavorites,
  useShowToolFavoritesStore,
} from '@/features/command-menu/showToolFavoritesStore';
import type { LauncherGroupData, LauncherRowData } from './launcherTypes';

/** How long the confirmation line stays before it clears. */
const MESSAGE_MS = 4000;
/** A burst of stars is sent once, shortly after the last. */
const SYNC_DELAY_MS = 800;
const FIRST_USE_TIP = 'Star a tool to keep it at the top.';
const NONE: readonly string[] = [];

export interface MyTools {
  /** The browse groups, My Tools first when she has any here, every tool row with its star. */
  groups: LauncherGroupData[];
  /** The typed results, each match once, with its star. */
  results: LauncherGroupData[];
  /** The first-use tip, until her first star. */
  tip: string | undefined;
  /** The confirmation line, also what the screen reader hears. */
  message: string;
  /** The button beside search: its words, and whether a show tool is highlighted. */
  button: { label: string; enabled: boolean } | null;
  /** Stars or unstars the highlighted tool (the button and Alt+S). */
  toggleSelected: () => void;
}

interface UseMyToolsArgs {
  groups: LauncherGroupData[];
  results: LauncherGroupData[];
  open: boolean;
  isShowToolsMenu: boolean;
  typing: boolean;
  /** The highlighted row's cmdk value. */
  selected: string;
  /** Moves the highlight without choosing the row; false when that row is not on screen. */
  moveSelection: (value: string) => boolean;
}

/**
 * My Tools in the launcher (MYK9-3255): decorates the show tool rows with their stars, builds the
 * strip from her saved list, and owns the one confirmation line. The strip is the list as it stood
 * when the menu opened: a new star joins it on the next open, so nothing moves under her pointer,
 * while a removal applies at once and the highlight moves to the next favorite. The one exception is
 * a device with no saved list, where the account's list fills the strip when it arrives (MYK9-3551).
 */
export function useMyTools({
  groups,
  results,
  open,
  isShowToolsMenu,
  typing,
  selected,
  moveSelection,
}: UseMyToolsArgs): MyTools {
  const { user } = useAuthContext();
  const userId = user?.id ?? null;
  const online = useOnlineStatus();
  const load = useShowToolFavoritesStore(state => state.load);
  const toggle = useShowToolFavoritesStore(state => state.toggle);
  const sync = useShowToolFavoritesStore(state => state.sync);
  const favorites = useShowToolFavoritesStore(state => state.favorites);
  const loadedFor = useShowToolFavoritesStore(state => state.userId);
  // Until the store has her list, read the device copy directly, so a menu that is open from its
  // first render still starts with her strip.
  const deviceCopy = useMemo(
    () => (userId && loadedFor !== userId ? readDeviceFavorites(userId) : null),
    [userId, loadedFor]
  );
  const current = loadedFor === userId ? favorites : deviceCopy;
  const ids: readonly string[] = current?.ids ?? NONE;

  useEffect(() => load(userId), [load, userId]);
  // A list another tab saves reaches this one at once, before the menu next opens here.
  useEffect(() => followOtherTabs(), []);

  // Ask the account only when the show's menu opens online: once a session, or with a change unsent.
  useEffect(() => {
    if (
      open &&
      isShowToolsMenu &&
      online &&
      favoritesNeedSync(useShowToolFavoritesStore.getState())
    ) {
      void sync();
    }
  }, [open, isShowToolsMenu, online, sync, loadedFor]);

  // The strip's list as it stood when the menu opened. A device that has never had a list opens with
  // none, so the account's answer fills the strip once, unless she has starred here meanwhile.
  const neverSaved = !current?.changedAt;
  const [message, setMessage] = useState('');
  const [shown, setShown] = useState<readonly string[]>(ids);
  const [wasOpen, setWasOpen] = useState(open);
  const [awaitingList, setAwaitingList] = useState(open && neverSaved);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      setShown(ids);
      setAwaitingList(neverSaved);
    } else setMessage('');
  } else if (open && awaitingList && !neverSaved && !current?.pending) {
    setShown(ids);
    setAwaitingList(false);
  }

  const messageTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const syncTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (messageTimer.current) clearTimeout(messageTimer.current);
      if (syncTimer.current) clearTimeout(syncTimer.current);
    },
    []
  );

  // The strip and every row as last rendered, for placing the highlight after an unstar.
  const stripRows = useRef<readonly LauncherRowData[]>([]);
  const rowIds = useRef<readonly string[]>([]);
  const typingNow = useRef(typing);

  // Where the highlight goes when the row it was on left the strip: the first of these that is on
  // screen, else the first row that is (a phone folds most groups). cmdk answers a lost row by
  // selecting its first item in a render of its own, so the move waits for that to be done.
  const nextSelection = useRef<readonly string[] | null>(null);
  const moveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    const candidates = nextSelection.current;
    if (candidates === null) return;
    nextSelection.current = null;
    if (moveTimer.current) clearTimeout(moveTimer.current);
    moveTimer.current = setTimeout(() => {
      moveTimer.current = null;
      // She started typing meanwhile: the highlight is the search's now.
      if (typingNow.current) return;
      for (const value of [...candidates, ...rowIds.current]) {
        if (moveSelection(value)) return;
      }
    }, 0);
  });
  useEffect(
    () => () => {
      if (moveTimer.current) clearTimeout(moveTimer.current);
    },
    []
  );

  const toggleRow = useCallback(
    (row: LauncherRowData) => {
      const id = row.favoriteId;
      if (!id) return;
      const added = toggle(id);
      setAwaitingList(false);
      setMessage(favoriteChangeMessage(row.label, added));
      if (messageTimer.current) clearTimeout(messageTimer.current);
      messageTimer.current = setTimeout(() => setMessage(''), MESSAGE_MS);
      if (online) {
        if (syncTimer.current) clearTimeout(syncTimer.current);
        syncTimer.current = setTimeout(() => void sync(), SYNC_DELAY_MS);
      }
      if (added) return;
      // A removal leaves the strip at once; a star made again before closing joins on next open.
      setShown(prev => prev.filter(other => other !== id));
      // Its strip copy was highlighted (whichever star was pressed): the next favorite, else the
      // one before, else the tool's own row in its group.
      const copyId = `${MY_TOOLS_VALUE_PREFIX}${id}`;
      if (selected === copyId) {
        const open = stripRows.current.filter(other => other.select);
        const at = open.findIndex(other => other.id === copyId);
        const neighbour = at >= 0 ? (open[at + 1] ?? open[at - 1]) : undefined;
        nextSelection.current = neighbour ? [neighbour.id, id] : [id];
      }
    },
    [online, selected, sync, toggle]
  );

  const decorate = useCallback(
    (row: LauncherRowData): LauncherRowData =>
      row.favoriteId && userId
        ? { ...row, starred: ids.includes(row.favoriteId), toggleFavorite: () => toggleRow(row) }
        : row,
    [ids, toggleRow, userId]
  );

  const decoratedGroups = useMemo(() => {
    const all = groups.map(group => ({ ...group, rows: group.rows.map(decorate) }));
    // Search-only rows leave the browse view, but a starred one still sits in My Tools (MYK9-3660).
    const catalogue = all
      .map(group => ({ ...group, rows: group.rows.filter(row => !row.typedOnly) }))
      .filter(group => group.rows.length > 0);
    if (!isShowToolsMenu || !userId) return catalogue;
    const toolRows = all.flatMap(group => group.rows.filter(row => row.favoriteId));
    const copies = resolveMyTools(shown, ids, toolRows).map((row): LauncherRowData => ({
      ...row,
      id: `${MY_TOOLS_VALUE_PREFIX}${row.id}`,
      testId: `launcher-my-tools-${row.id}`,
    }));
    const strip = copies.map(copy => ({ ...copy, toggleFavorite: () => toggleRow(copy) }));
    return strip.length > 0
      ? [{ id: MY_TOOLS_GROUP_ID, heading: MY_TOOLS_HEADING, rows: strip }, ...catalogue]
      : catalogue;
  }, [groups, decorate, isShowToolsMenu, userId, shown, ids, toggleRow]);

  const decoratedResults = useMemo(
    () => results.map(group => ({ ...group, rows: group.rows.map(decorate) })),
    [results, decorate]
  );

  const visible = typing ? decoratedResults : decoratedGroups;
  const selectedRow = useMemo(
    () => visible.flatMap(group => group.rows).find(row => row.id === selected),
    [visible, selected]
  );

  useEffect(() => {
    stripRows.current = decoratedGroups.find(group => group.id === MY_TOOLS_GROUP_ID)?.rows ?? [];
    // Browse rows only, and only ones that can be chosen: a typed result runs when selected this way.
    rowIds.current = typing
      ? []
      : decoratedGroups.flatMap(group => group.rows.filter(row => row.select).map(row => row.id));
    typingNow.current = typing;
  });

  const toggleSelected = useCallback(() => {
    if (selectedRow?.toggleFavorite) selectedRow.toggleFavorite();
  }, [selectedRow]);

  const enabled = Boolean(selectedRow?.toggleFavorite);
  return {
    groups: decoratedGroups,
    results: decoratedResults,
    tip: isShowToolsMenu && userId && current && !current.starredOnce ? FIRST_USE_TIP : undefined,
    message,
    button:
      isShowToolsMenu && userId
        ? {
            label:
              enabled && selectedRow
                ? favoriteButtonLabel(selectedRow.label, Boolean(selectedRow.starred))
                : `Add to ${MY_TOOLS_HEADING}`,
            enabled,
          }
        : null,
    toggleSelected,
  };
}
