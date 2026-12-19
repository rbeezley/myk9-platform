import { AKC_SCENT_WORK_LEVELS, ELEMENT_COLUMN_HEADERS } from '@/lib/reports/entryFormTypes';
import type { ClassVariant, ElementSpec, LevelSpec, Registry, RegistrySport } from './types';

/**
 * AKC scent-work class structure, derived from the same source consts the rest of the
 * app already uses (`AKC_SCENT_WORK_LEVELS`, `ELEMENT_COLUMN_HEADERS`) so the richer
 * `RegistrySport` shape carries identical data — no drift. (Phase 0 of the multi-registry
 * plan: docs/plan-multi-registry-scent-work.md.)
 */

// Novice is split A/B by ownership; the other levels have a single base class.
const NOVICE_AB: readonly ClassVariant[] = [
  { key: 'A', label: 'A', kind: 'ownership' },
  { key: 'B', label: 'B', kind: 'ownership' },
];

// The four progression levels (Novice → Master), plus Detective as its own single-level element.
const AKC_LEVELS: readonly LevelSpec[] = [
  ...AKC_SCENT_WORK_LEVELS.map((label, i) => ({ key: label.toLowerCase(), label, order: i + 1 })),
  { key: 'detective', label: 'Detective', order: AKC_SCENT_WORK_LEVELS.length + 1 },
];

const PROGRESSION_LEVEL_KEYS = AKC_SCENT_WORK_LEVELS.map(l => l.toLowerCase());

// AKC pluralizes element names on the printed entry-blank grid (Buried stays singular).
const AKC_GRID_LABELS: Record<string, string> = {
  Container: 'Containers',
  Interior: 'Interiors',
  Exterior: 'Exteriors',
};

/** Standard grid element with Novice A/B (Container, Interior, Exterior, Buried). */
function gridElement(label: string): ElementSpec {
  return {
    key: label.toLowerCase(),
    label,
    gridLabel: AKC_GRID_LABELS[label] ?? label,
    columnHeader: ELEMENT_COLUMN_HEADERS[label as keyof typeof ELEMENT_COLUMN_HEADERS],
    grid: true,
    levels: PROGRESSION_LEVEL_KEYS,
    variantsByLevel: { novice: NOVICE_AB },
  };
}

const AKC_ELEMENTS: readonly ElementSpec[] = [
  gridElement('Container'),
  gridElement('Interior'),
  gridElement('Exterior'),
  gridElement('Buried'),
  // Handler Discrimination: same four levels (Novice also split A/B), rendered outside the grid.
  {
    key: 'hd',
    label: 'Handler Discrimination',
    columnHeader: ELEMENT_COLUMN_HEADERS['Handler Discrimination'],
    grid: false,
    levels: PROGRESSION_LEVEL_KEYS,
    variantsByLevel: { novice: NOVICE_AB },
  },
  // Detective: its own element, exactly one level, no sections.
  {
    key: 'detective',
    label: 'Detective',
    columnHeader: ELEMENT_COLUMN_HEADERS['Detective'],
    grid: false,
    levels: ['detective'],
  },
];

const akcScentWork: RegistrySport = {
  displayName: 'Scent Work',
  levels: AKC_LEVELS,
  elements: AKC_ELEMENTS,
  division: {
    container: 'Odor Search',
    interior: 'Odor Search',
    exterior: 'Odor Search',
    buried: 'Odor Search',
    hd: 'Handler Discrimination',
    detective: 'Detective',
  },
};

/**
 * Exhibitor agreement — three paragraphs joined with '\n\n'. The original three
 * blocks lived in AKCScentWorkEntryForm.tsx; this is the canonical source. Any
 * change to legal text MUST update the snapshot test in __tests__/akc.test.ts
 * and be reviewed by a human, not a model.
 */
