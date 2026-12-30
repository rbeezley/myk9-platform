import type { SportClassRuleRow } from './sport-template-types';
// Comprehensive template system types supporting multiple organizations and show types
import { TemplateFieldConfiguration } from './field-definition-types';

// Organization types supported
export enum Organization {
  AKC = 'AKC',
  UKC = 'UKC',
  NACSW = 'NACSW',
  CPE = 'CPE',
  USDAA = 'USDAA',
  NADAC = 'NADAC',
  ASCA = 'ASCA',
  OTHER = 'OTHER',
}

// Trial types (disciplines) across all organizations
export enum TrialType {
  SCENT_WORK = 'Scent Work',
  NOSEWORK = 'Nosework',
  SCENT_DETECTION = 'Scent Detection',
  AGILITY = 'Agility',
  CONFORMATION = 'Conformation',
  OBEDIENCE = 'Obedience',
  RALLY = 'Rally',
  OBEDIENCE_RALLY = 'Obedience & Rally',
  FASTCAT = 'FastCAT',
  COURSING_ABILITY_TEST = 'Coursing Ability Test',
  BARN_HUNT = 'Barn Hunt',
  TRACKING = 'Tracking',
  FIELD_TRIAL = 'Field Trial',
  HUNT_TEST = 'Hunt Test',
  HERDING = 'Herding',
  LURE_COURSING = 'Lure Coursing',
  DOCK_DIVING = 'Dock Diving',
  WEIGHT_PULL = 'Weight Pull',
  OTHER = 'Other',
}

