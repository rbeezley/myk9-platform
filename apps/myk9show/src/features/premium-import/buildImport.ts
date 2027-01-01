/**
 * MYK9-3040: turn a reading into form values. Pure. Only blank fields are filled, a date only
 * while it is still ahead, and anything uncertain is left blank and reported.
 */
import { formatCurrency } from '@/utils/format';
import { getWizardClassIdentityKey } from '@/components/shows/wizard/steps/ClassSelectionStep.helpers';
import { newWizardTrialId } from '@/store/wizardStore.seedTrials';
import { defaultTrialType } from '@/store/wizardStore.trialType';
import type { ShowDraft, WizardState } from '@/store/wizardStore';
import type { ClassTemplate } from '@/types/template.types';
import type { User } from '@/types/user-types';
import type {
  PremiumExtraction,
  PremiumValueKey,
} from '../../../../../supabase/functions/_shared/premiumImport.ts';
import { matchClass, matchJudge, sportTemplates } from './matchPremium';
import type { PremiumFilled, PremiumImport, PremiumShowKey, PremiumStep } from './types';

export interface BuildImportContext {
  fileName: string;
  draft: Pick<
    WizardState,
    'show' | 'trials' | 'suggestedShowName' | 'judgeDetails' | 'seededTrialIds'
  >;
  clubName: string;
  people: readonly User[];
  templates: ClassTemplate[];
  /** Today as yyyy-MM-dd. */
  today: string;
}

export interface BuiltImport {
  show: Partial<ShowDraft>;
  /** Undefined leaves her trials alone. */
  trials?: WizardState['trials'] | undefined;
  judgeDetails: WizardState['judgeDetails'];
  record: PremiumImport;
}

const plain = (value: string) => value.toLowerCase().replace(/[^a-z0-9]+/g, '');

type Fill = <K extends PremiumShowKey>(
  key: K,
  source: PremiumValueKey,
  label: string,
  value: ShowDraft[K],
  shown: string
) => void;

const ahead = (date: string, today: string) => date !== '' && date > today;

/** Fees only as one plain amount, dates only while they are still ahead. */
function fillFeesAndDates(
  reading: PremiumExtraction,
  current: ShowDraft,
  today: string,
  fill: Fill
): void {
  const priceVaries = reading.fee_caveats.some(c => c.kind === 'tier' || c.kind === 'per_class');
  const juniorVaries = reading.fee_caveats.some(c => c.kind === 'junior');
  for (const [key, source, label, uncertain] of [
    ['preEntryFee', 'pre_entry_fee', 'Pre-entry fee', priceVaries],
    ['dayOfShowFee', 'day_of_show_fee', 'Day-of-show fee', priceVaries],
    // ASCA cannot derive junior status: the wizard hides the field and never saves it.
    [
      'juniorHandlerFee',
      'junior_handler_fee',
      'Junior handler fee',
      juniorVaries || current.organization === 'ASCA',
    ],
  ] as const) {
    const amount = Number(reading[source].value);
    if (!uncertain && amount > 0 && !current[key]) {
      fill(key, source, label, amount, formatCurrency(amount));
    }
  }
  for (const [key, source, label] of [
    ['startDate', 'start_date', 'Start date'],
    ['endDate', 'end_date', 'End date'],
  ] as const) {
    const date = reading[source].value;
    if (ahead(date, today) && !current[key]) {
      fill(key, source, label, new Date(`${date}T00:00:00`).toISOString(), date);
    }
  }
  for (const [key, source, label] of [
    ['entryOpenDate', 'entry_open_date', 'Entries open'],
    ['entryCloseDate', 'entry_close_date', 'Entries close'],
  ] as const) {
    const date = reading[source].value;
    if (ahead(date, today) && !current[key]) fill(key, source, label, date, date);
  }
}

