import { render, screen, waitFor, within } from '@/test/utils/testUtils';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Show } from '@/types/show-types';

const mockResetWizard = vi.fn();
const mockBeginCloneHydration = vi.fn();
const mockFailCloneHydration = vi.fn();
const mockCancelCloneHydration = vi.fn();
const mockCompleteCloneHydration = vi.fn();
const mockCloneHydration = {
  status: 'idle' as 'idle' | 'hydrating' | 'ready' | 'failed',
  sourceShowId: null as string | null,
  sourceShowName: null as string | null,
  failureReason: undefined as 'load-failed' | undefined,
};
const mockGetClassesByTrialId = vi.hoisted(() => vi.fn());
const mockDraft: {
  show: Record<string, unknown>;
  trials: unknown[];
  suggestedShowName: string | null;
} = { show: {}, trials: [], suggestedShowName: null };

const mockShows: Show[] = [
  {
    id: 'show-1',
    name: 'Heartland Spring Trial',
    organization: 'UKC',
    startDate: '2026-05-15',
    endDate: '2026-05-16',
    location: 'Heartland Arena\nTulsa, OK',
    clubId: 'club-1',
    entryOpenDate: '2026-03-01',
    entryCloseDate: '2026-04-30',
    preEntryFee: '28',
    dayOfShowFee: '35',
    startingArmbandNumber: 250,
    acceptCheckPayments: true,
    acceptCashPayments: true,
    status: 'completed',
    assignedJudges: [{ judgeId: 'judge-1', judgeName: 'Alex Judge', assignedClasses: ['class-1'] }],
    trials: [
      {
        id: 'trial-1',
        name: 'Friday Trial 1',
        date: '2026-05-15',
        trialNumber: 'OLD-123',
        status: 'completed',
        trialType: 'Nosework',
        classes: [
          {
            id: 'class-1',
            name: 'Novice Containers',
            level: 'Novice',
            element: 'Containers',
            section: 'B',
            entryFee: 28,
            hidesUsed: '2',
            distractionsUsed: '1',
            itemsUsed: 'Furniture, Cabinets',
            timeLimit1: '3:00',
            timeLimit2: '2:00',
            timeLimit3: '',
          },
        ],
      },
    ],
  } as unknown as Show,
];

let mockShowsQueryState: { data: Show[]; isLoading: boolean; isError: boolean } = {
  data: mockShows,
  isLoading: false,
  isError: false,
};

vi.mock('@/store/wizardStore', () => ({
  useWizardStore: vi.fn(() => ({
    resetWizard: mockResetWizard,
    beginCloneHydration: mockBeginCloneHydration,
    failCloneHydration: mockFailCloneHydration,
    cancelCloneHydration: mockCancelCloneHydration,
    completeCloneHydration: mockCompleteCloneHydration,
    cloneHydration: mockCloneHydration,
    cloneGeneration: 1,
    show: mockDraft.show,
    trials: mockDraft.trials,
    suggestedShowName: mockDraft.suggestedShowName,
  })),
}));

vi.mock('@/hooks/queries/useShowsDatabase', () => ({
  useShowsQuery: vi.fn(() => mockShowsQueryState),
}));

vi.mock('@/store/userStore', () => ({
  useUserStore: vi.fn(() => ({
    people: [
      {
        id: 'judge-1',
        firstName: 'Alex',
        lastName: 'Judge',
        email: 'alex@example.com',
        phone: '555-0101',
        judgeQualifications: [{ organization: 'UKC' }],
      },
    ],
  })),
}));

vi.mock('@/hooks/useUserClubIds', () => ({
  useUserClubIds: vi.fn(() => new Set(['club-1'])),
}));

vi.mock('@/hooks/useTemplates', () => ({
  useTemplates: vi.fn(() => ({
    templates: [
      {
        id: 'tmpl-nosework',
        organization: 'UKC',
        trialType: 'Nosework',
        isActive: true,
        classDefinitions: [
          {
            className: 'Novice Containers',
            element: 'Containers',
            level: 'Novice',
            displayOrder: 1,
          },
        ],
      },
    ],
  })),
}));

