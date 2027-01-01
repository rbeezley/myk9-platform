import { beforeEach, describe, expect, it } from 'vitest';

import { useWizardStore } from '@/store/wizardStore';
import { pickPersistedDraft } from '@/store/wizardStore.draft';
import type { ClassTemplate } from '@/types/template.types';
import type { User } from '@/types/user-types';
import { parsePremiumExtraction } from '../../../../../supabase/functions/_shared/premiumImport.ts';
import { buildImport, type BuildImportContext } from './buildImport';
import { applyImport, removeImport } from './draft';

const template = {
  id: 'akc-scent',
  organization: 'AKC',
  trialType: 'Scent Work',
  isActive: true,
  classDefinitions: [
    { element: 'Interior', level: 'Novice', section: 'A', className: 'Interior Novice A' },
    { element: 'Interior', level: 'Novice', section: 'B', className: 'Interior Novice B' },
    { element: 'Buried', level: 'Master', className: 'Buried Master' },
  ],
} as unknown as ClassTemplate;

const judge = (id: string, firstName: string, lastName: string) =>
  ({
    id,
    firstName,
    lastName,
    judgeQualifications: [{ organization: 'AKC', status: 'Active' }],
  }) as unknown as User;

const value = (text: string) => ({ value: text, page: 1, quote: text });
const cls = (element: string, level: string, section = '') => ({
  element,
  level,
  section,
  written: `${element} ${level}`,
  page: 2,
});

function reading(overrides: Record<string, unknown> = {}) {
  return parsePremiumExtraction({
    is_premium: true,
    registry: 'AKC',
    scent_work: true,
    show_name: value('Fall Scent Work'),
    pre_entry_fee: value('28'),
    junior_handler_fee: value('15'),
    start_date: value('2026-03-01'),
    entry_open_date: value('2027-06-01'),
    judges: [
      { name: 'Pat Judge', role: '', page: 3 },
      { name: 'Sam Unknown', role: '', page: 3 },
    ],
    trials: [
      {
        name: 'Saturday',
        date: '2026-03-01',
        classes: [
          cls('Interiors', 'Novice', 'A'),
          cls('Buried', 'Master'),
          cls('Interior', 'Novice'),
        ],
      },
    ],
    ...overrides,
  });
}

const context = (): BuildImportContext => ({
  fileName: 'premium.pdf',
  draft: useWizardStore.getState(),
  clubName: 'Test Club',
  people: [judge('j1', 'Pat', 'Judge')],
  templates: [template],
  today: '2027-01-01',
});