const AKC_AGREEMENT_PARA_1 = `I certify that I am the actual owner of the dog, or that I am the duly authorized agent of the actual owner whose name I have entered. In consideration of the acceptance of this entry, I (we) agree to abide by the rules and regulations of The American Kennel Club in effect at the time of this event, and any additional rules and regulations appearing in the premium list of this event and entry form and any decision made in accord with them. I (we) agree that the club holding this event has the right to refuse this entry for cause which the club shall deem sufficient. I (we) certify and represent that the dog entered is not a hazard to persons or other dogs. In consideration of the acceptance of this entry and of the holding of this event and of the opportunity to have the dog judged and to win prizes, ribbons, or trophies, I (we) agree to hold the AKC, the event-giving club, their members, directors, governors, officers, agents, superintendents or event secretary and the owner and/or lessor of the premises and any provider of services that are necessary to hold this event and any employees or volunteers of the aforementioned parties, and any AKC approved judge, judging at this event, harmless from any claim for loss or injury which may be alleged to have been caused directly or indirectly to any person or thing by the act of this dog while in or about the event premises or grounds or near any entrance thereto, and I (we) personally assume all responsibility and liability for any such claim; and I (we) further agree to hold the aforementioned parties harmless from any claim of loss, injury or damage to this dog.`;

const AKC_AGREEMENT_PARA_2 = `Additionally, I (we) hereby assume the sole responsibility for and agree to indemnify, defend and save the aforementioned parties harmless from any and all loss and expense (including legal fees) by reason of the liability imposed by law upon any of the aforementioned parties for damage because of bodily injuries, including death at any time resulting therefrom, sustained by any person or persons, including myself (ourselves), or on account of damage to property, arising out of or in consequence of my (our) participation in this event, however such injuries, death or property damage may be caused, and whether or not the same may have been caused or may be alleged to have been caused by the negligence of the aforementioned parties or any of their employees, agents, or any other person.`;

const AKC_AGREEMENT_PARA_3 = `I (WE) AGREE THAT ANY CAUSE OF ACTION, CONTROVERSY OR CLAIM ARISING OUT OF OR RELATED TO THE ENTRY, EXHIBITION OR ATTENDANCE AT THE EVENT BETWEEN THE AKC AND THE EVENT-GIVING CLUB (UNLESS OTHERWISE STATED IN THIS PREMIUM LIST) AND MYSELF (OURSELVES) OR AS TO THE CONSTRUCTION, INTERPRETATION AND EFFECT OF THIS AGREEMENT SHALL BE SETTLED BY ARBITRATION PURSUANT TO THE APPLICABLE RULES OF THE AMERICAN ARBITRATION ASSOCIATION. HOWEVER, PRIOR TO ARBITRATION ALL APPLICABLE AKC BYLAWS, RULES, REGULATIONS, AND PROCEDURES MUST FIRST BE FOLLOWED AS SET FORTH IN THE AKC CHARTER AND BYLAWS, RULES, REGULATIONS, PUBLISHED POLICIES AND GUIDELINES.`;

export const AKC_EXHIBITOR_AGREEMENT = [
  AKC_AGREEMENT_PARA_1,
  AKC_AGREEMENT_PARA_2,
  AKC_AGREEMENT_PARA_3,
].join('\n\n');

/**
 * MYK9-2043: AKC Scent Work Regulations Ch. 3 §15 (docs/rulebooks/akc-scent-work-regulations.txt):
 * "The premium list must also include the statement: ...". Quoted exactly; the rulebook text
 * file's spaces before each period are PDF-extraction artifacts, not part of the sentence.
 */
export const AKC_PREMIUM_SCOUTING_STATEMENT =
  'It is not appropriate to scout the trial location prior to the trial date. Many search locations are real-life environments and such visits may risk the host losing the opportunity to use the location in the future.';

/**
 * MYK9-3126: the standing rules an AKC Scent Work premium repeats for exhibitors, put in our own
 * words from the Regulations for AKC Scent Work (amended August 2025). Nothing here is club
 * specific: a club's own check-in times and deadlines belong in its Show Hours and Trial
 * Information, so none is named in these paragraphs.
 */