vi.mock('@/services/replication/pastShowLoader', () => ({ ensureShowLoaded: async () => 'ready' }));
vi.mock('@/services/database/shows', () => ({
  getShowById: async (id: string) => ({
    data: mockShowsQueryState.data.find(show => show.id === id) ?? null,
    error: null,
  }),
}));
vi.mock('@/services/mappers/showMappers', () => ({ mapDatabaseToShow: (row: unknown) => row }));
vi.mock('@/services/database/classes', () => ({
  getClassesByTrialId: mockGetClassesByTrialId,
}));

import { CloneFromShowCombobox } from '../CloneFromShowCombobox';

async function selectSourceShow(options: { waitForCompletion?: boolean } = {}) {
  const user = userEvent.setup();
  const rendered = render(<CloneFromShowCombobox />);

  await user.click(screen.getByRole('button', { name: /select an existing show to clone/i }));
  const list =
    screen.getByText('Heartland Spring Trial').closest('[data-radix-popper-content-wrapper]') ??
    document.body;
  await user.click(within(list as HTMLElement).getByText('Heartland Spring Trial'));

  if (options.waitForCompletion !== false) {
    await waitFor(() => expect(mockCloneHydration.status).not.toBe('hydrating'));
    rendered.rerender(<CloneFromShowCombobox />);
  }

  return { user, rerender: rendered.rerender };
}

