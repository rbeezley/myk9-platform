import { describe, it, expect } from 'vitest';
import { buildCreateShowPayload as buildPayloadWithView } from '../buildCreateShowPayload';
import type { WizardShowData, WizardTrial } from '../showCreationWizardTransformers';
import type { SportClassRuleRow } from '@/types/sport-template-types';
import { createWizardTrialView } from '@/utils/wizardTrialNames';
import { SHOW_REQUIRES_CLUB_MESSAGE } from '@/services/database/shows/requireShowClub';

function buildCreateShowPayload(
  show: WizardShowData,
  trials: WizardTrial[],
  judgeDetails: Parameters<typeof buildPayloadWithView>[2],
  ruleMap: Map<string, SportClassRuleRow>,
  status: Parameters<typeof buildPayloadWithView>[4]
) {
  const trialView = createWizardTrialView(
    trials.map(trial => ({
      id: trial.id,
      trialDate: trial.trialDate,
      nameOverride: trial.nameOverride,
    })),
    []
  );
  return buildPayloadWithView(show, trials, judgeDetails, ruleMap, status, trialView);
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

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
  officials: { secretary: ['sec-uuid'], chairman: [], steward: [] },
  judgeIds: ['judge-uuid-a', 'judge-uuid-b'],
  acceptCheckPayments: true,
  acceptCashPayments: false,
  onlineEntriesEnabled: false,
  style: 'monogram',
};

const baseTrial: WizardTrial = {
  id: 'wizard-trial-1',
  nameOverride: 'Saturday Trial',
  trialDate: '2026-06-01',
  startTimeDraft: '09:00 AM',
  eventNumber: 'EVT-001',
  trialType: 'Scent Work',
  classes: [],
};

function makeRuleMap(
  key: string,
  rule: Partial<SportClassRuleRow>
): Map<string, SportClassRuleRow> {
  return new Map([[key, rule as SportClassRuleRow]]);
}

