/**
 * Pure helpers that turn a past show into a wizard clone snapshot. Shared by the clone picker
 * (start a clone) and the clone status banner (retry a failed one) through useCloneFromShow.
 */
import { getClassesByTrialId } from '@/services/database/classes';
import type { CloneHydrationSnapshot } from '@/store/wizardStore';
import type { Class, Show, ShowTrial } from '@/types/show-types';
import type { ClassTemplate } from '@/types/template.types';
import { getRegistrySportName, getTrialTimezone, listRegistries } from '@/features/registries';
import { seedJuniorHandlerFee } from '@/pages/secretary/ShowCreationWizard/wizardJuniorHandlerFee';

interface ClonePerson {
  id: string;
  firstName: string;
  lastName: string;
  email?: string | null | undefined;
  phone?: string | null | undefined;
  judgeQualifications?: Array<{ organization: string }> | null | undefined;
}

/**
 * A source trial with no trial type would clone into a trial that refuses every scoresheet
 * (UKC/ASCA never guess a sheet), so a missing type takes the registry's own sport. An
 * unknown registry has no default to give, so the value stays as it was.
 */
function cloneTrialType(
  organization: string | null | undefined,
  trialType: string | undefined
): string | undefined {
  if (trialType?.trim()) return trialType;
  const known = (listRegistries() as readonly string[]).includes(
    (organization ?? '').trim().toUpperCase()
  );
  return known ? getRegistrySportName(organization) : trialType;
}

export async function getCloneSourceTrials(show: Show): Promise<ShowTrial[]> {
  if (!show.trials?.length) return [];

  return await Promise.all(
    show.trials.map(async trial => {
      if (trial.classes?.length) return trial;

      // Show-list reads can come from a cold replicated class store. Hydrate the selected
      // trial lazily so clone preserves class structure without widening every list query.
      const { data, error } = await getClassesByTrialId(trial.id);
      if (error) throw error;
      if (data.length === 0) return trial;

      return {
        ...trial,
        classes: data.map(mapFetchedClassToShowClass),
      };
    })
  );
}

/** Build the atomic snapshot the wizard store applies once every source class has loaded. */
export function buildCloneSnapshot(args: {
  show: Show;
  sourceTrials: ShowTrial[];
  people: readonly ClonePerson[];
  templates: ClassTemplate[];
}): CloneHydrationSnapshot {
  const { show, sourceTrials, people, templates } = args;
  const judges = (show.assignedJudges || []).map(assignment => {
    const person = people.find(candidate => candidate.id === assignment.judgeId);
    return {
      judgeId: assignment.judgeId,
      details: {
        name: person
          ? `${person.firstName} ${person.lastName}`
          : assignment.judgeName || 'Unknown Judge',
        email: person?.email || '',
        phone: person?.phone || '',
        certifications: person?.judgeQualifications?.map(q => q.organization) || [],
        notes: '',
      },
    };
  });

  const trials = sourceTrials.map(trial => {
    const sourceClasses = trial.classes || [];
    // Wizard state stores one template id per class. Normal trial data is single-sport, and
    // customizations preserve the visible class details if the template cannot be recovered.
    const trialType = cloneTrialType(show.organization, trial.trialType);
    const template = resolveCloneTemplate({
      templates,
      organization: show.organization,
      trialType,
      classes: sourceClasses,
    });

    return {
      nameOverride: trial.name || 'Trial',
      trialDate: '',
      eventNumber: '',
      trialType,
      classes: sourceClasses.map(cls => {
        const judgeId =
          (show.assignedJudges || []).find(judge => judge.assignedClasses?.includes(cls.id))
            ?.judgeId || undefined;

        return {
          templateId: cls.templateId || template?.id || '',
          customizations: {
            className: cls.name,
            element: cls.element,
            level: cls.level,
            section: cls.section,
            entryFee: cls.entryFee,
            hidesUsed: cls.hidesUsed,
            distractionsUsed: cls.distractionsUsed,
            itemsUsed: cls.itemsUsed,
            timeLimit1: cls.timeLimit1,
            timeLimit2: cls.timeLimit2,
            timeLimit3: cls.timeLimit3,
          },
          ...(judgeId ? { judgeId } : {}),
        };
      }),
    };
  });

  return {
    sourceShowId: show.id,
    sourceShowName: show.name,
    show: {
      name: show.name,
      organization: show.organization as 'AKC' | 'UKC' | 'Other',
      location: show.location || '',
      clubId: show.clubId || '',
      // MYK9-3271: the venue pin follows the venue. Editing the Location clears it again
      // (invalidateVenuePinIfLocationChanged), so a pin never outlives the address it marks.
      ...clonePin(show),
      preEntryFee: parseFloat(show.preEntryFee) || 0,
      dayOfShowFee: parseFloat(show.dayOfShowFee || '0') || 0,
      ...seedJuniorHandlerFee(show.juniorHandlerFee),
      startingArmbandNumber: show.startingArmbandNumber ?? 100,
      acceptCheckPayments: show.acceptCheckPayments ?? false,
      acceptCashPayments: show.acceptCashPayments ?? false,
      // MYK9-2164: a clone is a new show, and every new show takes online entries; the source's
      // old "online off" is never carried.
      onlineEntriesEnabled: true,
      judgeIds: judges.map(judge => judge.judgeId),
      // MYK9-831: `completeCloneHydration` merges this over `initialState.show`,
      // so an omitted field falls back to the *cloning* secretary's current
      // browser zone rather than the source show's own — wrong for a club
      // planning next year's show from a different city than the venue.
      timezone: getTrialTimezone(sourceTrials[0]),
      // Dates are intentionally left blank so the secretary fills them in.
      startDate: '',
      endDate: '',
      entryOpenDate: '',
      entryCloseDate: '',
    },
    judgeDetails: Object.fromEntries(judges.map(({ judgeId, details }) => [judgeId, details])),
    trials,
  };
}