function normalizeTrialTypeToken(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

// Explicit historic/catalog labels. Prefixes are intentionally exact aliases, not fuzzy matches.
const TRIAL_TYPE_ALIASES: Readonly<Record<string, TrialType>> = {
  'AKC Scent Work': TrialType.SCENT_WORK,
  'UKC Nosework': TrialType.NOSEWORK,
  'ASCA Scent Detection': TrialType.SCENT_DETECTION,
};

const TRIAL_TYPE_BY_TOKEN: Readonly<Record<string, TrialType>> = Object.freeze(
  (() => {
    const lookup = Object.create(null) as Record<string, TrialType>;
    for (const [key, value] of Object.entries(TrialType)) {
      lookup[normalizeTrialTypeToken(key)] = value as TrialType;
      lookup[normalizeTrialTypeToken(value)] = value as TrialType;
    }
    for (const [alias, canonical] of Object.entries(TRIAL_TYPE_ALIASES)) {
      lookup[normalizeTrialTypeToken(alias)] = canonical;
    }
    return lookup;
  })()
);

/**
 * Classify a stored/display trial-type value using exact canonical tokens.
 * Unknown values remain undefined; this is classification, not presentation.
 */
export function canonicalizeTrialType(trialType: string | null | undefined): TrialType | undefined {
  if (!trialType) return undefined;
  return TRIAL_TYPE_BY_TOKEN[normalizeTrialTypeToken(trialType)];
}

/**
 * Scent sports (Scent Work, Nosework, Scent Detection) have no rings. Takes the
 * stored value (`scent_work`) or the display label (`Scent Work`) alike.
 */
export function isScentTrialType(trialType: string | null | undefined): boolean {
  const canonical = canonicalizeTrialType(trialType);
  return (
    canonical === TrialType.SCENT_WORK ||
    canonical === TrialType.NOSEWORK ||
    canonical === TrialType.SCENT_DETECTION
  );
}

/** Trial types offered by each organization. "Other" org shows all types. */
export const TRIAL_TYPES_BY_ORGANIZATION: Record<string, TrialType[]> = {
  // AKC, UKC and ASCA offer only the sports that are set up (owner, MYK9-3502). Add each other
  // sport back here when it is ready; AKC FastCAT waits for the scoring fix (MYK9-3470).
  // The four below cannot create a show; their lists serve shows that already exist.
  [Organization.AKC]: [TrialType.SCENT_WORK],
  [Organization.UKC]: [TrialType.NOSEWORK],
  [Organization.ASCA]: [TrialType.SCENT_DETECTION],
  [Organization.NACSW]: [TrialType.NOSEWORK],
  [Organization.CPE]: [TrialType.AGILITY],
  [Organization.USDAA]: [TrialType.AGILITY],
  [Organization.NADAC]: [TrialType.AGILITY],
};

/** Registries whose list is closed: no "Other". */
export const SET_UP_SPORTS_ONLY: ReadonlySet<string> = new Set<string>([
  Organization.AKC,
  Organization.UKC,
  Organization.ASCA,
]);

/** Returns the trial types for an organization; "Other" is appended unless its list is closed. */
export function getTrialTypesForOrganization(organization: string): TrialType[] {
  const types = TRIAL_TYPES_BY_ORGANIZATION[organization];
  if (!types) return Object.values(TrialType); // Unknown org → show all
  return SET_UP_SPORTS_ONLY.has(organization) ? [...types] : [...types, TrialType.OTHER];
}

const TRIAL_TYPE_LABEL_BY_KEY: Record<string, TrialType> = Object.fromEntries(
  Object.entries(TrialType).map(([key, value]) => [key, value])
) as Record<string, TrialType>;

const titleCaseTrialType = (value: string): string =>
  value
    .split(/[\s_]+/)
    .filter(Boolean)
    .map(part => {
      const lower = part.toLowerCase();
      if (lower === 'akc' || lower === 'ukc') return lower.toUpperCase();
      return `${lower.charAt(0).toUpperCase()}${lower.slice(1)}`;
    })
    .join(' ');

export function formatTrialTypeLabel(trialType: string | null | undefined): string {
  if (!trialType) return 'Other';
  if (Object.values(TrialType).includes(trialType as TrialType)) return trialType;

  const normalizedKey = trialType
    .trim()
    .toUpperCase()
    .replace(/[\s-]+/g, '_');
  return TRIAL_TYPE_LABEL_BY_KEY[normalizedKey] ?? titleCaseTrialType(trialType);
}

/**
 * Disciplines for which a per-entry jump height is a meaningful field. Scent
 * Work / Nosework / Scent Detection (the platform's primary disciplines today)
 * have no jump height, so the exhibitor entry-edit UI hides the field for them.
 */
const JUMP_HEIGHT_DISCIPLINES: ReadonlySet<string> = new Set<string>([
  TrialType.AGILITY,
  TrialType.OBEDIENCE,
  TrialType.RALLY,
  TrialType.OBEDIENCE_RALLY,
]);

/**
 * Whether a trial discipline uses a per-entry jump height (agility, obedience,
 * rally). Gated on discipline rather than per-class config so a newly-created
 * agility class with no heights configured yet still shows the field. Accepts
 * any stored format (`scent_work`, `SCENT_WORK`, `Scent Work`) by normalizing
 * through `formatTrialTypeLabel`, and returns false for unknown/missing values
 * so the field stays hidden unless the discipline is known to use it.
 */
export function disciplineUsesJumpHeight(trialType: string | null | undefined): boolean {
  if (!trialType) return false;
  return JUMP_HEIGHT_DISCIPLINES.has(formatTrialTypeLabel(trialType));
}

// Class status tracking - aligned with @myk9/core CLASS_STATUS constants
// Includes 'Upcoming' as a valid alias for 'Scheduled' for backward compatibility
export type ClassStatus = 'Scheduled' | 'Upcoming' | 'In Progress' | 'Completed' | 'Cancelled';

// Field value sources
export type FieldSource = 'rule-based' | 'judge-set' | 'admin-set' | 'calculated' | 'fixed';

// Field data types
export type FieldDataType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'date'
  | 'time'
  | 'datetime'
  | 'select'
  | 'multi-select'
  | 'text'
  | 'rich-text';

// Conditional display rules
export interface ConditionalRule {
  dependsOn: string; // field name
  condition: 'equals' | 'notEquals' | 'greaterThan' | 'lessThan' | 'contains' | 'in' | 'notIn';
  value: string | number | boolean | string[]; // can be single value or array for 'in'/'notIn'
}

// Field specification with all metadata
export interface FieldSpecification {
  // Core field identity
  fieldName: string;
  displayName: string;
  description?: string;

  // Field behavior
  fieldSource: FieldSource;
  dataType: FieldDataType;
  required: boolean;
  editable: boolean;

  // Value configuration
  defaultValue?: string | number | boolean | Date | string[];
  ruleValue?: string | number | boolean | Date | string[]; // For rule-based fields
  calculationFormula?: string; // For calculated fields

  // Constraints and options
  options?: string[] | { label: string; value: string }[]; // For select fields
  allowedRange?: {
    min?: number | string;
    max?: number | string;
  };
  pattern?: string; // Regex validation

  // Conditional display
  showWhen?: ConditionalRule | ConditionalRule[]; // Can have multiple conditions

  // UI hints
  helpText?: string;
  placeholder?: string;
  validationMessage?: string;
  displayOrder?: number;
  groupName?: string; // For grouping related fields
  columnWidth?: 1 | 2 | 3 | 4; // Grid column span
}

// Validation rule types
export interface ValidationRule {
  ruleType: 'prohibited' | 'required' | 'conditional' | 'custom';
  fields: string[]; // Fields involved in validation
  condition?: string; // Custom validation expression
  message: string;
}

// Class definition within a template
export interface ClassDefinition {
  // Identity
  element: string;
  level?: string | undefined;
  section?: string | undefined;

  // Display
  className: string;
  classNumber?: string | undefined;
  displayOrder: number;
  description?: string | undefined; // Additional notes about the class

  // Field overrides for this specific class
  fieldOverrides?: Record<string, Partial<FieldSpecification>> | undefined;

  // Class-specific default values for fields marked as defaultVariesByClass
  classSpecificDefaults?:
    Record<string, string | number | boolean | Date | string[] | number[]> | undefined;

  // Class-specific settings
  settings?:
    | {
        maxEntries?: number | undefined;
        minEntries?: number | undefined;
        allowWaitlist?: boolean | undefined;
        requiresQualification?: boolean | undefined;
      }
    | undefined;
}

// Template status and lifecycle
export enum TemplateStatus {
  DRAFT = 'draft', // Work in progress
  ACTIVE = 'active', // Available for use
  DEPRECATED = 'deprecated', // Old version, still usable but not recommended
  ARCHIVED = 'archived', // No longer available for new use
}

export enum TemplateType {
  OFFICIAL = 'official', // Official organization template
  CUSTOM = 'custom', // User/club created template
  FORK = 'fork', // Copy of an official template
}

// Complete template definition
export interface ClassTemplate {
  // Identity
  id: string;
  organization: Organization;
  trialType: TrialType;
  templateName: string;
  version: string;

  // Metadata
  description?: string | undefined;
  officialRulesReference?: string | undefined;
  effectiveDate?: Date | undefined;
  expirationDate?: Date | undefined;

  // NEW: Flexible status system
  status: TemplateStatus;
  type: TemplateType;

  // DEPRECATED: Legacy status fields (kept for backward compatibility)
  isActive: boolean;
  isOfficial: boolean; // Official templates from organizations
  isCustom: boolean; // Club-specific customizations

  // NEW: Template relationships and versioning
  sourceTemplateId?: string | undefined; // If this is a copy/fork of another template
  parentVersion?: string | undefined; // Version of source template this was forked from
  successorId?: string | undefined; // ID of newer version that replaces this one
  isLatestVersion?: boolean | undefined; // True if this is the current version

  // NEW: Edit permissions and warnings
  allowEditing?: boolean | undefined; // Can this template be edited?
  editWarning?: string | undefined; // Warning message when editing

  // NEW: Field configurations - references predefined fields with visibility/requirement settings
  fieldConfigurations?: TemplateFieldConfiguration[] | undefined;

  // NEW: Table column configuration for entry tables
  tableColumnConfig?:
    | {
        /** Custom column configuration for this template */
        customColumns?: string[] | undefined; // Column IDs to show
        /** Whether to use default columns for the show type */
        useDefaults?: boolean | undefined;
        /** Hide specific columns that would normally be shown */
        hiddenColumns?: string[] | undefined;
        /** Custom column ordering */
        columnOrder?: string[] | undefined;
      }
    | undefined;

  // DEPRECATED: Field definitions - defines all possible fields (kept for backward compatibility)
  fieldSpecifications: FieldSpecification[];

  // Class definitions - defines all classes in template
  classDefinitions: ClassDefinition[];

  // Validation rules
  validationRules: ValidationRule[];

  // Template-wide defaults
  defaults: {
    entryFees?:
      | {
          preEntry: number;
          dayOfShow: number;
        }
      | undefined;
    judgingTimeEstimate?: number | undefined; // minutes
    requiredPersonnel?: string[] | undefined;
    minimumAge?: number | undefined; // months
  };

  // Audit
  createdBy: string;
  createdAt: Date;
  updatedBy?: string | undefined;
  updatedAt?: Date | undefined;

  /** The sport_class_rules rows behind `classDefinitions`, saved on the device (MYK9-3755). */
  ruleRows?: SportClassRuleRow[] | undefined;
}

// Created class instance (from template)
export interface CreatedClass {
  // Identity
  id: string;
  templateId: string;
  templateVersion: string;
  trialId: string;

  // Class identity (from template)
  organization: Organization;
  trialType: TrialType;
  element: string;
  level?: string | undefined;
  section?: string | undefined;
  className: string;
  classNumber: string;

  // Status and scheduling
  status: ClassStatus;
  runOrder: number;
  plannedStartTime?: Date | undefined;
  actualStartTime?: Date | undefined;
  completionTime?: Date | undefined;

  // All field values (merged from template + overrides)
  fieldValues: Record<string, string | number | boolean | Date | string[]>;

  // Personnel assignments
  personnel: {
    judgeId?: string | undefined;
    judgeName?: string | undefined;
    stewards: {
      gate?: string | undefined;
      table?: string | undefined;
      timer?: string | undefined;
      ring?: string[] | undefined;
    };
  };

  // Entry tracking
  entries: {
    maxEntries: number;
    currentEntries: number;
    waitlistEntries: number;
  };

  // Audit
  createdBy: string;
  createdAt: Date;
  modifiedBy?: string | undefined;
  modifiedAt?: Date | undefined;
  cancelledBy?: string | undefined;
  cancelledAt?: Date | undefined;
  cancellationReason?: string | undefined;
}

// Template management
export interface TemplateFilter {
  organization?: Organization;
  trialType?: TrialType;
  isActive?: boolean;
  isOfficial?: boolean;
  searchTerm?: string;
}

export interface TemplateImportExport {
  template: Omit<ClassTemplate, 'id' | 'createdAt' | 'createdBy'>;
  exportedAt: Date;
  exportedBy: string;
  exportFormat: '1.0';
}

// Personnel types
export interface Personnel {
  id: string;
  name: string;
  role: 'judge' | 'steward' | 'secretary' | 'other';
  email?: string;
  phone?: string;
  availability?: Date[];
}

// Helper types for UI
export interface FieldGroup {
  groupName: string;
  displayOrder: number;
  fields: FieldSpecification[];
  collapsible?: boolean;
  defaultExpanded?: boolean;
}

export interface ClassSelectionItem {
  classDefinition: ClassDefinition;
  selected: boolean;
  fieldOverrides: Record<string, string | number | boolean | Date | string[]>;
  validationErrors?: string[];
}

// For AKC Scent Work specific types
export interface AKCScentWorkHideConfiguration {
  searchType: 'Known' | 'Unknown';
  hideCount?: number;
  hideRange?: { min: number; max: number };
  description: string;
}

export interface AKCScentWorkTimeLimit {
  area: number; // 1, 2, or 3
  timeLimit: string; // Can be range like "2-4 minutes" or fixed like "2 minutes"
  setBy: 'Rules' | 'Judge';
}

// Re-export types from field-definition-types for convenience
export type { TemplateFieldConfiguration } from './field-definition-types';
