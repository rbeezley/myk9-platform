/**
 * Operational views — typed model and curated presets.
 *
 * See openspec/changes/operational-views-and-display-presets/{proposal,design}.md
 * and specs/operational-views/spec.md for the binding contract (Decisions 1-6).
 *
 * ## Task 1.1 — Inventory (Entry Management)
 *
 * Entry Management's URL normalizers serialize the legacy operational-view
 * model to search params:
 *   - `attention` -> EntryAttentionFilter (all | pending | missing_information |
 *     accepted | waitlist | issues). The live cockpit replaces this with its
 *     `queue` list (the Filter menu's Status values), where the status-filter
 *     INTENT guard now lives.
 *   - `payment` -> EntryPaymentFilter (all | pending | paid_online |
 *     paid_by_check | paid_by_cash | waived | refunded).
 *   - `mode` -> EntryWorkMode (review | day-of) — a curated combination of
 *     attention/payment/view via ENTRY_WORK_MODE_PRESETS.
 *   - `view` -> EntryManagementViewMode (table | cards) — display, not a filter.
 *   - `trial`, `class` -> scope (comma lists of trial/class ids), not validated
 *     here; the cockpit writes both in one step (`writeCockpitScope`), and a
 *     class may be picked with no trial.
 *   - `roster` -> boolean display toggle, trial-scoped only (orphan cleared by
 *     the normalizer when `trial` is absent).
 *   - `entryTab` (legacy) and `attention=move-ups|pulled` (legacy) migrate to
 *     `tab=exceptions&queue=...`, which is NOT part of this operational-view
 *     model (a surface swap, not a filter — see entryManagementFilters.ts).
 *   - NOT URL-backed: `search`/`person` free-text term (component state,
 *     re-synced from URL on mount) and row `selection` (in-memory Set, cleared
 *     on filter/view changes per Design Decision 4).
 *
 * Class Management used to be the second surface here; it merged into Setup → Classes
 * (MYK9-924), so it has no operational-view model.
 */

import type {
  EntryAttentionFilter,
  EntryPaymentFilter,
  EntryWorkMode,
  EntryManagementViewMode,
} from '@/components/entries/management/entryManagementFilters';
import { PaymentStatus } from '@/types/show-registration-types';

// ---------------------------------------------------------------------------
// Serialization version
// ---------------------------------------------------------------------------

/** Stamped on every view. Bump when the shape of `OperationalView` or its filter set changes. */
export const OPERATIONAL_VIEW_SERIALIZATION_VERSION = 1;

// ---------------------------------------------------------------------------
// Allowlisted display settings (Design Decision 3)
// ---------------------------------------------------------------------------

export const OPERATIONAL_VIEW_DENSITY_VALUES = ['comfortable', 'compact'] as const;
export type OperationalViewDensity = (typeof OPERATIONAL_VIEW_DENSITY_VALUES)[number];

export function isOperationalViewDensity(
  value: string | null | undefined
): value is OperationalViewDensity {
  return OPERATIONAL_VIEW_DENSITY_VALUES.includes(value as OperationalViewDensity);
}

/**
 * Entry Management display presets (spec scenario "Show-day display is
 * selected"). `show-day` = compact density + PRIORITY for armband, dog,
 * class, and check-in information (column emphasis/reordering from the
 * ENTRY_MANAGEMENT_OPTIONAL_COLUMN_VALUES allowlist: armband + checkIn) —
 * nothing is hidden; identity, current status, selection controls, and the
 * row action menu are always retained (Design Decision 3).
 */
export const ENTRY_DISPLAY_PRESET_VALUES = ['standard', 'show-day'] as const;
export type EntryDisplayPreset = (typeof ENTRY_DISPLAY_PRESET_VALUES)[number];

export function isEntryDisplayPreset(
  value: string | null | undefined
): value is EntryDisplayPreset {
  return ENTRY_DISPLAY_PRESET_VALUES.includes(value as EntryDisplayPreset);
}