describe('CloneFromShowCombobox', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    Object.assign(mockDraft, { show: {}, trials: [], suggestedShowName: null });
    Object.assign(mockCloneHydration, {
      status: 'idle',
      sourceShowId: null,
      sourceShowName: null,
      failureReason: undefined,
    });
    mockResetWizard.mockImplementation(() => {
      Object.assign(mockCloneHydration, {
        status: 'idle',
        sourceShowId: null,
        sourceShowName: null,
        failureReason: undefined,
      });
    });
    mockBeginCloneHydration.mockImplementation((sourceShowId, sourceShowName) => {
      Object.assign(mockCloneHydration, { status: 'hydrating', sourceShowId, sourceShowName });
      return 1;
    });
    mockFailCloneHydration.mockImplementation(() => {
      Object.assign(mockCloneHydration, { status: 'failed', failureReason: 'load-failed' });
    });
    mockCancelCloneHydration.mockImplementation(() => {
      Object.assign(mockCloneHydration, {
        status: 'idle',
        sourceShowId: null,
        sourceShowName: null,
        failureReason: undefined,
      });
    });
    mockCompleteCloneHydration.mockImplementation((_generation, snapshot) => {
      if (mockCloneHydration.status !== 'hydrating') return;
      Object.assign(mockCloneHydration, {
        status: 'ready',
        sourceShowId: snapshot.sourceShowId,
        sourceShowName: snapshot.sourceShowName,
      });
    });
    mockShowsQueryState = { data: mockShows, isLoading: false, isError: false };
    mockGetClassesByTrialId.mockResolvedValue({ data: [], error: null });
  });

  it('prefills non-date show fields and leaves all date fields blank', async () => {
    await selectSourceShow();

    expect(mockResetWizard).not.toHaveBeenCalled();
    expect(mockCompleteCloneHydration).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        show: expect.objectContaining({
          name: 'Heartland Spring Trial',
          organization: 'UKC',
          location: 'Heartland Arena\nTulsa, OK',
          clubId: 'club-1',
          preEntryFee: 28,
          dayOfShowFee: 35,
          startingArmbandNumber: 250,
          acceptCheckPayments: true,
          acceptCashPayments: true,
          startDate: '',
          endDate: '',
          entryOpenDate: '',
          entryCloseDate: '',
        }),
      })
    );
  });

  describe('a form with entries of her own (MYK9-2958)', () => {
    async function pickSourceOverTypedEntries() {
      mockDraft.show = { name: 'Autumn Test Trial', preEntryFee: 47, dayOfShowFee: 0 };
      const user = userEvent.setup();
      render(<CloneFromShowCombobox />);
      await user.click(screen.getByRole('button', { name: /select an existing show to clone/i }));
      await user.click(await screen.findByText('Heartland Spring Trial'));
      return user;
    }

    it('asks before replacing and names the typed name and exact fee', async () => {
      await pickSourceOverTypedEntries();

      const dialog = await screen.findByRole('alertdialog');
      expect(dialog).toHaveTextContent('Show name: Autumn Test Trial');
      expect(dialog).toHaveTextContent('Pre-entry fee: $47.00');
      expect(mockBeginCloneHydration).not.toHaveBeenCalled();
    });

    it('keeps her entries when she cancels', async () => {
      const user = await pickSourceOverTypedEntries();

      await user.click(await screen.findByRole('button', { name: "Keep what I've entered" }));

      expect(mockBeginCloneHydration).not.toHaveBeenCalled();
      expect(mockCompleteCloneHydration).not.toHaveBeenCalled();
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });

    it('clones only after she chooses to replace', async () => {
      const user = await pickSourceOverTypedEntries();

      await user.click(await screen.findByRole('button', { name: 'Replace with clone' }));

      await waitFor(() => expect(mockCompleteCloneHydration).toHaveBeenCalled());
      expect(mockBeginCloneHydration).toHaveBeenCalledWith('show-1', 'Heartland Spring Trial');
    });

    it('does not ask when the only name is the one the app suggested', async () => {
      mockDraft.show = { name: 'Club October 2026' };
      mockDraft.suggestedShowName = 'Club October 2026';
      await selectSourceShow();

      expect(screen.queryByRole('alertdialog')).toBeNull();
      expect(mockCompleteCloneHydration).toHaveBeenCalled();
    });
  });

  it('copies assigned judges when the person record is available', async () => {
    await selectSourceShow();

    expect(mockCompleteCloneHydration).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        judgeDetails: {
          'judge-1': {
            name: 'Alex Judge',
            email: 'alex@example.com',
            phone: '555-0101',
            certifications: ['UKC'],
            notes: '',
          },
        },
      })
    );
  });

  it('copies production-shaped trial and class structure while clearing trial date and event number', async () => {
    await selectSourceShow();

    await waitFor(() =>
      expect(mockCompleteCloneHydration).toHaveBeenCalledWith(
        1,
        expect.objectContaining({
          trials: [
            {
              nameOverride: 'Friday Trial 1',
              trialDate: '',
              eventNumber: '',
              trialType: 'Nosework',
              classes: [
                {
                  templateId: 'tmpl-nosework',
                  customizations: {
                    className: 'Novice Containers',
                    element: 'Containers',
                    level: 'Novice',
                    section: 'B',
                    entryFee: 28,
                    hidesUsed: '2',
                    distractionsUsed: '1',
                    itemsUsed: 'Furniture, Cabinets',
                    timeLimit1: '3:00',
                    timeLimit2: '2:00',
                    timeLimit3: '',
                  },
                  judgeId: 'judge-1',
                },
              ],
            },
          ],
        })
      )
    );
  });

  it('leaves scent-work rule fields undefined when the source class has none set', async () => {
    const sourceTrial = mockShows[0]!.trials![0]!;
    const sourceClass = sourceTrial.classes![0]!;
    mockShowsQueryState = {
      data: [
        {
          ...mockShows[0]!,
          trials: [
            {
              ...sourceTrial,
              classes: [
                {
                  ...sourceClass,
                  hidesUsed: undefined,
                  distractionsUsed: undefined,
                  itemsUsed: undefined,
                  timeLimit1: undefined,
                  timeLimit2: undefined,
                  timeLimit3: undefined,
                },
              ],
            },
          ],
        } as Show,
      ],
      isLoading: false,
      isError: false,
    };

    await selectSourceShow();

    expect(mockCompleteCloneHydration).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        trials: [
          expect.objectContaining({
            classes: [
              expect.objectContaining({
                customizations: expect.objectContaining({
                  hidesUsed: undefined,
                  distractionsUsed: undefined,
                  itemsUsed: undefined,
                  timeLimit1: undefined,
                  timeLimit2: undefined,
                  timeLimit3: undefined,
                }),
              }),
            ],
          }),
        ],
      })
    );
  });

  it('hydrates missing classes from the class service before cloning', async () => {
    const sourceTrial = mockShows[0]!.trials![0]!;
    mockShowsQueryState = {
      data: [
        {
          ...mockShows[0]!,
          trials: [{ ...sourceTrial, classes: [] }],
        } as Show,
      ],
      isLoading: false,
      isError: false,
    };
    mockGetClassesByTrialId.mockResolvedValueOnce({
      data: [
        {
          id: 'class-1',
          name: 'Novice Containers',
          element: 'Containers',
          level: 'Novice',
          section: 'B',
          entry_fee: 28,
        },
      ],
      error: null,
    });

    await selectSourceShow();

    await waitFor(() => expect(mockGetClassesByTrialId).toHaveBeenCalledWith('trial-1'));
    expect(mockCompleteCloneHydration).toHaveBeenCalledWith(
      1,
      expect.objectContaining({
        trials: [
          expect.objectContaining({
            nameOverride: 'Friday Trial 1',
            trialDate: '',
            eventNumber: '',
            trialType: 'Nosework',
            classes: [
              expect.objectContaining({
                templateId: 'tmpl-nosework',
                customizations: expect.objectContaining({ className: 'Novice Containers' }),
                judgeId: 'judge-1',
              }),
            ],
          }),
        ],
      })
    );
  });

  // The clone's status and recovery actions belong to CloneStatusBanner
  // (CloneStatusBanner.test.tsx); the picker steps aside while a clone is in any state.
  it('hides itself while a clone is loading so only the status banner is shown', async () => {
    const sourceTrial = mockShows[0]!.trials![0]!;
    mockShowsQueryState = {
      data: [{ ...mockShows[0]!, trials: [{ ...sourceTrial, classes: [] }] } as Show],
      isLoading: false,
      isError: false,
    };
    mockGetClassesByTrialId.mockReturnValueOnce(new Promise(() => {}));

    const { rerender } = await selectSourceShow({ waitForCompletion: false });
    rerender(<CloneFromShowCombobox />);
    await flushPromises();

    expect(mockBeginCloneHydration).toHaveBeenCalledWith('show-1', 'Heartland Spring Trial');
    expect(screen.queryByRole('button', { name: /select a past show/i })).toBeNull();
    expect(screen.queryByRole('button', { name: /cancel clone|start fresh/i })).toBeNull();
  });

  it('renders nothing when there are no prior shows to clone', () => {
    mockShowsQueryState = { data: [], isLoading: false, isError: false };

    render(<CloneFromShowCombobox />);

    expect(screen.queryByRole('button', { name: /select an existing show to clone/i })).toBeNull();
  });

  it('shows a non-blocking plain-English message when prior shows fail to load', () => {
    mockShowsQueryState = { data: [], isLoading: false, isError: true };

    render(<CloneFromShowCombobox />);

    expect(screen.getByText(/we could not load previous shows/i)).toBeVisible();
    expect(screen.getByText(/you can still enter this show manually/i)).toBeVisible();
    expect(screen.queryByRole('button', { name: /select an existing show to clone/i })).toBeNull();
  });
});

function flushPromises(): Promise<void> {
  return new Promise(resolve => {
    setTimeout(resolve, 0);
  });
}