export const AKC_PREMIUM_SPORT_RULES: ReadonlyArray<{ label: string; text: string }> = [
  {
    label: 'Eligible Dogs and Condition of the Dog',
    text: 'AKC Scent Work classes are open to dogs at least six months old that are individually registered with the AKC, recorded in the FSS program, have a PAL number, or are enrolled in the AKC Canine Partners program. A dog with an acceptable foreign registration that is not yet registered with the AKC may compete for 30 days under that number. A dog with bandages, sutures or visible wounds is not eligible, and a female in season may not participate. Dogs with physical challenges, and deaf or blind dogs, may enter under the conditions in the Regulations.',
  },
  {
    label: 'Novice A and Novice B',
    text: 'Novice A is open to dogs that have not completed a title for that element or a comparable title with another organization, and whose handler is neither a Scent Work judge nor has ever worked as a professional detection dog handler. Novice B is open to all dogs. Advanced requires the Novice title for that element, Excellent requires the Advanced title, and Master requires the Excellent title. The Detective class requires a Master title in the Odor Search division. A dog may enter up to two levels of difficulty for an element in a trial, and may enter a class only once per event.',
  },
  {
    label: 'Moving Up and Entering the Wrong Class',
    text: 'A dog may enter only classes for which it is eligible, and may enter a class only once per event. A move-up transfer may be requested when, by the owner’s records, the dog and handler are eligible and the dog completed the title requirements after the closing date. A move-down transfer may be requested when the owner mistakenly entered a class the dog is not eligible for, and a lateral transfer when the owner mistakenly entered the dog in Section A and it is not eligible. A club is not required to accept transfers after entries close, and the premium states whether it does. Where a premium does not say, transfers are allowed. A transfer request must be in writing and presented to the trial secretary; the AKC Scent Work Regulations, Chapter 3, Section 21, set the timing, and a premium states any different rule for moving up between concurrently held trials. A transfer is always a change from one entry into another: adding a new entry is not a transfer and cannot be accepted after entries close.',
  },
  {
    label: 'Check-In and Handler’s Briefing',
    text: 'Handlers check in at the trial secretary’s table in the staging area. The judge gives a short handler’s briefing before each class, within view of the search area. It covers the off-leash option, the number of hides when known, the maximum hide height and the maximum search time, and handlers may ask questions. The judge may state the number and type of distractions but does not point them out. No dogs may be present during the briefing.',
  },
  {
    label: 'Warm-Up Area',
    text: 'The club designates a warm-up area with one labeled container for each target odor used in that day’s trial. Each team should limit its warm-up to two minutes or less so that others can use the area. Training on the trial grounds is allowed only in the designated warm-up area.',
  },
  {
    label: 'Posting of Results',
    text: 'The results of each class are posted at the trial location as soon as is feasible after the class ends, with placements one through four marked. Posted results are preliminary and may change on the judge’s review.',
  },
];

export const akcRegistry: Registry = {
  id: 'AKC',
  name: 'American Kennel Club',
  shortName: 'A.K.C.',
  licenseLanguage: 'An A.K.C. Licensed Trial',
  memberClubLanguage: 'A member club of the American Kennel Club',
  exhibitorAgreement: AKC_EXHIBITOR_AGREEMENT,
  premiumScoutingStatement: AKC_PREMIUM_SCOUTING_STATEMENT,
  premiumRequiredStatement: null,
  premiumSportRules: AKC_PREMIUM_SPORT_RULES,
  registrationField: {
    label: 'A.K.C. registration number',
    pattern: null,
  },
  sports: {
    'scent-work': akcScentWork,
  },
  dogFields: {
    required: ['registeredName', 'callName', 'breed', 'sex', 'registrationNumber'],
    wanted: ['dateOfBirth'],
    optional: ['variety', 'sire', 'dam', 'breeder', 'placeOfBirth'],
  },
};
