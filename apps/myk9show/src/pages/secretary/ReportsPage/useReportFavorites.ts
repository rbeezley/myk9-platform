import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { toast } from 'sonner';

/**
 * MYK9-3251: a secretary's favorite reports, kept on this device per signed-in user (owner,
 * 2026-12-20). Only report ids are stored, never a show, trial, dog or document, so a favorite
 * follows her across shows. A favorite the current show cannot use (another registry) is hidden
 * by the picker, never removed from here.
 */
const KEY_PREFIX = 'myk9show:report-favorites:';

export function reportFavoritesKey(userId: string | null | undefined): string {
  return `${KEY_PREFIX}${userId || 'signed-out'}`;
}

/** Same-tab writers; the `storage` event covers other tabs. */
const listeners = new Set<() => void>();

function readRaw(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function parseReportFavorites(raw: string | null): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? [...new Set(parsed.filter((id): id is string => typeof id === 'string'))]
      : [];
  } catch {
    return [];
  }
}

function subscribe(onChange: () => void): () => void {
  listeners.add(onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener('storage', onChange);
  };
}

export interface ReportFavorites {
  ids: ReadonlySet<string>;
  toggle: (reportId: string) => void;
}

export function useReportFavorites(userId: string | null | undefined): ReportFavorites {
  const key = reportFavoritesKey(userId);
  // The raw string is the snapshot: it is stable between writes, so React does not loop.
  const raw = useSyncExternalStore(
    subscribe,
    () => readRaw(key),
    () => null
  );
  const ids = useMemo(() => new Set(parseReportFavorites(raw)), [raw]);
  const toggle = useCallback(
    (reportId: string) => {
      const current = parseReportFavorites(readRaw(key));
      const next = current.includes(reportId)
        ? current.filter(id => id !== reportId)
        : [...current, reportId];
      try {
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        toast.error('Could not save that favorite on this device. Nothing was changed.');
        return;
      }
      listeners.forEach(listener => listener());
    },
    [key]
  );
  return { ids, toggle };
}
