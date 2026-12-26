import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Route, Routes } from 'react-router-dom';
import { render, screen } from '@/test/utils/testUtils';
import ShowCloseStep from '../ShowCloseStep';
import type { DevicePayment } from '@/features/payments/deskPayments/deskPaymentDevice';

const entriesState = vi.hoisted(() => ({
  value: {
    data: undefined as unknown[] | undefined,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  },
}));

const submissionsState = vi.hoisted(() => ({
  value: {
    data: [{ status: 'sent', trial_id: 'trial-1' }] as unknown[] | undefined,
    isError: false,
    refetch: vi.fn(),
  },
}));

const device = vi.hoisted(() => ({ read: vi.fn(), account: vi.fn() }));

vi.mock('@/features/payments/deskPayments/deskPaymentDevice', () => ({
  DESK_PAYMENTS_CHANGED_EVENT: 'myk9:desk-payments-changed',
  deviceAccount: device.account,
  readDeskPaymentsOnDevice: device.read,
  announceDeskPaymentsChanged: vi.fn(),
}));
vi.mock('@/features/payments/deskPayments/sendDeskPayment', () => ({
  checkRefusedPayment: vi.fn(async () => 'unknown'),
  removeSavedPayment: vi.fn(),
  refusalText: (error: string | undefined) => error ?? '',
}));
vi.mock('@/services/replication/sharedMutationManager', () => ({
  mutationManager: { retryFailedMutation: vi.fn() },
}));

const scoreChangesMock = vi.hoisted(() => vi.fn(async () => new Map<string, string>()));

vi.mock('@/services/database/entries/scoreAudit', () => ({
  getFileScoreChangesSince: scoreChangesMock,
}));
vi.mock('@/features/results-tab/useClassUnsyncedScores', () => ({
  classHasUnsyncedScores: async () => false,
}));
vi.mock('@/features/results-tab/useResultsTabData', () => ({
  useResultsTabData: () => ({ rows: [] }),
}));
vi.mock('@/services/replication', () => ({
  replicatedEntriesTable: { subscribe: () => () => {} },
}));

const incidentsMock = vi.hoisted(() => vi.fn(async (): Promise<unknown[]> => []));

const trialStoreState = vi.hoisted(() => ({
  trials: [
    { id: 'trial-1', showId: 'show-1', status: 'active', trialDate: '2026-10-10' },
    { id: 'trial-other', showId: 'show-2', status: 'active', trialDate: '2026-10-10' },
  ],
  trialClasses: {
    'trial-1': [
      { id: 'class-1', status: 'completed' },
      { id: 'class-2', status: '' },
    ],
  } as Record<string, Array<{ id: string; status: string }>>,
  trialsReadStatus: 'success',
  trialsHasConfirmedSnapshot: true,
  trialClassesReadStatus: 'success',
  trialClassesHasConfirmedSnapshot: true,
  loadTrials: vi.fn(),
  loadTrialClasses: vi.fn(),
}));

vi.mock('@/store/trialStore', () => ({
  useTrialStore: (selector: (state: typeof trialStoreState) => unknown) =>
    selector(trialStoreState),
}));

vi.mock('@/hooks/useFastShowDetails', () => ({
  useFastShowDetails: () => ({
    show: { id: 'show-1', status: 'active', startDate: '2026-10-10', endDate: '2026-10-11' },
    isLoading: false,
  }),
}));

vi.mock('@/hooks/queries/useEntriesDatabase', () => ({
  useSecretaryShowEntriesQuery: () => entriesState.value,
}));

vi.mock('@/hooks/mutations/useResultSubmission', () => ({
  useResultSubmissions: () => submissionsState.value,
}));

vi.mock('@/services/database/show-incidents', () => ({
  showIncidentCloseoutQueryKey: (showId: string) => ['show-incidents', showId],
  listShowIncidentCloseout: incidentsMock,
}));

vi.mock('@/features/show-workbench/ShowCloseoutSummary', () => ({
  ShowCloseoutSummary: ({ entries }: { entries: unknown[] }) => (
    <div data-testid="closeout-summary">{entries.length}</div>
  ),
}));

vi.mock('@/features/show-workbench/CloseOutShowAction', () => ({
  CloseOutShowAction: (props: {
    show: unknown;
    trials: unknown[];
    classes: unknown[];
    submissions: unknown[] | null;
    incidents: unknown;
    scoreChanges?: { status: string };
  }) => (
    <pre data-testid="close-action">
      {JSON.stringify({
        show: props.show,
        trials: props.trials,
        classes: props.classes,
        submissions: props.submissions,
        incidents: props.incidents,
        scoreChanges: props.scoreChanges?.status,
      })}
    </pre>
  ),
}));

function renderStep() {
  return render(
    <Routes>
      <Route path="/shows/:id/results" element={<ShowCloseStep />} />
    </Routes>,
    { initialRoute: '/shows/show-1/results?step=close' }
  );
}

const SAVED: DevicePayment = {
  mutationId: 'm1',
  clientPaymentId: 'pay-1',
  enrollmentId: 'form-1',
  entryId: undefined,
  entryNotSaved: false,
  showId: 'show-1',
  ownerId: 'user-1',
  state: 'waiting',
  errorCode: undefined,
  error: undefined,
  amount: 25,
  method: 'cash',
  receivedOn: '2026-10-10',
  reference: null,
};

// MYK9-2480: the Show Desk line lands here, so a saved payment must show whatever else fails.
describe('ShowCloseStep: payments saved on this device', () => {
  beforeEach(() => {
    entriesState.value = { data: [], isLoading: false, isError: false, refetch: vi.fn() };
    trialStoreState.trialsReadStatus = 'success';
    trialStoreState.trialsHasConfirmedSnapshot = true;
    incidentsMock.mockResolvedValue([]);
    device.account.mockReturnValue('user-1');
    device.read.mockResolvedValue([SAVED]);
  });

  it('lists the payment above the close card', async () => {
    renderStep();
    expect(await screen.findByTestId('desk-payment-waiting')).toHaveTextContent(
      'Entry form: Cash $25'
    );
    expect(screen.getByTestId('closeout-summary')).toBeInTheDocument();
  });

  it("lists the payment when the show's schedule cannot load", async () => {
    trialStoreState.trialsReadStatus = 'error';
    trialStoreState.trialsHasConfirmedSnapshot = false;
    renderStep();
    expect(await screen.findByTestId('desk-payment-waiting')).toBeVisible();
    expect(screen.queryByTestId('closeout-summary')).toBeNull();
  });

  it("lists the payment when the show's entries cannot load", async () => {
    entriesState.value = { data: undefined, isLoading: false, isError: true, refetch: vi.fn() };
    renderStep();
    expect(await screen.findByTestId('desk-payment-waiting')).toBeVisible();
    expect(screen.queryByTestId('closeout-summary')).toBeNull();
  });

  it('lists the payment while the entries are still loading', async () => {
    entriesState.value = { data: undefined, isLoading: true, isError: false, refetch: vi.fn() };
    renderStep();
    expect(await screen.findByTestId('desk-payment-waiting')).toBeVisible();
  });
});
