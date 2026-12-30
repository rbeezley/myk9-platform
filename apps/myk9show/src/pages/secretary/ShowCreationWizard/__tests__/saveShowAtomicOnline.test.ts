import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { QueryClient } from '@tanstack/react-query';
import type { WizardShowData, WizardTrial } from '../showCreationWizardTransformers';
import { createWizardTrialView } from '@/utils/wizardTrialNames';

const rpcMock = vi.fn();
vi.mock('@/services/database/supabaseClient', () => ({
  supabase: { rpc: (...args: unknown[]) => rpcMock(...args) },
}));

const showsSetMock = vi.fn();
const trialsSetMock = vi.fn();
const classesSetMock = vi.fn();
vi.mock('@/services/replication/ReplicatedShowsTable', () => ({
  replicatedShowsTable: { set: (...a: unknown[]) => showsSetMock(...a) },
}));
vi.mock('@/services/replication/ReplicatedTrialsTable', () => ({
  replicatedTrialsTable: { set: (...a: unknown[]) => trialsSetMock(...a) },
}));
vi.mock('@/services/replication/ReplicatedClassesTable', () => ({
  replicatedClassesTable: { set: (...a: unknown[]) => classesSetMock(...a) },
}));

vi.mock('@/services/sportTemplateService', () => ({
  fetchClassRulesForTemplate: vi.fn().mockResolvedValue([]),
  fetchAllSportTemplatesWithRules: vi.fn().mockResolvedValue([]),
}));

const addShowLegacyMock = vi.fn();
const existingShowsMock: { current: unknown[] } = { current: [] };
vi.mock('@/store/showStore', () => ({
  useShowStore: {
    getState: () => ({ shows: existingShowsMock.current, addShowLegacy: addShowLegacyMock }),
  },
}));

vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  showQueryKeys: {
    detail: (id: string) => ['shows', id],
    lists: () => ['shows', 'list'],
  },
}));

vi.mock('@/services/LoggingService', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), debug: vi.fn() },
}));

const notificationsWarningMock = vi.fn();
vi.mock('@/lib/notifications', () => ({
  notifications: {
    warning: (...a: unknown[]) => notificationsWarningMock(...a),
    success: vi.fn(),
    error: vi.fn(),
    info: vi.fn(),
  },
}));

import { friendlySaveError } from '@/utils/friendlySaveError';
import {
  fetchAllSportTemplatesWithRules,
  fetchClassRulesForTemplate,
} from '@/services/sportTemplateService';
import type { SportClassRuleRow } from '@/types/sport-template-types';

// Import after mocks so the module-under-test picks them up.
import { OfficialsNotAssignedError } from '../showSaveErrors';
import { saveShowAtomicOnline as saveShowAtomicOnlineWithView } from '../saveShowAtomicOnline';
import type { SaveShowAtomicOnlineArgs } from '../saveShowAtomicOnline';

function saveShowAtomicOnline(args: Omit<SaveShowAtomicOnlineArgs, 'trialView'>) {
  const trialView = createWizardTrialView(
    args.trials.map(trial => ({
      id: trial.id,
      trialDate: trial.trialDate,
      nameOverride: trial.nameOverride,
    })),
    []
  );
  return saveShowAtomicOnlineWithView({ ...args, trialView });
}

