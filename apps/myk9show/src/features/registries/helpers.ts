/**
 * Selectors that read the show style and trial registry/timezone columns.
 * Defensive defaults: if a migration hasn't been pushed yet (or a row
 * predates it), these return safe values so the app doesn't crash.
 *
 * These are NOT React hooks — they are pure, synchronous selectors.
 */

import * as Sentry from '@sentry/react';
import {
  selectTrialRegistryId,
  selectTrialTimeZone,
} from '../../../../../supabase/functions/_shared/registrySelectors';
import { getRegistry, listRegistries } from './lookup';
import type { Registry, RegistryId } from './types';

/** All experience styles a show can be assigned. Mirrors PremiumStyle. */
export type ShowStyle =
  | 'monogram'
  | 'banner'
  | 'headline'
  | 'magazine'
  | 'poster'
  | 'gazette'
  | 'fieldGuide'
  | 'heritage';

interface ShowLike {
  /** Post-migration 195: shows.style */
  style?: string | null;
  /** Pre-migration 195 fallback */
  landing_style?: string | null;
}

interface TrialLike {
  /** Present on the mapped domain `Trial` / raw row; used only for Sentry context. */
  id?: string | null | undefined;
  /** Snake-case as it comes off a raw PostgREST row / email TrialInput. */
  registry_id?: string | null;
  /** Camel-case as it rides on the mapped domain `Trial` (trial.types.ts) or a
   *  ReplicatedTrial (which models the optional field as `string | undefined`). */
  registryId?: string | null | undefined;
  timezone?: string | null | undefined;
}

const VALID_STYLES = new Set<ShowStyle>([
  'monogram',
  'banner',
  'headline',
  'magazine',
  'poster',
  'gazette',
  'fieldGuide',
  'heritage',
]);

/**
 * Read the experience style off a show row.
 * Reads `style` first (migration 195+), falls back to `landing_style`
 * (migration 192), then defaults to 'monogram'.
 */
export function getShowStyle(show: ShowLike | null | undefined): ShowStyle {
  const raw = show?.style ?? show?.landing_style;
  if (raw === 'default') return 'monogram';
  if (raw && VALID_STYLES.has(raw as ShowStyle)) return raw as ShowStyle;
  return 'monogram';
}

/**
 * The style exhibitors see: the published one while a newer choice waits to be published
 * (MYK9-3405), otherwise the show's.
 */
export function getExhibitorShowStyle(
  show:
    | (ShowLike & {
        experienceIsPublished?: boolean | null | undefined;
        experiencePublishedStyle?: string | null | undefined;
      })
    | null
    | undefined
): ShowStyle {
  return show?.experienceIsPublished && show.experiencePublishedStyle
    ? getShowStyle({ style: show.experiencePublishedStyle })
    : getShowStyle(show);
}

/**
 * MYK9-2043: the registry's fixed premium-list statement about not scouting the trial
 * location, in the rulebook's words, or `null` when the registry requires none (UKC, ASCA).
 */
export function getPremiumScoutingStatement(registryId: RegistryId): string | null {
  return getRegistry(registryId).premiumScoutingStatement;
}

/** MYK9-2225: the registry's other fixed premium statements (ASCA §1.5), or `null` when none. */
export function getPremiumRequiredStatement(
  registryId: RegistryId
): { label: string; text: string } | null {
  return getRegistry(registryId).premiumRequiredStatement;
}

/** MYK9-3126: the registry's standing sport rules for a premium, or an empty list when none. */
export function getPremiumSportRules(
  registryId: RegistryId
): ReadonlyArray<{ label: string; text: string }> {
  return getRegistry(registryId).premiumSportRules;
}

/**
 * Resolve the Registry config for a trial. Defaults to AKC when registry_id
 * is missing — every trial in the system today is AKC-sanctioned.
 */