function clonePin(show: Show): { latitude: number | null; longitude: number | null } {
  const placed =
    Boolean(show.location?.trim()) &&
    typeof show.latitude === 'number' &&
    Number.isFinite(show.latitude) &&
    typeof show.longitude === 'number' &&
    Number.isFinite(show.longitude);
  return placed
    ? { latitude: show.latitude as number, longitude: show.longitude as number }
    : { latitude: null, longitude: null };
}

/**
 * MYK9-3271: the Venue, rules & features settings a clone copies once the new show exists. The wizard
 * draft does not hold these `shows` and `show_visibility_settings` columns, so they are read
 * from the source show and written after the create, beside the club waivers
 * (copyCloneWaiverPicks). Dates are never copied: the withdrawal cutoff and the early-discount
 * end belong to one show's calendar.
 */
export const CLONE_SETTINGS_SOURCE_COLUMNS =
  'club_id, location, venue_wifi_network, venue_wifi_password, withdrawal_retention_type, withdrawal_retention_value, withdrawal_policy_notes, withdrawal_policy_text, accepts_day_of_entries, allow_class_changes_after_close, allow_same_day_move_ups, uses_device_scoring, uses_paper_packet, uses_volunteers';

export interface CloneSettingsSource {
  club_id: string;
  location: string | null;
  venue_wifi_network: string | null;
  venue_wifi_password: string | null;
  withdrawal_retention_type: string | null;
  withdrawal_retention_value: number | null;
  withdrawal_policy_notes: string | null;
  withdrawal_policy_text: string | null;
  accepts_day_of_entries: boolean;
  allow_class_changes_after_close: boolean;
  allow_same_day_move_ups: boolean;
  uses_device_scoring: boolean;
  uses_paper_packet: boolean;
  uses_volunteers: boolean;
}

export interface CloneVisibilitySource {
  self_checkin_enabled: boolean;
  results_private: boolean;
}

export interface CloneSettingsCopy {
  /**
   * One `shows` update: everything but day-of entries and "We publish our own premium list".
   * That switch is not copied: the club's own premium file or link is per show, and the switch
   * on with nothing uploaded would let the show publish with no premium and silence the nudge.
   * The withdrawal policy columns are left out when the new show is another club's (its
   * defaults then apply).
   */
  showUpdate: Partial<Omit<CloneSettingsSource, 'club_id' | 'location' | 'accepts_day_of_entries'>>;
  /** Written on its own: the database refuses it while the new show's close does not fit. */
  acceptsDayOfEntries: boolean;
  /** The source's self check-in and results privacy, or null when it never set them. */
  visibility: CloneVisibilitySource | null;
}

