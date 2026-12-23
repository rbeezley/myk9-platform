/**
 * The incident notice (MYK9-2401). The operator posts through the "Publish status page"
 * workflow; this reads the published file from GitHub Pages, which shares no hosting with the
 * app or Supabase. The last answer is kept on the device so the notice survives going offline.
 */
import { STORAGE_KEYS } from '@/constants/storageKeys';

export const STATUS_PAGE_URL = 'https://rbeezley.github.io/myk9-platform/';
export const PUBLISH_WORKFLOW_URL =
  'https://github.com/rbeezley/myk9-platform/actions/workflows/publish-status.yml';

export interface Incident {
  message: string;
  postedAt: string;
}

/** `undefined` means the file could not be understood: keep what we had. */
export function parseIncident(value: unknown): Incident | null | undefined {
  if (!value || typeof value !== 'object' || !('incident' in value)) return undefined;
  const incident = value.incident;
  if (incident === null) return null;
  if (!incident || typeof incident !== 'object') return undefined;
  const { message, postedAt } = incident as Record<string, unknown>;
  if (typeof message !== 'string' || typeof postedAt !== 'string') return undefined;
  if (!message || Number.isNaN(Date.parse(postedAt))) return undefined;
  return { message, postedAt };
}

export async function fetchIncident(
  fetchImpl: typeof fetch = fetch
): Promise<Incident | null | undefined> {
  try {
    const response = await fetchImpl(`${STATUS_PAGE_URL}status.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    return response.ok ? parseIncident(await response.json()) : undefined;
  } catch {
    return undefined;
  }
}

export function readSavedIncident(): Incident | null {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.INCIDENT_NOTICE);
    return saved ? (parseIncident({ incident: JSON.parse(saved) }) ?? null) : null;
  } catch {
    return null;
  }
}

export function saveIncident(incident: Incident | null): void {
  try {
    if (incident) {
      localStorage.setItem(STORAGE_KEYS.INCIDENT_NOTICE, JSON.stringify(incident));
    } else {
      localStorage.removeItem(STORAGE_KEYS.INCIDENT_NOTICE);
    }
  } catch {
    // Private mode or a full disk: the notice still shows for this visit.
  }
}

/** Local development and test servers never ask the live status page. */
export function shouldWatchStatus(hostname: string = window.location.hostname): boolean {
  return hostname !== 'localhost' && hostname !== '127.0.0.1';
}