export function getTrialRegistry(trial: TrialLike | null | undefined): Registry {
  // Accept either shape — snake_case off a raw row, camelCase off the mapped domain Trial.
  // Trim + default so blank/whitespace registry_id falls back to AKC rather than
  // tripping the unknown-registry path.
  const { id, known } = selectTrialRegistryId(
    trial?.registry_id ?? trial?.registryId,
    listRegistries()
  );
  if (known) {
    return getRegistry(id as RegistryId);
  }
  if (process.env.NODE_ENV !== 'production') {
    throw new Error(`Trial references unknown registry "${id}"`);
  }
  console.error(
    `[Heritage] Unknown registry "${id}" on trial — falling back to AKC. Check trials.registry_id.`
  );
  return getRegistry('AKC');
}

/**
 * Narrow a raw `registry_id` to a configured RegistryId, or null.
 *
 * Unlike `getTrialRegistry`, this does NOT default to AKC — the caller wants to
 * know whether the trial names a registry we actually have config for, so that
 * an unrecognised or blank value cannot silently drive a registration
 * prerequisite check against the wrong rulebook.
 */
export function resolveConfiguredRegistryId(
  rawRegistryId: string | null | undefined
): RegistryId | null {
  const id = rawRegistryId?.trim();
  if (!id) return null;
  return (listRegistries() as readonly string[]).includes(id) ? (id as RegistryId) : null;
}

/**
 * Must a dog hold this registry's number to compete? ASCA asks for one only to
 * track titles (rules 15.1.3), so an ASCA entry is never refused or held for it
 * (MYK9-3684). Blank or unknown reads as required. Mirrors the SQL held rule.
 */
export function registryRequiresNumberToEnter(registryId: string | null | undefined): boolean {
  return registryId?.trim() !== 'ASCA';
}

/**
 * Derive a trial's `registry_id` from the show's `organization`.
 *
 * `organization` and `registry_id` are the same axis (the sanctioning body):
 * organization is the user-entered source of truth (broad list, show level);
 * registry_id is the validated, config-backed projection stored on the trial
 * (offline-first denormalization — see plan-registry-write-path.md). When the
 * organization names a configured registry (AKC/UKC/ASCA) we use it; otherwise
 * we fall back to AKC (the column's NOT-NULL default — harmless for sports that
 * never read the registry, e.g. an org with no rulebook config).
 *
 * This is the single source of the org→registry rule; every trial create/update
 * path runs the show's organization through it.
 */
export function deriveRegistryId(organization: string | null | undefined): RegistryId {
  const org = organization?.trim();
  if (org && (listRegistries() as readonly string[]).includes(org)) {
    return org as RegistryId;
  }
  return 'AKC';
}

/** Module-level, per-session: an invalid timezone value reports to Sentry once, not per render. */
const reportedInvalidTimezones = new Set<string>();

function reportInvalidTrialTimezone(rejected: string, trialId: string | null | undefined): void {
  if (reportedInvalidTimezones.has(rejected)) return;
  reportedInvalidTimezones.add(rejected);
  Sentry.captureMessage(`Invalid trial timezone "${rejected}" — falling back to America/New_York`, {
    level: 'warning',
    extra: { trialId: trialId ?? null, rejectedTimezone: rejected },
  });
}

/**
 * Resolve the IANA timezone for a trial. Falls back to America/New_York
 * (matching the migration default) when the value is missing, empty, or not
 * a resolvable IANA zone — callers must never receive a string that makes
 * `Intl`/`toLocaleDateString` throw. An invalid (non-empty) value is reported
 * to Sentry once per session so bad data can be repaired.
 */
export function getTrialTimezone(trial: TrialLike | null | undefined): string {
  const { timeZone, rejected } = selectTrialTimeZone(trial?.timezone);
  if (rejected !== null) reportInvalidTrialTimezone(rejected, trial?.id);
  return timeZone;
}

/**
 * The write-side counterpart to `getTrialTimezone`: what a NEW trial should
 * be created with when nothing else (a club timezone, a location-derived
 * zone) is available. There is no location-to-timezone lookup in this
 * codebase (MYK9-831) — deriving one from an address or lat/lng would need a
 * geocoding service call this client-only wizard doesn't make — so the show
 * wizard asks the browser instead of leaving the column to its
 * 'America/New_York' default regardless of where the show actually is.
 */
export function resolveBrowserTrialTimezone(): string {
  try {
    return getTrialTimezone({ timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
  } catch {
    return getTrialTimezone(undefined);
  }
}