/**
 * Columns a display preset MAY prioritize/hide. Identity, current state,
 * selection controls, and the row action menu are always retained by the
 * surface regardless of this allowlist (Design Decision 3) — they are not
 * represented here because they can never be toggled off.
 */
export const ENTRY_MANAGEMENT_OPTIONAL_COLUMN_VALUES = [
  'payment',
  'review',
  'armband',
  'checkIn',
] as const;
export type EntryManagementOptionalColumn =
  (typeof ENTRY_MANAGEMENT_OPTIONAL_COLUMN_VALUES)[number];

export interface OperationalViewDisplaySettings<TColumn extends string> {
  density?: OperationalViewDensity;
  /** Allowlisted optional columns to prioritize. Unlisted columns fall back to the surface default. */
  columns?: readonly TColumn[];
}

// ---------------------------------------------------------------------------
// Typed operational-view model (Design Decision 1)
// ---------------------------------------------------------------------------

export interface EntryManagementOperationalView {
  surface: 'entry-management';
  version: typeof OPERATIONAL_VIEW_SERIALIZATION_VERSION;
  filters: {
    attention: EntryAttentionFilter;
    payment: EntryPaymentFilter;
    mode: EntryWorkMode;
    view: EntryManagementViewMode;
  };
  /** Scope ids are opaque; validity against the current show is the surface's job at apply-time, not this module's. */
  scope?: {
    showId?: string;
    trialId?: string;
    classId?: string;
  };
  display?: OperationalViewDisplaySettings<EntryManagementOptionalColumn>;
}

export type OperationalView = EntryManagementOperationalView;

// ---------------------------------------------------------------------------
// Curated presets (Design Decision 2)
// ---------------------------------------------------------------------------

export const ENTRY_MANAGEMENT_PRESET_IDS = [
  'needs-review',
  'payment-due',
  'needs-check-in',
  'all-entries',
] as const;
export type EntryManagementPresetId = (typeof ENTRY_MANAGEMENT_PRESET_IDS)[number];

export interface OperationalViewPresetDefinition<TView extends OperationalView> {
  id: string;
  label: string;
  /** Build the preset's view definition. Scope is layered on by the caller (surface-specific ids), not baked in here. */
  build: () => Omit<TView, 'scope'>;
}

/**
 * Entries: Needs review, Payment due, Needs check-in, All entries — Design
 * Decision 2. Each preset is defined purely in terms of the existing
 * attention/payment/mode/view vocabulary (`ENTRY_WORK_MODE_PRESETS` is the
 * `review`/`day-of` shorthand this reuses for mode+view); there is exactly one
 * preset system, per the "Relationship to existing Quick View presets" note.
 */
export const ENTRY_MANAGEMENT_PRESETS: Record<
  EntryManagementPresetId,
  OperationalViewPresetDefinition<EntryManagementOperationalView>
> = {
  'needs-review': {
    id: 'needs-review',
    label: 'Needs review',
    build: () => ({
      surface: 'entry-management',
      version: OPERATIONAL_VIEW_SERIALIZATION_VERSION,
      filters: { attention: 'pending', payment: 'all', mode: 'review', view: 'table' },
    }),
  },
  'payment-due': {
    id: 'payment-due',
    label: 'Payment due',
    build: () => ({
      surface: 'entry-management',
      version: OPERATIONAL_VIEW_SERIALIZATION_VERSION,
      filters: {
        attention: 'accepted',
        payment: PaymentStatus.PENDING,
        mode: 'review',
        view: 'table',
      },
    }),
  },
  'needs-check-in': {
    id: 'needs-check-in',
    label: 'Needs check-in',
    build: () => ({
      surface: 'entry-management',
      version: OPERATIONAL_VIEW_SERIALIZATION_VERSION,
      filters: { attention: 'accepted', payment: 'all', mode: 'day-of', view: 'table' },
    }),
  },
  'all-entries': {
    id: 'all-entries',
    label: 'All entries',
    build: () => ({
      surface: 'entry-management',
      version: OPERATIONAL_VIEW_SERIALIZATION_VERSION,
      filters: { attention: 'all', payment: 'all', mode: 'review', view: 'table' },
    }),
  },
};
