import { fetchClassRulesForTemplate } from '@/services/sportTemplateService';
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
 * The rules saved on this device with the class templates (MYK9-3755), for a save made when
 * the server cannot be reached. A template built into the app (non-UUID id, used when the
 * templates never loaded) has none of its own, so it borrows the official template's.
 */
function deviceRules(templateId: string): SportClassRuleRow[] {
  const { templates, getTemplate } = useTemplateStore.getState();
  const own = getTemplate(templateId);
  if (!own) return [];
  if (own.ruleRows?.length) return own.ruleRows;
  const official = templates.find(
    t =>
      t.organization === own.organization && t.trialType === own.trialType && !!t.ruleRows?.length
  );
  return official?.ruleRows ?? [];
}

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
  return deviceRules(templateId);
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

  const missing = classes.filter(
    c => !ruleMap.has(`${c.templateId}|${c.triple.element}|${c.triple.level}`)
  );
  if (missing.length > 0) {
    const others = missing.length > 1 ? ` and ${missing.length - 1} more` : '';
    throw new FriendlySaveError(
      `We couldn't load the rulebook settings for ${missing[0]!.className}${others}, so nothing was saved. Check your connection, restart the app, and save again.`
    );
  }

  return ruleMap;
}