describe('buildCreateShowPayload', () => {
  // MYK9-1008: shows.club_id is NOT NULL. The wizard's online create refuses a
  // clubless show with a sentence before it calls create_show_with_children.
  it.each(['', '  '])('refuses a show with no hosting club (%j)', clubId => {
    expect(() =>
      buildCreateShowPayload({ ...baseShow, clubId }, [baseTrial], {}, new Map(), 'draft')
    ).toThrow(SHOW_REQUIRES_CLUB_MESSAGE);
  });

  it('sends the hosting club to the RPC and the local show', () => {
    const { rpcInput, localEntities } = buildCreateShowPayload(
      baseShow,
      [baseTrial],
      {},
      new Map(),
      'draft'
    );
    expect(rpcInput.p_show.club_id).toBe(baseShow.clubId);
    expect(localEntities.show.clubId).toBe(baseShow.clubId);
  });

  it('generates a unique show UUID on each call', () => {
    const r1 = buildCreateShowPayload(baseShow, [], {}, new Map(), 'unpublished');
    const r2 = buildCreateShowPayload(baseShow, [], {}, new Map(), 'unpublished');
    expect(r1.showId).not.toBe(r2.showId);
    expect(r1.showId).toMatch(UUID_PATTERN);
  });

  it('maps "unpublished" status to "draft" in rpcInput', () => {
    const { rpcInput } = buildCreateShowPayload(baseShow, [], {}, new Map(), 'unpublished');
    expect(rpcInput.p_show.status).toBe('draft');
  });

  it('maps "draft" status to "draft" in rpcInput', () => {
    const { rpcInput } = buildCreateShowPayload(baseShow, [], {}, new Map(), 'draft');
    expect(rpcInput.p_show.status).toBe('draft');
  });

  it('maps "published" status to "published" in rpcInput', () => {
    const { rpcInput } = buildCreateShowPayload(baseShow, [], {}, new Map(), 'published');
    expect(rpcInput.p_show.status).toBe('published');
  });

  // MYK9-2164: every new show takes online entries, whatever a draft or clone held.
  it.each([true, false, undefined])(
    'always sends online entries on (draft held %s) to the show RPC payload and local show',
    onlineEntriesEnabled => {
      const { rpcInput, localEntities } = buildCreateShowPayload(
        { ...baseShow, onlineEntriesEnabled },
        [],
        {},
        new Map(),
        'unpublished'
      );
      expect(rpcInput.p_show.online_entries_enabled).toBe(true);
      expect(localEntities.show.onlineEntriesEnabled).toBe(true);
    }
  );

  it('passes judgeIds straight through to p_judge_ids', () => {
    const { rpcInput } = buildCreateShowPayload(baseShow, [], {}, new Map(), 'unpublished');
    expect(rpcInput.p_judge_ids).toEqual(['judge-uuid-a', 'judge-uuid-b']);
  });

  it('passes selected premium list style to the show RPC payload and local show', () => {
    const { rpcInput, localEntities } = buildCreateShowPayload(
      { ...baseShow, style: 'heritage' },
      [],
      {},
      new Map(),
      'unpublished'
    );
    expect(rpcInput.p_show.style).toBe('heritage');
    expect(localEntities.show.style).toBe('heritage');
  });

  it('defaults premium list style to monogram when the wizard value is unset', () => {
    const { style: _style, ...showWithoutStyle } = baseShow;
    const { rpcInput, localEntities } = buildCreateShowPayload(
      showWithoutStyle,
      [],
      {},
      new Map(),
      'unpublished'
    );
    expect(rpcInput.p_show.style).toBe('monogram');
    expect(localEntities.show.style).toBe('monogram');
  });

  it('generates a UUID for each trial and maps wizard IDs in trialIdMap', () => {
    const { rpcInput, trialIdMap } = buildCreateShowPayload(
      baseShow,
      [baseTrial],
      {},
      new Map(),
      'unpublished'
    );
    expect(rpcInput.p_trials).toHaveLength(1);
    const trialId = rpcInput.p_trials[0]!.id;
    expect(trialId).toMatch(UUID_PATTERN);
    expect(trialIdMap['wizard-trial-1']).toBe(trialId);
  });

  it('sets trial status to "upcoming"', () => {
    const { rpcInput } = buildCreateShowPayload(
      baseShow,
      [baseTrial],
      {},
      new Map(),
      'unpublished'
    );
    expect(rpcInput.p_trials[0]!.status).toBe('upcoming');
  });

  it('saves derived day-scoped names in draft order while preserving explicit overrides', () => {
    const trials: WizardTrial[] = [
      { ...baseTrial, id: 'generated-1', nameOverride: undefined },
      { ...baseTrial, id: 'custom', nameOverride: 'Custom Nosework Trial' },
      { ...baseTrial, id: 'generated-2', nameOverride: undefined },
    ];

    const { rpcInput, localEntities } = buildCreateShowPayload(
      baseShow,
      trials,
      {},
      new Map(),
      'unpublished'
    );

    expect(rpcInput.p_trials.map(trial => trial.name)).toEqual([
      'Monday Trial 1',
      'Custom Nosework Trial',
      'Monday Trial 3',
    ]);
    expect(localEntities.trials.map(trial => trial.name)).toEqual([
      'Monday Trial 1',
      'Custom Nosework Trial',
      'Monday Trial 3',
    ]);
  });

  it('localEntities.show has _syncStatus synced and _localOnly false', () => {
    const { localEntities } = buildCreateShowPayload(baseShow, [], {}, new Map(), 'unpublished');
    expect(localEntities.show._syncStatus).toBe('synced');
    expect(localEntities.show._localOnly).toBe(false);
  });

  it('derives trials.registry_id from the show organization for the atomic RPC payload', () => {
    // The online create path is the RPC payload (not createTrials) — a UKC/ASCA show's
    // trials must carry the right registry_id here, or the RPC defaults them to AKC.
    const ukcShow: WizardShowData = { ...baseShow, organization: 'UKC' };
    const { rpcInput, localEntities } = buildCreateShowPayload(
      ukcShow,
      [baseTrial],
      {},
      new Map(),
      'unpublished'
    );
    expect(rpcInput.p_trials[0]!.registry_id).toBe('UKC');
    // Local IndexedDB cache written after the RPC must agree.
    expect(localEntities.trials[0]!.registryId).toBe('UKC');
  });

  it('stamps ONE registry on every trial, whatever sport each trial is (MYK9-490)', () => {
    // MYK9-490: a show may not carry trials from different sanctioning organizations,
    // enforced server-side by trg_enforce_show_registry_on_trial (SQLSTATE MK490).
    // The wizard must make that error unreachable, and it does so by INHERITANCE: the
    // registry is derived once from the show's organization and stamped on every trial,
    // so there is no per-trial registry input a secretary could set wrong.
    //
    // The trials below differ in the thing a secretary DOES choose per trial — the sport
    // — because that is exactly the case the rule permits (an AKC show running AKC Scent
    // Work alongside AKC Obedience). If the registry were ever derived per trial from
    // trialType, this is where it would diverge.
    const ukcShow: WizardShowData = { ...baseShow, organization: 'UKC' };
    const scentWork: WizardTrial = { ...baseTrial, id: 'wizard-trial-1', trialType: 'Nosework' };
    const obedience: WizardTrial = { ...baseTrial, id: 'wizard-trial-2', trialType: 'Obedience' };
    const rally: WizardTrial = { ...baseTrial, id: 'wizard-trial-3', trialType: 'Rally' };

    const { rpcInput, localEntities } = buildCreateShowPayload(
      ukcShow,
      [scentWork, obedience, rally],
      {},
      new Map(),
      'unpublished'
    );

    expect(rpcInput.p_trials.map(trial => trial.registry_id)).toEqual(['UKC', 'UKC', 'UKC']);
    expect(localEntities.trials.map(trial => trial.registryId)).toEqual(['UKC', 'UKC', 'UKC']);
    // The sports really did differ — otherwise the assertion above proves nothing.
    expect(rpcInput.p_trials.map(trial => trial.trial_type)).toEqual([
      'Nosework',
      'Obedience',
      'Rally',
    ]);
  });

  it('defaults registry_id to AKC for a non-registry organization', () => {
    const nacswShow: WizardShowData = { ...baseShow, organization: 'NACSW' };
    const { rpcInput, localEntities } = buildCreateShowPayload(
      nacswShow,
      [baseTrial],
      {},
      new Map(),
      'unpublished'
    );
    expect(rpcInput.p_trials[0]!.registry_id).toBe('AKC');
    expect(localEntities.trials[0]!.registryId).toBe('AKC');
  });

  it('stamps every trial with the show timezone for the atomic RPC payload (MYK9-831)', () => {
    // Without this, trials.timezone falls to the column's 'America/New_York'
    // default regardless of where the show actually is (e.g. a Tulsa, OK show).
    const tulsaShow: WizardShowData = { ...baseShow, timezone: 'America/Chicago' };
    const secondTrial: WizardTrial = { ...baseTrial, id: 'wizard-trial-2' };
    const { rpcInput, localEntities } = buildCreateShowPayload(
      tulsaShow,
      [baseTrial, secondTrial],
      {},
      new Map(),
      'unpublished'
    );
    expect(rpcInput.p_trials.map(trial => trial.timezone)).toEqual([
      'America/Chicago',
      'America/Chicago',
    ]);
    // Local IndexedDB cache written after the RPC must agree.
    expect(localEntities.trials.map(trial => trial.timezone)).toEqual([
      'America/Chicago',
      'America/Chicago',
    ]);
  });

  it('falls back to the browser timezone when the wizard draft has none set', () => {
    const showWithoutTimezone: WizardShowData = { ...baseShow, timezone: undefined };
    const { rpcInput, localEntities } = buildCreateShowPayload(
      showWithoutTimezone,
      [baseTrial],
      {},
      new Map(),
      'unpublished'
    );
    const browserZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(rpcInput.p_trials[0]!.timezone).toBe(browserZone);
    expect(localEntities.trials[0]!.timezone).toBe(browserZone);
  });

  it('localEntities.trials have _syncStatus synced and _localOnly false', () => {
    const { localEntities } = buildCreateShowPayload(
      baseShow,
      [baseTrial],
      {},
      new Map(),
      'unpublished'
    );
    expect(localEntities.trials[0]!._syncStatus).toBe('synced');
    expect(localEntities.trials[0]!._localOnly).toBe(false);
  });

  it('class trial_id matches the real UUID from trialIdMap', () => {
    const trialWithClass: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-1',
          customizations: {
            element: 'Container',
            level: 'Novice',
            section: 'A',
            className: 'NW1 Containers',
          },
          judgeId: 'judge-uuid-a',
        },
      ],
    };
    const { rpcInput, trialIdMap } = buildCreateShowPayload(
      baseShow,
      [trialWithClass],
      { 'judge-uuid-a': { name: 'Jane Smith', email: '', phone: '' } },
      new Map(),
      'unpublished'
    );
    expect(rpcInput.p_classes).toHaveLength(1);
    expect(rpcInput.p_classes[0]!.trial_id).toBe(trialIdMap['wizard-trial-1']);
  });

  it('rejects a class with an unresolved registry element before returning a payload', () => {
    const invalidTrial: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-invalid',
          customizations: { element: 'Unknown', level: 'Unknown', className: 'Unresolved class' },
        },
      ],
    };

    expect(() => buildCreateShowPayload(baseShow, [invalidTrial], {}, new Map(), 'draft')).toThrow(
      /Unresolved class.*element/i
    );
  });

  it('rejects a class triple that is configured for a different registry', () => {
    const ukcOnlyClass: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-ukc-only',
          customizations: {
            element: 'Container',
            level: 'Master',
            section: 'B',
            className: 'Container Master B',
          },
        },
      ],
    };

    expect(() => buildCreateShowPayload(baseShow, [ukcOnlyClass], {}, new Map(), 'draft')).toThrow(
      /Container Master B.*registry/i
    );
  });

  it('normalizes configured standalone classes to an empty level', () => {
    const standaloneClass: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-detective',
          customizations: { element: 'Detective', level: 'Detective', className: 'Detective' },
        },
      ],
    };

    const { rpcInput } = buildCreateShowPayload(
      baseShow,
      [standaloneClass],
      {},
      new Map(),
      'draft'
    );

    expect(rpcInput.p_classes).toHaveLength(1);
    expect(rpcInput.p_classes[0]!.element).toBe('Detective');
    expect(rpcInput.p_classes[0]!.level).toBeNull();
  });

  it('deduplicates aliases that normalize to the same class triple within one trial', () => {
    const duplicateClasses: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-containers',
          customizations: {
            element: 'Containers',
            level: 'Novice',
            section: 'A',
            className: 'Containers Novice',
          },
        },
        {
          templateId: 'tmpl-container',
          customizations: {
            element: 'Container',
            level: 'Novice',
            section: 'A',
            className: 'Container Novice',
          },
        },
      ],
    };

    const { rpcInput } = buildCreateShowPayload(
      baseShow,
      [duplicateClasses],
      {},
      new Map(),
      'draft'
    );

    expect(rpcInput.p_classes).toHaveLength(1);
    expect(rpcInput.p_classes[0]!.element).toBe('Container');
  });

  it('carries the per-class judgeId into p_classes[].judge_id (class-level assignment grain)', () => {
    const trialWithClass: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-1',
          customizations: {
            element: 'Container',
            level: 'Novice',
            section: 'A',
            className: 'NW1 Containers',
          },
          judgeId: 'judge-uuid-a',
        },
      ],
    };
    const { rpcInput } = buildCreateShowPayload(
      baseShow,
      [trialWithClass],
      { 'judge-uuid-a': { name: 'Jane Smith', email: '', phone: '' } },
      new Map(),
      'unpublished'
    );
    // The RPC writes one class-level judge_assignments row per class carrying a
    // judge_id; dropping this is what kept judges off the class-centric dashboard.
    expect(rpcInput.p_classes[0]!.judge_id).toBe('judge-uuid-a');
  });

  it('seeds the wizard judge onto the local class row so the cockpit names it on first render', () => {
    const judgedClass = {
      templateId: 'tmpl-1',
      customizations: {
        element: 'Container',
        level: 'Novice',
        section: 'A',
        className: 'NW1 Containers',
      },
    };
    const trialWithClasses: WizardTrial = {
      ...baseTrial,
      classes: [
        { ...judgedClass, judgeId: 'judge-uuid-a' },
        {
          ...judgedClass,
          customizations: { ...judgedClass.customizations, section: 'B' },
        },
        // A judge the wizard has no name for: the id still lands, the name does not.
        {
          ...judgedClass,
          judgeId: 'judge-uuid-unnamed',
          customizations: { ...judgedClass.customizations, level: 'Advanced', section: '' },
        },
      ],
    };
    const { localEntities } = buildCreateShowPayload(
      baseShow,
      [trialWithClasses],
      { 'judge-uuid-a': { name: 'Jane Smith', email: '', phone: '' } },
      new Map(),
      'unpublished'
    );
    expect(localEntities.classes).toHaveLength(3);
    const judged = localEntities.classes.find(c => c.section === 'A')!;
    const unjudged = localEntities.classes.find(c => c.section === 'B')!;
    const unnamed = localEntities.classes.find(c => c.level === 'Advanced')!;
    expect(unnamed.judgeId).toBe('judge-uuid-unnamed');
    expect(unnamed.judgeName).toBeUndefined();
    expect(judged.judgeId).toBe('judge-uuid-a');
    expect(judged.judgeName).toBe('Jane Smith');
    // Name parts too, so a failed later judge lookup keeps the seeded name (MYK9-494 guard).
    expect(judged.judgeFirstName).toBe('Jane');
    expect(judged.judgeLastName).toBe('Smith');
    // Never the 'TBD' placeholder: no judge means the fields stay undefined.
    expect(unjudged.judgeId).toBeUndefined();
    expect(unjudged.judgeName).toBeUndefined();
  });

  it('sends judge_id: null for a class the secretary left unassigned', () => {
    const trialWithClass: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-1',
          customizations: {
            element: 'Container',
            level: 'Novice',
            section: 'A',
            className: 'NW1 Containers',
          },
          // no judgeId
        },
      ],
    };
    const { rpcInput } = buildCreateShowPayload(
      baseShow,
      [trialWithClass],
      {},
      new Map(),
      'unpublished'
    );
    expect(rpcInput.p_classes[0]!.judge_id).toBeNull();
  });

  it('bakes timer_mode, hides_known, distraction_count, num_areas, time_limit_seconds from ruleMap', () => {
    const trialWithClass: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-1',
          customizations: {
            element: 'Container',
            level: 'Novice',
            section: 'A',
            className: 'NW1 Containers',
          },
        },
      ],
    };
    const ruleMap = makeRuleMap('tmpl-1|Container|Novice', {
      timer_mode: 'single',
      hides_known: true,
      distraction_count_min: 2,
      area_count: 1,
      max_time_seconds_fixed: 180,
    });
    const { rpcInput } = buildCreateShowPayload(
      baseShow,
      [trialWithClass],
      {},
      ruleMap,
      'unpublished'
    );
    const cls = rpcInput.p_classes[0]!;
    expect(cls.timer_mode).toBe('single');
    expect(cls.hides_known).toBe(true);
    expect(cls.distraction_count).toBe(2);
    expect(cls.num_areas).toBe(1);
    expect(cls.time_limit_seconds).toBe(180);
  });

  it('bakes num_hides from a fixed hide_count rule and mirrors it locally as hideCount', () => {
    const trialWithClass: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-1',
          customizations: { element: 'Buried', level: 'Master', className: 'Buried Master' },
        },
      ],
    };
    const ruleMap = makeRuleMap('tmpl-1|Buried|Master', {
      hides_known: false,
      hide_count_fixed: 3,
    });
    const { rpcInput, localEntities } = buildCreateShowPayload(
      baseShow,
      [trialWithClass],
      {},
      ruleMap,
      'unpublished'
    );
    expect(rpcInput.p_classes[0]!.num_hides).toBe(3);
    expect(localEntities.classes[0]!.hideCount).toBe(3);
  });

  it('sends num_hides: null for a banded hide_count rule so the judge sets it', () => {
    const trialWithClass: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-1',
          customizations: { element: 'Interior', level: 'Excellent', className: 'Interior Exc' },
        },
      ],
    };
    // A min/max band means the rule does not pin a single count; num_hides is a
    // single integer, so leaving it null keeps it judge-set rather than guessing.
    const ruleMap = makeRuleMap('tmpl-1|Interior|Excellent', {
      hides_known: false,
      hide_count_fixed: null,
      hide_count_min: 2,
      hide_count_max: 3,
    });
    const { rpcInput, localEntities } = buildCreateShowPayload(
      baseShow,
      [trialWithClass],
      {},
      ruleMap,
      'unpublished'
    );
    expect(rpcInput.p_classes[0]!.num_hides).toBeNull();
    expect(localEntities.classes[0]!.hideCount).toBeUndefined();
  });

  it('uses null for rule fields when ruleMap has no matching entry', () => {
    const trialWithClass: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-unknown',
          customizations: { element: 'Container', level: 'Novice', section: 'A', className: 'NW1' },
        },
      ],
    };
    const { rpcInput } = buildCreateShowPayload(
      baseShow,
      [trialWithClass],
      {},
      new Map(),
      'unpublished'
    );
    const cls = rpcInput.p_classes[0]!;
    expect(cls.timer_mode).toBeNull();
    expect(cls.hides_known).toBeNull();
    expect(cls.distraction_count).toBeNull();
    // Explicit null, not omitted — classes.num_hides carries a DEFAULT 1, so an
    // absent key would silently persist a wrong hide count of 1.
    expect(cls.num_hides).toBeNull();
  });

  it('produces an empty p_trials and p_classes array when no trials are passed', () => {
    const { rpcInput } = buildCreateShowPayload(baseShow, [], {}, new Map(), 'unpublished');
    expect(rpcInput.p_trials).toHaveLength(0);
    expect(rpcInput.p_classes).toHaveLength(0);
  });

  describe('date handling', () => {
    it('sends local-date strings (YYYY-MM-DD) for the show date columns', () => {
      // Late-evening local time whose UTC date is the next day — would land
      // as May 15 if cast in UTC.
      const lateNight = new Date(2026, 4, 14, 23, 59, 0).toISOString();
      const morning = new Date(2026, 4, 22, 8, 0, 0).toISOString();

      const { rpcInput } = buildCreateShowPayload(
        {
          ...baseShow,
          startDate: morning,
          endDate: morning,
          entryOpenDate: morning,
          entryCloseDate: lateNight,
        },
        [],
        {},
        new Map(),
        'unpublished'
      );
      expect(rpcInput.p_show.start_date).toBe('2026-05-22');
      expect(rpcInput.p_show.end_date).toBe('2026-05-22');
      expect(rpcInput.p_show.entry_open_date).toBe('2026-05-22');
      expect(rpcInput.p_show.entry_close_date).toBe('2026-05-14');
    });

    it('sends the trial date exactly as stored (a calendar day, never an instant)', () => {
      const { rpcInput } = buildCreateShowPayload(
        baseShow,
        [{ ...baseTrial, trialDate: '2026-05-14' }],
        {},
        new Map(),
        'unpublished'
      );
      expect(rpcInput.p_trials[0]!.date).toBe('2026-05-14');
    });

    it('passes through date-only inputs without modification', () => {
      const { rpcInput } = buildCreateShowPayload(
        { ...baseShow, startDate: '2026-06-01', endDate: '2026-06-02' },
        [],
        {},
        new Map(),
        'unpublished'
      );
      expect(rpcInput.p_show.start_date).toBe('2026-06-01');
      expect(rpcInput.p_show.end_date).toBe('2026-06-02');
    });
  });

  it('localEntities.classes have _syncStatus synced', () => {
    const trialWithClass: WizardTrial = {
      ...baseTrial,
      classes: [
        {
          templateId: 'tmpl-1',
          customizations: { element: 'Container', level: 'Novice', section: 'A', className: 'NW1' },
        },
      ],
    };
    const { localEntities } = buildCreateShowPayload(
      baseShow,
      [trialWithClass],
      {},
      new Map(),
      'unpublished'
    );
    expect(localEntities.classes[0]!._syncStatus).toBe('synced');
  });
});