const venueKey = (location: string | null | undefined) =>
  (location ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/**
 * Whether the source's Wi-Fi belongs to the new show: same club, same venue. The password is
 * readable by everyone who can read the source show, so this is about correctness, not secrecy:
 * a show moved to another venue never prints the old venue's network on its armbands.
 */
export function cloneKeepsVenue(
  source: Pick<CloneSettingsSource, 'club_id' | 'location'>,
  target: { clubId: string; location: string }
): boolean {
  const key = venueKey(source.location);
  return key !== '' && source.club_id === target.clubId && key === venueKey(target.location);
}

export function buildCloneSettingsCopy(
  source: CloneSettingsSource,
  visibility: CloneVisibilitySource | null,
  target: { clubId: string; location: string }
): CloneSettingsCopy {
  const wifiCopied = cloneKeepsVenue(source, target);
  const sameClub = source.club_id === target.clubId;
  return {
    showUpdate: {
      venue_wifi_network: wifiCopied ? source.venue_wifi_network : null,
      venue_wifi_password: wifiCopied ? source.venue_wifi_password : null,
      ...(sameClub
        ? {
            withdrawal_retention_type: source.withdrawal_retention_type,
            withdrawal_retention_value: source.withdrawal_retention_value,
            withdrawal_policy_notes: source.withdrawal_policy_notes,
            withdrawal_policy_text: source.withdrawal_policy_text,
          }
        : {}),
      allow_class_changes_after_close: source.allow_class_changes_after_close,
      allow_same_day_move_ups: source.allow_same_day_move_ups,
      uses_device_scoring: source.uses_device_scoring,
      uses_paper_packet: source.uses_paper_packet,
      uses_volunteers: source.uses_volunteers,
    },
    acceptsDayOfEntries: source.accepts_day_of_entries,
    visibility,
  };
}

function mapFetchedClassToShowClass(value: Record<string, unknown>): Class {
  const name = optionalString(value.name) || optionalString(value.className) || 'Unnamed Class';
  const entryFee = optionalNumber(value.entry_fee ?? value.entryFee);

  return {
    id: optionalString(value.id) || name,
    templateId: optionalString(value.template_id ?? value.templateId),
    name,
    description: optionalString(value.description),
    entryFee,
    level: optionalString(value.level),
    element: optionalString(value.element),
    section: optionalString(value.section),
    hidesUsed: optionalString(value.hides_used ?? value.hidesUsed),
    distractionsUsed: optionalString(value.distractions_used ?? value.distractionsUsed),
    itemsUsed: optionalString(value.items_used ?? value.itemsUsed),
    timeLimit1: optionalString(value.time_limit1 ?? value.timeLimit1),
    timeLimit2: optionalString(value.time_limit2 ?? value.timeLimit2),
    timeLimit3: optionalString(value.time_limit3 ?? value.timeLimit3),
  };
}

function optionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value : undefined;
}

function optionalNumber(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : undefined;
  }
  return undefined;
}

function resolveCloneTemplate(args: {
  templates: ClassTemplate[];
  organization: string;
  trialType?: string | undefined;
  classes: Class[];
}): ClassTemplate | undefined {
  const normalizedOrganization = normalizeText(args.organization);
  const normalizedTrialType = normalizeText(args.trialType);
  const sourceClasses = args.classes.filter(cls => cls.name || cls.element || cls.level);

  const candidates = args.templates.filter(template => {
    if (!template.isActive) return false;

    const templateOrganization = normalizeText(template.organization);
    const organizationMatches =
      templateOrganization === normalizedOrganization ||
      normalizedOrganization.includes(templateOrganization) ||
      templateOrganization.includes(normalizedOrganization);
    if (!organizationMatches) return false;

    if (!normalizedTrialType) return true;

    const templateTrialType = normalizeText(template.trialType);
    return (
      templateTrialType === normalizedTrialType ||
      templateTrialType.includes(normalizedTrialType) ||
      normalizedTrialType.includes(templateTrialType)
    );
  });

  const best = candidates
    .map(template => ({ template, score: scoreTemplateMatch(template, sourceClasses) }))
    .sort((a, b) => b.score - a.score)[0];

  if (!best) return undefined;
  if (sourceClasses.length > 0 && best.score === 0) return undefined;
  return best.template;
}

function scoreTemplateMatch(template: ClassTemplate, sourceClasses: Class[]): number {
  if (sourceClasses.length === 0) return 0;

  return sourceClasses.reduce((score, cls) => {
    const normalizedClassName = normalizeText(cls.name);
    const normalizedElement = normalizeText(cls.element);
    const normalizedLevel = normalizeText(cls.level);

    const hasMatchingClass = template.classDefinitions.some(def => {
      const classNameMatches =
        normalizedClassName !== '' && normalizeText(def.className) === normalizedClassName;
      const elementMatches =
        normalizedElement !== '' && normalizeText(def.element) === normalizedElement;
      const levelMatches = normalizedLevel === '' || normalizeText(def.level) === normalizedLevel;

      return classNameMatches || (elementMatches && levelMatches);
    });

    return hasMatchingClass ? score + 1 : score;
  }, 0);
}

function normalizeText(value: unknown): string {
  return String(value || '')
    .toLowerCase()
    .trim();
}