const baseShow: WizardShowData = {
  name: 'Test Show',
  organization: 'AKC',
  startDate: '2026-06-01',
  endDate: '2026-06-02',
  location: 'Somewhere',
  latitude: 36.15,
  longitude: -95.99,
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

const baseTrials: WizardTrial[] = [];

const trialWithOneClass = {
  id: 'trial-1',
  trialDate: '2026-06-01',
  startTimeDraft: '08:00 AM',
  eventNumber: '',
  trialType: 'scent_work',
  classes: [
    {
      templateId: 't1',
      customizations: {
        className: 'Container Novice A',
        element: 'Container',
        level: 'Novice',
        section: 'A',
      },
    },
  ],
} as unknown as WizardTrial;

function makeQueryClient(): QueryClient {
  return {
    setQueryData: vi.fn(),
    invalidateQueries: vi.fn(),
  } as unknown as QueryClient;
}

describe('saveShowAtomicOnline', () => {
  beforeEach(() => {
    rpcMock.mockReset();
    showsSetMock.mockReset();
    trialsSetMock.mockReset();
    classesSetMock.mockReset();
    addShowLegacyMock.mockReset();
    notificationsWarningMock.mockReset();
    existingShowsMock.current = [];
  });

  it('keeps the SQLSTATE of a failed rpc so a PostgREST diagnostic never reads as authored text', async () => {
    rpcMock.mockResolvedValue({
      error: { code: 'PGRST204', message: "Could not find the 'nickname' column of 'shows'" },
    });

    const failure = await saveShowAtomicOnline({
      show: baseShow,
      trials: baseTrials,
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient: makeQueryClient(),
      triggerSync: vi.fn().mockResolvedValue(undefined),
    }).catch((error: unknown) => error);

    expect(friendlySaveError(failure)).toEqual({
      title: "Couldn't save your changes",
      description: 'Your changes are still here. Try again.',
    });
  });

  it('creates nothing when the sport rules fail to load (MYK9-3755)', async () => {
    vi.mocked(fetchClassRulesForTemplate).mockRejectedValueOnce(new TypeError('Failed to fetch'));

    const failure = await saveShowAtomicOnline({
      show: baseShow,
      trials: [trialWithOneClass],
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient: makeQueryClient(),
      triggerSync: vi.fn().mockResolvedValue(undefined),
    }).catch((error: unknown) => error);

    expect(rpcMock).not.toHaveBeenCalled();
    expect(friendlySaveError(failure).description).toContain(
      'rulebook settings for Container Novice A'
    );
  });

  it('writes the rule for a cloned class that carries no template id (MYK9-3755)', async () => {
    rpcMock.mockResolvedValue({ error: null });
    vi.mocked(fetchAllSportTemplatesWithRules).mockResolvedValueOnce([
      {
        organization: 'AKC',
        sport_class_rules: [{ element: 'Container', level: 'Novice', area_count: 2 }],
      },
    ] as never);
    const cloned = {
      ...trialWithOneClass,
      classes: trialWithOneClass.classes.map(c => ({ ...c, templateId: '' })),
    };

    await saveShowAtomicOnline({
      show: baseShow,
      trials: [cloned],
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient: makeQueryClient(),
      triggerSync: vi.fn().mockResolvedValue(undefined),
    });

    expect(rpcMock).toHaveBeenCalledWith(
      'create_show_with_children',
      expect.objectContaining({ p_classes: [expect.objectContaining({ num_areas: 2 })] })
    );
  });

  it('calls supabase.rpc with create_show_with_children and the built payload', async () => {
    rpcMock.mockResolvedValue({ error: null });

    await saveShowAtomicOnline({
      show: baseShow,
      trials: baseTrials,
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient: makeQueryClient(),
      triggerSync: vi.fn().mockResolvedValue(undefined),
    });

    expect(rpcMock).toHaveBeenCalledWith(
      'create_show_with_children',
      expect.objectContaining({
        p_show: expect.objectContaining({
          name: 'Test Show',
          club_id: baseShow.clubId,
          latitude: 36.15,
          longitude: -95.99,
          status: 'draft',
          style: 'monogram',
        }),
        p_trials: [],
        p_classes: [],
        p_judge_ids: [],
      })
    );
  });

  it('keeps venue coordinates in the immediate saved-show cache', async () => {
    rpcMock.mockResolvedValue({ error: null });

    const result = await saveShowAtomicOnline({
      show: baseShow,
      trials: baseTrials,
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient: makeQueryClient(),
      triggerSync: vi.fn().mockResolvedValue(undefined),
    });

    expect(result.savedShow).toMatchObject({ latitude: 36.15, longitude: -95.99 });
  });

  it('refuses an over-limit junior handler fee before calling the RPC', async () => {
    await expect(
      saveShowAtomicOnline({
        show: { ...baseShow, juniorHandlerFee: 100000 },
        trials: baseTrials,
        judgeDetails: {},
        clubs: [],
        status: 'unpublished',
        queryClient: makeQueryClient(),
        triggerSync: vi.fn().mockResolvedValue(undefined),
      })
    ).rejects.toThrow('Junior handler fee must be less than $100,000');
    expect(rpcMock).not.toHaveBeenCalled();
  });

  it('carries the junior handler fee on the saved show and its cache entries', async () => {
    rpcMock.mockResolvedValue({ error: null });
    const queryClient = makeQueryClient();

    const withFee = await saveShowAtomicOnline({
      show: { ...baseShow, juniorHandlerFee: 15 },
      trials: baseTrials,
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient,
      triggerSync: vi.fn().mockResolvedValue(undefined),
    });
    expect(withFee.savedShow.juniorHandlerFee).toBe('15');
    expect(queryClient.setQueryData).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ juniorHandlerFee: '15' })
    );

    const without = await saveShowAtomicOnline({
      show: baseShow,
      trials: baseTrials,
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient: makeQueryClient(),
      triggerSync: vi.fn().mockResolvedValue(undefined),
    });
    expect('juniorHandlerFee' in without.savedShow).toBe(false);
  });

  it('returns and caches the selected premium list style on the saved show', async () => {
    rpcMock.mockResolvedValue({ error: null });
    const queryClient = makeQueryClient();

    const result = await saveShowAtomicOnline({
      show: { ...baseShow, style: 'heritage' },
      trials: baseTrials,
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient,
      triggerSync: vi.fn().mockResolvedValue(undefined),
    });

    expect(result.savedShow.style).toBe('heritage');
    expect(queryClient.setQueryData).toHaveBeenCalledWith(
      expect.any(Array),
      expect.objectContaining({ style: 'heritage' })
    );
  });

  it('seeds IndexedDB with set(id, data, false) after a successful RPC', async () => {
    rpcMock.mockResolvedValue({ error: null });

    await saveShowAtomicOnline({
      show: baseShow,
      trials: baseTrials,
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient: makeQueryClient(),
      triggerSync: vi.fn().mockResolvedValue(undefined),
    });

    expect(showsSetMock).toHaveBeenCalledTimes(1);
    expect(showsSetMock.mock.calls[0]![2]).toBe(false);
  });

  it('seeds the wizard judge onto the replicated class row (MYK9-1382)', async () => {
    vi.mocked(fetchClassRulesForTemplate).mockResolvedValueOnce([
      { element: 'Container', level: 'Novice' } as SportClassRuleRow,
    ]);
    rpcMock.mockResolvedValue({ error: null });
    const judgedTrial: WizardTrial = {
      id: 'wizard-trial-judged',
      trialType: 'Scent Work',
      trialDate: '2026-06-01',
      startTimeDraft: '09:00 AM',
      eventNumber: 'EVT-1',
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

    await saveShowAtomicOnline({
      show: baseShow,
      trials: [judgedTrial],
      judgeDetails: { 'judge-uuid-a': { name: 'Jane Smith', email: '', phone: '' } },
      clubs: [],
      status: 'unpublished',
      queryClient: makeQueryClient(),
      triggerSync: vi.fn().mockResolvedValue(undefined),
    });

    expect(classesSetMock).toHaveBeenCalledTimes(1);
    expect(classesSetMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ judgeId: 'judge-uuid-a', judgeName: 'Jane Smith' }),
      false
    );
  });

  it('rethrows RPC errors so the caller can surface them', async () => {
    rpcMock.mockResolvedValue({ error: { message: 'boom' } });

    await expect(
      saveShowAtomicOnline({
        show: baseShow,
        trials: baseTrials,
        judgeDetails: {},
        clubs: [],
        status: 'unpublished',
        queryClient: makeQueryClient(),
        triggerSync: vi.fn().mockResolvedValue(undefined),
      })
    ).rejects.toThrow('boom');

    expect(showsSetMock).not.toHaveBeenCalled();
  });

  it('rejects invalid class identity before the atomic RPC or local cache writes', async () => {
    const invalidTrial: WizardTrial = {
      id: 'wizard-trial-invalid',
      trialType: 'Scent Work',
      trialDate: '2026-06-01',
      startTimeDraft: '09:00 AM',
      eventNumber: 'EVT-INVALID',
      classes: [
        {
          templateId: 'template-invalid',
          customizations: { className: 'Unknown class', element: 'Unknown', level: 'Unknown' },
        },
      ],
    };

    await expect(
      saveShowAtomicOnline({
        show: baseShow,
        trials: [invalidTrial],
        judgeDetails: {},
        clubs: [],
        status: 'unpublished',
        queryClient: makeQueryClient(),
        triggerSync: vi.fn().mockResolvedValue(undefined),
      })
    ).rejects.toThrow(/Unknown class.*element/i);

    expect(rpcMock).not.toHaveBeenCalled();
    expect(showsSetMock).not.toHaveBeenCalled();
    expect(trialsSetMock).not.toHaveBeenCalled();
    expect(classesSetMock).not.toHaveBeenCalled();
  });

  it('does not throw when IndexedDB seeding fails after a successful RPC', async () => {
    rpcMock.mockResolvedValue({ error: null });
    showsSetMock.mockRejectedValueOnce(new Error('indexeddb-down'));
    const triggerSync = vi.fn().mockResolvedValue(undefined);

    await expect(
      saveShowAtomicOnline({
        show: baseShow,
        trials: baseTrials,
        judgeDetails: {},
        clubs: [],
        status: 'unpublished',
        queryClient: makeQueryClient(),
        triggerSync,
      })
    ).resolves.toBeDefined();

    expect(triggerSync).toHaveBeenCalled();
  });

  it('reports a grant failure as a PARTIAL success, naming the show that already exists', async () => {
    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === 'grant_show_official') return { error: { message: 'forbidden' } };
      return { error: null };
    });

    const showWithOfficial: WizardShowData = {
      ...baseShow,
      officials: { secretary: ['11111111-0000-4000-8000-000000000001'], chairman: [], steward: [] },
    };

    await expect(
      saveShowAtomicOnline({
        show: showWithOfficial,
        trials: baseTrials,
        judgeDetails: {},
        clubs: [],
        status: 'unpublished',
        queryClient: makeQueryClient(),
        triggerSync: vi.fn().mockResolvedValue(undefined),
      })
    ).rejects.toBeInstanceOf(OfficialsNotAssignedError);

    // The show row is committed before the grants run. Carrying the id lets the
    // caller KEEP the show and navigate to it instead of compensating-deleting
    // it and inviting a retry -- which mints a fresh UUID and duplicates it.
    await expect(
      saveShowAtomicOnline({
        show: showWithOfficial,
        trials: baseTrials,
        judgeDetails: {},
        clubs: [],
        status: 'unpublished',
        queryClient: makeQueryClient(),
        triggerSync: vi.fn().mockResolvedValue(undefined),
      })
    ).rejects.toMatchObject({ failedCount: 1, showId: expect.any(String) });
  });

  it('calls insert_show_passcodes(p_show_id) with no codes payload and surfaces the returned plaintexts', async () => {
    const serverPlaintexts = {
      admin: 'aq8m2',
      judge: null,
      steward: 's4nf3',
      exhibitor: 'eh2p9',
    };
    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === 'insert_show_passcodes') return { data: [serverPlaintexts], error: null };
      return { error: null };
    });

    const result = await saveShowAtomicOnline({
      show: baseShow,
      trials: baseTrials,
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient: makeQueryClient(),
      triggerSync: vi.fn().mockResolvedValue(undefined),
    });

    const passcodeCall = rpcMock.mock.calls.find(c => c[0] === 'insert_show_passcodes');
    expect(passcodeCall).toBeDefined();
    // The new signature takes ONLY p_show_id — generation is server-side so
    // there's no p_codes payload (client can't detect UNIQUE collisions).
    expect(passcodeCall![1]).toEqual({ p_show_id: result.showId });

    // Server-generated plaintexts flow back to the caller via result.passcodes.
    expect(result.passcodes).toEqual(serverPlaintexts);
  });

  it('returns passcodes: null and warns when insert_show_passcodes fails (show still created)', async () => {
    rpcMock.mockImplementation(async (fn: string) => {
      if (fn === 'insert_show_passcodes')
        return { data: null, error: { message: 'pepper missing' } };
      return { error: null };
    });

    const result = await saveShowAtomicOnline({
      show: baseShow,
      trials: baseTrials,
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient: makeQueryClient(),
      triggerSync: vi.fn().mockResolvedValue(undefined),
    });

    expect(result.passcodes).toBeNull();
    expect(result.passcodeError).toBe(
      'Could not generate show access codes. Please try again below.'
    );
    expect(result.showId).toBeTruthy();
    expect(result.savedShow.name).toBe('Test Show');
  });

  it('skips addShowLegacy when the show is already in the store (idempotent retry)', async () => {
    rpcMock.mockResolvedValue({ error: null });

    // Seed the store with the id that buildCreateShowPayload will generate next
    // so the dedup guard trips. baseTrials is empty, so randomUUID is only
    // called once (for the showId).
    const seededId = '22222222-0000-4000-8000-000000000002';
    const uuidSpy = vi
      .spyOn(crypto, 'randomUUID')
      .mockReturnValueOnce(seededId as `${string}-${string}-${string}-${string}-${string}`);
    existingShowsMock.current = [{ id: seededId }];

    await saveShowAtomicOnline({
      show: baseShow,
      trials: baseTrials,
      judgeDetails: {},
      clubs: [],
      status: 'unpublished',
      queryClient: makeQueryClient(),
      triggerSync: vi.fn().mockResolvedValue(undefined),
    });

    expect(addShowLegacyMock).not.toHaveBeenCalled();
    uuidSpy.mockRestore();
  });
});