describe('trial start time comes from the validated typed draft (MYK9-931)', () => {
  const build = (trial: WizardTrial) =>
    buildCreateShowPayload(baseShow, [trial], {}, new Map(), 'unpublished');

  it('refuses to build while a trial start time is blank', () => {
    expect(() => build({ ...baseTrial, startTimeDraft: '' })).toThrow(
      /start time for Saturday Trial/
    );
  });

  it('refuses to build while a trial start time is invalid', () => {
    expect(() => build({ ...baseTrial, startTimeDraft: 'soon' })).toThrow(
      /valid start time for Saturday Trial/
    );
  });

  it('saves a valid edited time exactly as typed', () => {
    const { rpcInput } = build({
      ...baseTrial,
      trialDate: '2026-06-01',
      startTimeDraft: '10:15 AM',
    });
    expect(rpcInput.p_trials[0]?.planned_start_time).toBe('10:15 AM');
  });

  it("sends each trial's own entry limit, null for none, and keeps it on the device (MYK9-3672)", () => {
    const { rpcInput, localEntities } = buildCreateShowPayload(
      baseShow,
      [
        { ...baseTrial, entryLimit: 60 },
        { ...baseTrial, id: 'wizard-trial-2', nameOverride: 'Sunday Trial' },
      ],
      {},
      new Map(),
      'draft'
    );
    expect(rpcInput.p_trials.map(trial => trial.max_total_entries)).toEqual([60, null]);
    expect(localEntities.trials.map(trial => trial.maxTotalEntries)).toEqual([60, undefined]);
  });
});
