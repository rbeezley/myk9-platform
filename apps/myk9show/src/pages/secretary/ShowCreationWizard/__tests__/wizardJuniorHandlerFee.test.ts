import { describe, it, expect } from 'vitest';
import { buildCreateShowPayload } from '../buildCreateShowPayload';
import {
  showToShowInput,
  transformWizardDataToShow,
  type WizardShowData,
} from '../showCreationWizardTransformers';
import {
  assertJuniorHandlerFee,
  juniorHandlerFeeError,
  seedJuniorHandlerFee,
  wizardJuniorHandlerFee,
} from '../wizardJuniorHandlerFee';
import { getShowDetailsValidationIssues } from '../showCreationWizardValidation';
import { SHOW_FIELD } from '../wizardFieldIds';
import { buildEditModeDraft } from '../buildEditModeDraft';
import type { Show } from '@/types/show-types';
import { createWizardTrialView } from '@/utils/wizardTrialNames';

const baseShow: WizardShowData = {
  name: 'Spring Scent Work',
  organization: 'AKC',
  startDate: '2026-06-01',
  endDate: '2026-06-02',
  location: 'Roseville, CA',
  clubId: 'aaaaaaaa-0000-4000-8000-000000000001',
  entryOpenDate: '2026-04-01',
  entryCloseDate: '2026-05-15',
  preEntryFee: 30,
  dayOfShowFee: 35,
  startingArmbandNumber: 100,
  officials: { secretary: [], chairman: [], steward: [] },
  judgeIds: [],
  acceptCheckPayments: true,
  acceptCashPayments: false,
  onlineEntriesEnabled: false,
  style: 'monogram',
};

const build = (show: WizardShowData) =>
  buildCreateShowPayload(show, [], {}, new Map(), 'unpublished', createWizardTrialView([], []));

describe('wizardJuniorHandlerFee', () => {
  it.each([
    ['a positive fee', { organization: 'AKC', juniorHandlerFee: 15 }, 15],
    ['a cents fee', { organization: 'UKC', juniorHandlerFee: 12.5 }, 12.5],
    ['zero (no junior tier)', { organization: 'AKC', juniorHandlerFee: 0 }, undefined],
    ['unset', { organization: 'AKC' }, undefined],
    ['NaN', { organization: 'AKC', juniorHandlerFee: Number.NaN }, undefined],
    ['a negative', { organization: 'AKC', juniorHandlerFee: -5 }, undefined],
    [
      'an ASCA show that kept a typed fee',
      { organization: 'ASCA', juniorHandlerFee: 15 },
      undefined,
    ],
  ])('%s', (_label, show, expected) => {
    expect(wizardJuniorHandlerFee(show)).toBe(expected);
  });

  it('seeds a positive stored fee and nothing else', () => {
    expect(seedJuniorHandlerFee('15')).toEqual({ juniorHandlerFee: 15 });
    expect(seedJuniorHandlerFee('0')).toEqual({});
    expect(seedJuniorHandlerFee('')).toEqual({});
    expect(seedJuniorHandlerFee(undefined)).toEqual({});
  });
});

describe('an over-limit fee cannot reach a save (step-rail bypass)', () => {
  // The Details step blocks it on Next, but the step rail can jump back to Review and save
  // without revalidating Details. Every write path must refuse it by itself.
  const over = { ...baseShow, juniorHandlerFee: 100000 };

  it('refuses in buildCreateShowPayload, before any RPC is built', () => {
    expect(() => build(over)).toThrow('Junior handler fee must be less than $100,000');
  });

  it('refuses in transformWizardDataToShow, which the edit and offline saves use', () => {
    expect(() =>
      transformWizardDataToShow(
        over,
        [],
        {},
        [],
        'unpublished',
        undefined,
        createWizardTrialView([], [])
      )
    ).toThrow('Junior handler fee must be less than $100,000');
  });

  it('does not refuse an ASCA draft holding a stale over-limit fee', () => {
    expect(() => build({ ...over, organization: 'ASCA' })).not.toThrow();
  });
});