/** Classes, in trials of their own. Nothing to add leaves her trials alone. */
function buildTrials(
  readTrials: PremiumExtraction['trials'],
  allTemplates: ClassTemplate[],
  organization: string,
  today: string
) {
  const unmatchedClasses: PremiumImport['unmatchedClasses'] = [];
  const repeatedClasses: PremiumImport['repeatedClasses'] = [];
  const classEvidence: PremiumImport['classEvidence'] = {};
  if (!readTrials.some(trial => trial.classes.length > 0)) {
    return {
      trials: undefined,
      unmatchedClasses,
      repeatedClasses,
      classEvidence,
    };
  }
  const templates = sportTemplates(allTemplates, organization);
  const trials: WizardState['trials'] = readTrials.map(trial => {
    const id = newWizardTrialId();
    const seen = new Set<string>();
    const classes = trial.classes.flatMap(cls => {
      const text = cls.written || [cls.element, cls.level, cls.section].join(' ').trim();
      const item = matchClass(templates, cls);
      if (!item) {
        unmatchedClasses.push({ text, page: cls.page });
        return [];
      }
      const key = getWizardClassIdentityKey(item);
      if (seen.has(key)) {
        repeatedClasses.push({ text, page: cls.page });
        return [];
      }
      seen.add(key);
      classEvidence[`${id}|${key}`] = { text, page: cls.page };
      return [item];
    });
    return {
      id,
      ...(trial.name ? { nameOverride: trial.name } : {}),
      trialDate: ahead(trial.date, today) ? trial.date : '',
      eventNumber: '',
      trialType: defaultTrialType(organization),
      classes,
    };
  });
  return { trials, unmatchedClasses, repeatedClasses, classEvidence };
}

export function buildImport(reading: PremiumExtraction, context: BuildImportContext): BuiltImport {
  const { draft, today } = context;
  const show: Partial<ShowDraft> = {};
  const filled: PremiumFilled[] = [];
  const notes: string[] = [];

  function fill<K extends PremiumShowKey>(
    key: K,
    source: PremiumValueKey,
    label: string,
    value: ShowDraft[K],
    shown: string
  ) {
    show[key] = value;
    const { quote, page } = reading[source];
    filled.push({ key, label, shown, quote, page });
  }

  const name = reading.show_name.value;
  if (name && (!draft.show.name || draft.show.name === draft.suggestedShowName)) {
    fill('name', 'show_name', 'Show name', name, name);
  }
  const location = reading.location.value;
  if (location && !draft.show.location) {
    fill('location', 'location', 'Location', location, location);
  }

  const hasClasses = draft.trials.some(trial => trial.classes.length > 0);
  const known = reading.registry !== 'OTHER' && reading.scent_work;
  const organization = known && !hasClasses ? reading.registry : draft.show.organization;
  if (organization !== draft.show.organization) show.organization = organization;
  if (!known) {
    notes.push(
      'This does not read as an AKC, UKC or ASCA scent work premium, so classes and judges were not filled in.'
    );
  }

  fillFeesAndDates(reading, { ...draft.show, organization }, today, fill);

  if (reading.club_name) {
    const read = plain(reading.club_name);
    const host = plain(context.clubName);
    if (host && !read.includes(host) && !host.includes(read)) {
      notes.push(
        `The premium names ${reading.club_name}. The host club stays ${context.clubName}.`
      );
    }
  }

  if (organization !== draft.show.organization) {
    notes.push(
      `Organization set to ${organization}: this reads as an ${organization} scent work premium.`
    );
  }
  const { trials, unmatchedClasses, repeatedClasses, classEvidence } = buildTrials(
    known && !hasClasses ? reading.trials : [],
    context.templates,
    organization,
    today
  );

  const feeNotes = reading.fee_caveats.map(({ quote, page }) => ({ text: quote, page }));

  const judgeDetails: WizardState['judgeDetails'] = {};
  const judges = (known ? reading.judges : []).map(({ name: judgeName, page }) => {
    const person = matchJudge(context.people, judgeName, organization);
    if (!person) return { name: judgeName, page };
    if (draft.show.judgeIds.includes(person.id)) {
      return { name: judgeName, page, judgeId: person.id };
    }
    judgeDetails[person.id] = {
      name: `${person.firstName} ${person.lastName}`,
      email: person.email ?? '',
      phone: '',
    };
    return { name: judgeName, page, judgeId: person.id };
  });
  const added = Object.keys(judgeDetails);
  if (added.length > 0) show.judgeIds = [...draft.show.judgeIds, ...added];

  const needs: PremiumStep[] = [];
  if (feeNotes.length > 0 || filled.some(f => f.key.endsWith('Fee'))) needs.push('fees');
  if (judges.length > 0 || reading.officials.length > 0) needs.push('judges');
  if (Object.keys(classEvidence).length > 0 || unmatchedClasses.length > 0) needs.push('classes');

  return {
    show,
    trials,
    judgeDetails,
    record: {
      fileName: context.fileName,
      filled,
      before: {
        show: draft.show,
        trials: draft.trials,
        seededTrialIds: draft.seededTrialIds,
        suggestedShowName: draft.suggestedShowName,
      },
      feeNotes,
      judges,
      officials: reading.officials,
      classEvidence,
      repeatedClasses,
      unmatchedClasses,
      notes,
      needs,
      confirmed: [],
    },
  };
}
