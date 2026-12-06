import { useCallback, useMemo, useSyncExternalStore } from 'react';

const DOG_FAVORITES_KEY_PREFIX = 'dog_favorites';
const DOG_FAVORITES_CHANGED_EVENT = 'myk9:dog-favorites-changed';

export function buildDogFavoritesKey(showId: string, userId?: string): string {
  return userId
    ? `${DOG_FAVORITES_KEY_PREFIX}_${userId}_${showId}`
    : `${DOG_FAVORITES_KEY_PREFIX}_${showId}`;
}

/**
 * Favorites hold the armband as issued (`12`, `12A`), so a suffixed late entry can be
 * favorited (MYK9-2820). Older devices stored plain numbers; they read back as text.
 */
export function normalizeFavoriteArmband(value: unknown): string | null {
  const text = typeof value === 'number' && Number.isFinite(value) ? String(value) : value;
  if (typeof text !== 'string') return null;
  const trimmed = text.trim();
  if (!trimmed) return null;
  return trimmed;
}

/** Numeric order by leading digits, then the full label, so `12` precedes `12A`. */
export function compareFavoriteArmbands(a: string, b: string): number {
  const na = Number.parseInt(a, 10);
  const nb = Number.parseInt(b, 10);
  if (Number.isFinite(na) && Number.isFinite(nb) && na !== nb) return na - nb;
  return a.localeCompare(b);
}

export function readDogFavoriteArmbands(showId: string, userId?: string): string[] {
  try {
    const stored = localStorage.getItem(buildDogFavoritesKey(showId, userId));
    if (!stored) return [];

    const parsed = JSON.parse(stored);
    if (!Array.isArray(parsed)) return [];

    const seen = new Set<string>();
    const armbands: string[] = [];

    for (const value of parsed) {
      const armband = normalizeFavoriteArmband(value);
      if (armband === null || seen.has(armband)) continue;
      seen.add(armband);
      armbands.push(armband);
    }

    return armbands;
  } catch {
    return [];
  }
}

export function writeDogFavoriteArmbands(
  showId: string,
  armbands: Iterable<string>,
  userId?: string
): void {
  localStorage.setItem(buildDogFavoritesKey(showId, userId), JSON.stringify(Array.from(armbands)));
}

export function emitDogFavoritesChanged(showId: string): void {
  window.dispatchEvent(new CustomEvent(DOG_FAVORITES_CHANGED_EVENT, { detail: { showId } }));
}

/**
 * Overwrite the device-local favorites for a show and notify subscribers.
 * Used by the signed-in server reconciliation (`dogFavoritesSync`) to write the
 * resolved set back; the local store stays the single thing the at-show UI reads.
 */
export function replaceDogFavoriteArmbands(
  showId: string,
  armbands: Iterable<string>,
  userId?: string
): void {
  writeDogFavoriteArmbands(showId, armbands, userId);
  emitDogFavoritesChanged(showId);
}

/** Move legacy anonymous favorites into a user scope exactly once. */
export function migrateAnonymousDogFavorites(showId: string, userId: string): void {
  try {
    const anonymousKey = buildDogFavoritesKey(showId);
    if (localStorage.getItem(anonymousKey) === null) return;

    if (localStorage.getItem(buildDogFavoritesKey(showId, userId)) === null) {
      writeDogFavoriteArmbands(showId, readDogFavoriteArmbands(showId), userId);
    } else {
      const merged = new Set([
        ...readDogFavoriteArmbands(showId, userId),
        ...readDogFavoriteArmbands(showId),
      ]);
      writeDogFavoriteArmbands(showId, merged, userId);
    }
    localStorage.removeItem(anonymousKey);
    emitDogFavoritesChanged(showId);
  } catch {
    // A storage failure leaves the anonymous key intact for a later retry.
  }
}

export function useAtShowDogFavorites(showId: string | undefined, userId?: string) {
  const subscribe = useCallback(
    (onStoreChange: () => void) => {
      if (!showId) return () => {};

      const handleFavoriteChange = (event: Event) => {
        if (!(event instanceof CustomEvent) || event.detail?.showId !== showId) return;
        onStoreChange();
      };
      const handleStorage = (event: StorageEvent) => {
        if (event.key === buildDogFavoritesKey(showId, userId)) onStoreChange();
      };

      window.addEventListener(DOG_FAVORITES_CHANGED_EVENT, handleFavoriteChange);
      window.addEventListener('storage', handleStorage);
      return () => {
        window.removeEventListener(DOG_FAVORITES_CHANGED_EVENT, handleFavoriteChange);
        window.removeEventListener('storage', handleStorage);
      };
    },
    [showId, userId]
  );

  const getSnapshot = useCallback(
    () => (showId ? JSON.stringify(readDogFavoriteArmbands(showId, userId)) : ''),
    [showId, userId]
  );
  const favoriteSnapshot = useSyncExternalStore(subscribe, getSnapshot, () => '');
  const favoriteArmbands = useMemo(
    () => new Set(favoriteSnapshot ? (JSON.parse(favoriteSnapshot) as string[]) : []),
    [favoriteSnapshot]
  );

  const toggleFavoriteArmband = useCallback(
    (rawArmband: string) => {
      const armband = normalizeFavoriteArmband(rawArmband);
      if (!showId || armband === null) return;

      const next = new Set(readDogFavoriteArmbands(showId, userId));
      if (next.has(armband)) next.delete(armband);
      else next.add(armband);
      writeDogFavoriteArmbands(showId, next, userId);
      emitDogFavoritesChanged(showId);
    },
    [showId, userId]
  );

  return { favoriteArmbands, toggleFavoriteArmband };
}
