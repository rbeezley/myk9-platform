import { STORAGE_KEYS } from '@/constants/storageKeys';

/** Clubs this device has already heard published a first show. Unreadable storage means none. */
export function readPublishedClubs(): Set<string> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.PUBLISHED_CLUBS) ?? '[]');
    return new Set(Array.isArray(saved) ? saved.filter(id => typeof id === 'string') : []);
  } catch {
    return new Set();
  }
}

export function rememberPublishedClub(clubId: string): void {
  try {
    const next = readPublishedClubs().add(clubId);
    localStorage.setItem(STORAGE_KEYS.PUBLISHED_CLUBS, JSON.stringify([...next]));
  } catch {
    // Storage unavailable: the club is asked again next time.
  }
}
