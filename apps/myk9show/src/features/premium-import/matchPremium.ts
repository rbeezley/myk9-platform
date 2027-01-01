/** MYK9-3040: match a premium's words to the registry's class list and to known judges. */
import { buildWizardClassItem } from '@/components/shows/wizard/steps/ClassSelectionStep.helpers';
import { isPersonQualifiedForOrganization } from '@/features/judges/qualifiedJudges';
import { getRegistrySportName } from '@/features/registries';
import type { ClassTemplate } from '@/types/template.types';
import type { User } from '@/types/user-types';
import type { PremiumClass } from '../../../../../supabase/functions/_shared/premiumImport.ts';

const norm = (value: unknown) =>
  String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();

/** "Interiors" in a premium is the registry's "Interior". */
const word = (value: unknown) => norm(value).replace(/s$/, '');

export function sportTemplates(templates: ClassTemplate[], organization: string): ClassTemplate[] {
  const sport = norm(getRegistrySportName(organization));
  return templates.filter(
    template =>
      template.isActive &&
      norm(template.organization) === norm(organization) &&
      norm(template.trialType).includes(sport)
  );
}

/** The one class the registry means by these words, or undefined. Never a guess. */
export function matchClass(templates: ClassTemplate[], cls: PremiumClass) {
  for (const template of templates) {
    const sameClass = template.classDefinitions.filter(
      def => word(def.element) === word(cls.element) && norm(def.level) === norm(cls.level)
    );
    const exact = sameClass.filter(def => norm(def.section) === norm(cls.section));
    // A premium that names no section matches only a class that has one form.
    const found =
      exact.length === 1 ? exact : !cls.section && sameClass.length === 1 ? sameClass : [];
    if (found[0]) return buildWizardClassItem(found[0], template.id);
  }
  return undefined;
}

/** A judge is preselected only when exactly one qualified person carries that exact name. */
export function matchJudge(
  people: readonly User[],
  name: string,
  organization: string
): User | undefined {
  const matches = people.filter(
    person =>
      norm(`${person.firstName} ${person.lastName}`) === norm(name) &&
      isPersonQualifiedForOrganization(person, organization)
  );
  return matches.length === 1 ? matches[0] : undefined;
}