describe('premium import', () => {
  beforeEach(() => {
    useWizardStore.getState().resetWizard();
  });

  it('fills plain fees and future dates, and leaves past dates blank', () => {
    const { show, trials } = buildImport(reading(), context());
    expect(show).toMatchObject({
      name: 'Fall Scent Work',
      preEntryFee: 28,
      juniorHandlerFee: 15,
      entryOpenDate: '2027-06-01',
    });
    expect(show.startDate).toBeUndefined();
    expect(show.dayOfShowFee).toBeUndefined();
    expect(trials?.[0].trialDate).toBe('');
  });

  it('leaves the entry fees blank when the price depends on how many classes', () => {
    const built = buildImport(
      reading({ fee_caveats: [{ kind: 'tier', page: 4, quote: '$28 first, $25 each after' }] }),
      context()
    );
    expect(built.show.preEntryFee).toBeUndefined();
    expect(built.record.needs).toContain('fees');
  });

  it('adds only classes the registry names one way, and reports the rest', () => {
    const { trials, record } = buildImport(reading(), context());
    expect(trials?.[0].classes.map(c => c.customizations.className)).toEqual([
      'Interior Novice A',
      'Buried Master',
    ]);
    expect(record.unmatchedClasses).toEqual([{ text: 'Interior Novice', page: 2 }]);
  });

  it('selects a judge only on one exact qualified name', () => {
    const { show, record } = buildImport(reading(), context());
    expect(show.judgeIds).toEqual(['j1']);
    expect(record.judges.map(j => j.judgeId)).toEqual(['j1', undefined]);

    const twins = buildImport(reading(), {
      ...context(),
      people: [judge('j1', 'Pat', 'Judge'), judge('j2', 'Pat', 'Judge')],
    });
    expect(twins.show.judgeIds).toBeUndefined();
  });

  it('never overwrites what she typed or classes she chose', () => {
    useWizardStore.getState().updateShowData({ name: 'My Show', preEntryFee: 30 });
    useWizardStore.setState({
      trials: [
        {
          id: 't',
          trialDate: '',
          eventNumber: '',
          classes: [{ templateId: 'x', customizations: {} }],
        },
      ],
    });
    const built = buildImport(reading(), context());
    expect(built.show.name).toBeUndefined();
    expect(built.show.preEntryFee).toBeUndefined();
    expect(built.trials).toBeUndefined();
  });

  it('remove clears what came from the PDF and keeps what she changed', () => {
    applyImport(buildImport(reading(), context()));
    expect(pickPersistedDraft(useWizardStore.getState()).premiumImport?.fileName).toBe(
      'premium.pdf'
    );
    useWizardStore.getState().updateShowData({ preEntryFee: 32 });

    removeImport();

    const state = useWizardStore.getState();
    expect(state.show).toMatchObject({ name: '', preEntryFee: 32, judgeIds: [] });
    expect(state.trials).toEqual([]);
    expect(state.premiumImport).toBeNull();
  });

  it('keeps trials she dated or numbered herself', () => {
    useWizardStore.setState({
      trials: [{ id: 't', trialDate: '2027-05-01', eventNumber: '123', classes: [] }],
    });
    const built = buildImport(reading(), context());
    expect(built.trials).toBeUndefined();
    expect(built.record.notes.join(' ')).toMatch(/trials were kept/);
  });

  it('adds a class printed twice only once', () => {
    const twice = [cls('Buried', 'Master'), cls('Buried', 'Master')];
    const built = buildImport(
      reading({ trials: [{ name: '', date: '', classes: twice }] }),
      context()
    );
    expect(built.trials?.[0].classes).toHaveLength(1);
    expect(built.record.repeatedClasses).toHaveLength(1);
  });

  it('removes a trial whose judge was filled in automatically', () => {
    applyImport(buildImport(reading(), context()));
    useWizardStore.setState(state => ({
      trials: state.trials.map(trial => ({
        ...trial,
        classes: trial.classes.map(item => ({ ...item, judgeId: 'j1' })),
      })),
    }));
    removeImport();
    expect(useWizardStore.getState().trials).toEqual([]);
  });

  it('leaves a judge she had already picked, on apply and on remove', () => {
    useWizardStore.getState().addJudgeToShow('j1', { name: 'Pat Judge', email: '', phone: '' });
    const built = buildImport(reading(), context());
    expect(built.record.judges[0]).toMatchObject({ judgeId: 'j1' });
    applyImport(built);
    removeImport();
    expect(useWizardStore.getState().show.judgeIds).toEqual(['j1']);
  });

  it('asks about officials even when no judge was read', () => {
    const built = buildImport(
      reading({ judges: [], officials: [{ name: 'Lee Chair', role: 'Chairman', page: 2 }] }),
      context()
    );
    expect(built.record.needs).toContain('judges');
  });

  it('does not fill fees she has already been past, or a junior fee for ASCA', () => {
    useWizardStore.setState({ completedSteps: [0, 1] });
    expect(buildImport(reading(), context()).show.preEntryFee).toBeUndefined();
    useWizardStore.setState({ completedSteps: [] });
    expect(
      buildImport(reading({ registry: 'ASCA' }), context()).show.juniorHandlerFee
    ).toBeUndefined();
  });

  it('does not survive a reset', () => {
    applyImport(buildImport(reading(), context()));
    useWizardStore.getState().resetWizard();
    expect(useWizardStore.getState().premiumImport).toBeNull();
  });
});
