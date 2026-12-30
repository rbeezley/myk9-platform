import {
  fetchAllSportTemplatesWithRules,
  fetchClassRulesForTemplate,
} from '@/services/sportTemplateService';
import { useTemplateStore } from '@/store/templateStore';
import { logger } from '@/services/LoggingService';
import { FriendlySaveError } from '@/utils/friendlySaveError';
import type { SportClassRuleRow } from '@/types/sport-template-types';
import type { NormalizedWizardClassSelection } from './classConfigurationValidation';

export type RuleLookupClass = Pick<
  NormalizedWizardClassSelection,
  'templateId' | 'className' | 'triple'
>;

/**
 * The classes a save writes: every new one for a new show or add-classes; in the other edit
 * modes only those on trials the show does not hold yet (as createClassDataFromWizard does).
 */
export function classesThisSaveWrites(
  classes: readonly NormalizedWizardClassSelection[],
  editMode: { showId: string; mode: string } | undefined,
  existingTrials: readonly { id: string; showId: string }[]
): readonly NormalizedWizardClassSelection[] {
  if (!editMode || editMode.mode === 'add-classes') return classes;
  const stored = new Set(existingTrials.filter(t => t.showId === editMode.showId).map(t => t.id));
  return classes.filter(c => !stored.has(c.trialId));
}

async function rulesForTemplate(templateId: string): Promise<SportClassRuleRow[]> {
  try {
    const rules = await fetchClassRulesForTemplate(templateId);
    if (rules.length > 0) return rules;
  } catch (err) {
    logger.warn('Failed to fetch rules for template', 'wizard', {
      templateId,
      error: err instanceof Error ? err.message : String(err),
    });
  }
  // The rules saved on this device with the template, for a save made without the server.
  return useTemplateStore.getState().getTemplate(templateId)?.ruleRows ?? [];
}

interface OfficialRules {
  organization: string;
  rules: readonly SportClassRuleRow[];
}

const deviceOfficialRules = (): OfficialRules[] =>
  useTemplateStore
    .getState()
    .templates.map(t => ({ organization: t.organization, rules: t.ruleRows ?? [] }));

async function serverOfficialRules(): Promise<OfficialRules[]> {
  try {
    const rows = await fetchAllSportTemplatesWithRules();
    return rows.map(row => ({ organization: row.organization, rules: row.sport_class_rules }));
  } catch (err) {
    logger.warn('Failed to fetch sport templates', 'wizard', {
      error: err instanceof Error ? err.message : String(err),
    });
    return [];
  }
}

const ruleKey = ({ templateId, triple }: RuleLookupClass) =>
  `${templateId ?? ''}|${triple.element}|${triple.level}`;

/**
 * For classes whose template id leads nowhere (a show cloned before the templates loaded
 * holds an empty one; the built-in fallback template has no rules): find the rule by the
 * class's registry, element and level.
 */
function fillByIdentity(
  ruleMap: Map<string, SportClassRuleRow>,
  classes: readonly RuleLookupClass[],
  official: readonly OfficialRules[]
): void {
  for (const c of classes) {
    if (ruleMap.has(ruleKey(c))) continue;
    const rule = official
      .filter(o => o.organization === c.triple.registryId)
      .flatMap(o => o.rules)
      .find(r => r.element === c.triple.element && (r.level ?? '') === c.triple.level);
    if (rule) ruleMap.set(ruleKey(c), rule);
  }
}

/**
 * A lookup of sport_class_rules keyed by `${templateId}|${element}|${level}`, for the classes a
 * save is about to write. Their scoring-rule fields are copied from it so scoring works fully
 * offline.
 *
 * Throws when any class has no rule (MYK9-3755): a class saved without one reads as a single
 * search area with a single timer, and nothing says so. Call it BEFORE the save's first write.
 */
export async function buildRuleMap(
  classes: readonly RuleLookupClass[]
): Promise<Map<string, SportClassRuleRow>> {
  const ruleMap = new Map<string, SportClassRuleRow>();
  const templateIds = new Set(classes.map(c => c.templateId).filter(Boolean));

  await Promise.all(
    [...templateIds].map(async templateId => {
      for (const rule of await rulesForTemplate(templateId)) {
        ruleMap.set(`${templateId}|${rule.element}|${rule.level ?? ''}`, rule);
      }
    })
  );

  fillByIdentity(ruleMap, classes, deviceOfficialRules());
  if (classes.some(c => !ruleMap.has(ruleKey(c)))) {
    fillByIdentity(ruleMap, classes, await serverOfficialRules());
  }

  const missing = classes.filter(c => !ruleMap.has(ruleKey(c)));
  if (missing.length > 0) {
    const others = missing.length > 1 ? ` and ${missing.length - 1} more` : '';
    throw new FriendlySaveError(
      `We couldn't load the rulebook settings for ${missing[0]!.className}${others}, so nothing was saved. Check your connection, restart the app, and save again.`
    );
  }

  return ruleMap;
}