describe('junior handler fee through show creation', () => {
  it('sends the fee to create_show_with_children and the local show', () => {
    const { rpcInput, localEntities } = build({ ...baseShow, juniorHandlerFee: 15 });
    expect(rpcInput.p_show.junior_handler_fee).toBe(15);
    expect(localEntities.show.juniorHandlerFee).toBe(15);
  });

  it.each([
    ['unset', { ...baseShow }],
    ['zero', { ...baseShow, juniorHandlerFee: 0 }],
    ['ASCA', { ...baseShow, organization: 'ASCA', juniorHandlerFee: 15 }],
  ])('names no junior_handler_fee key when the fee is %s', (_label, show) => {
    const { rpcInput, localEntities } = build(show);
    // An absent key keeps creation working against a database without the column
    // and an un-updated create_show_with_children.
    expect('junior_handler_fee' in rpcInput.p_show).toBe(false);
    expect('juniorHandlerFee' in localEntities.show).toBe(false);
  });

  it('carries the fee as a string through transformWizardDataToShow and showToShowInput', () => {
    const view = createWizardTrialView([], []);
    const withFee = transformWizardDataToShow(
      { ...baseShow, juniorHandlerFee: 15 },
      [],
      {},
      [],
      'unpublished',
      undefined,
      view
    );
    expect(withFee.juniorHandlerFee).toBe('15');
    expect(showToShowInput(withFee).juniorHandlerFee).toBe('15');

    const without = transformWizardDataToShow(baseShow, [], {}, [], 'unpublished', undefined, view);
    expect('juniorHandlerFee' in without).toBe(false);
    expect('juniorHandlerFee' in showToShowInput(without)).toBe(false);
  });
});

describe('the junior fee cannot be above the lowest regular fee (MYK9-1975)', () => {
  const message = (limit: string) =>
    `The junior fee can't be more than ${limit}, the lowest class fee in this show.`;

  it('blocks Next on the Details step, beside the junior fee', () => {
    const issues = getShowDetailsValidationIssues({
      ...baseShow,
      officials: { secretary: ['p1'], chairman: ['p2'], steward: [] },
      preEntryFee: 15,
      juniorHandlerFee: 20,
    });
    expect(issues).toContainEqual({ field: SHOW_FIELD.juniorHandlerFee, message: message('$15') });
  });

  it('counts a day-of fee below the pre-entry fee', () => {
    expect(() => build({ ...baseShow, dayOfShowFee: 12.5, juniorHandlerFee: 15 })).toThrow(
      message('$12.50')
    );
  });

  it('refuses in both write paths, so the step rail cannot bypass it', () => {
    const over = { ...baseShow, preEntryFee: 10, juniorHandlerFee: 15 };
    expect(() => build(over)).toThrow(message('$10'));
    expect(() =>
      transformWizardDataToShow(
        over,
        [],
        {},
        [],
        'unpublished',
        undefined,
        createWizardTrialView([], [])
      )
    ).toThrow(message('$10'));
  });

  it('allows a junior fee equal to the lowest regular fee', () => {
    const { rpcInput } = build({ ...baseShow, juniorHandlerFee: 30 });
    expect(rpcInput.p_show.junior_handler_fee).toBe(30);
  });

  it('does not limit an ASCA draft, which writes no junior fee', () => {
    expect(() =>
      build({ ...baseShow, organization: 'ASCA', preEntryFee: 10, juniorHandlerFee: 15 })
    ).not.toThrow();
  });
});

describe('the wizard over a show saved before the limit (MYK9-1975)', () => {
  // Edit mode never edits the junior fee (it lives on the show edit panel), so the draft it
  // builds carries none, and an existing over-limit fee cannot block adding trials or classes.
  const legacyShow = {
    id: 'show-1',
    name: 'Heartland',
    organization: 'AKC',
    startDate: '2026-10-10',
    endDate: '2026-10-11',
    location: 'Venue',
    clubId: 'club-1',
    entryOpenDate: '2026-09-01',
    entryCloseDate: '2026-10-01',
    preEntryFee: '10',
    dayOfShowFee: '35',
    juniorHandlerFee: '20',
    assignedJudges: [],
  } as unknown as Show;

  it('builds an edit draft that carries no junior fee and saves', () => {
    const draft = buildEditModeDraft({
      editMode: { showId: 'show-1', mode: 'add-trials' } as never,
      existingShow: legacyShow,
      showTrials: [],
      existingClasses: [],
      people: [],
    });
    expect('juniorHandlerFee' in draft.show).toBe(false);
    expect(() =>
      transformWizardDataToShow(
        { ...baseShow, ...draft.show, style: 'monogram' } as WizardShowData,
        [],
        {},
        [],
        'unpublished',
        undefined,
        createWizardTrialView([], [])
      )
    ).not.toThrow();
  });
});

describe('junior fee against setup fee grid class fees (MYK9-3044)', () => {
  const show = { organization: 'AKC', juniorHandlerFee: 15, preEntryFee: 25 };

  it('refuses a junior fee above a class fee set in the grid, as the server does', () => {
    expect(juniorHandlerFeeError(show, [10, 30])).toBe(
      "The junior fee can't be more than $10, the lowest class fee in this show."
    );
    expect(() => assertJuniorHandlerFee(show, [10])).toThrow('$10');
  });

  it('passes when every class fee is at least the junior fee', () => {
    expect(juniorHandlerFeeError(show, [15, 30])).toBeUndefined();
    expect(() => assertJuniorHandlerFee(show)).not.toThrow();
  });
});
