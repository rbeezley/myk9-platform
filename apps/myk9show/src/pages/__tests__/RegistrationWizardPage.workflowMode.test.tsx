/**
 * Tests that RegistrationWizardPage derives workflowMode from the user's actual
 * role flags (via useRegistrationPermissions), NOT from the RegistrationContext's
 * `mode` value which defaults to 'exhibitor' while RBAC data is still loading.
 *
 * Root cause: the previous `if (mode) return mode as WorkflowMode` short-circuit
 * would return 'exhibitor' (truthy) for every role until RBAC loaded, causing
 * secretaries to see the exhibitor dog-list UI ("No dogs found") instead of the
 * full-system search interface.
 */

import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { WORKFLOW_CONFIGS } from '@/components/shows/RegistrationWorkflow/RegistrationWorkflow.constants';
import {
  buildExhibitorRegistrationPath,
  buildSecretaryRegistrationPath,
  buildShowDeskLateEntryPath,
  isShowDeskLateEntryMode,
  resolveRegistrationExitPath,
  resolveRegistrationCompletionPath,
} from '../RegistrationWizardPage.routes';

const navigateMock = vi.hoisted(() => vi.fn());
const mockIsSecretaryRoute = vi.hoisted(() => ({ current: false }));
const mockShow = vi.hoisted(() => ({
  current: {
    id: 'show-1',
    name: 'Test Show',
    organization: null,
    startDate: '2026-06-01',
    entryOpenDate: undefined as string | undefined,
    entryCloseDate: undefined as string | undefined,
    preEntryFee: '0',
  },
}));

// ─── react-router-dom ────────────────────────────────────────────────────────
vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useParams: () => ({ showId: 'show-1' }),
    useNavigate: () => navigateMock,
    useMatch: () => (mockIsSecretaryRoute.current ? { params: { showId: 'show-1' } } : null),
  };
});

// ─── Stores ──────────────────────────────────────────────────────────────────
vi.mock('@/store/showRegistrationStore', () => ({
  useShowRegistrationStore: () => ({
    createRegistration: vi.fn(() => ({ id: 'reg-1' })),
    submitRegistration: vi.fn(),
    currentRegistration: null,
    setDraftData: vi.fn(),
    updateRegistration: vi.fn(),
    updatePaymentStatus: vi.fn(),
    updateEntryStatus: vi.fn(),
  }),
}));

vi.mock('@/store/showStore', () => ({
  useShowStore: () => ({
    shows: [mockShow.current],
  }),
}));

vi.mock('@/store/entryStore', () => ({
  useEntryStore: () => ({
    createMultipleEntries: vi.fn(),
    updateRegistration: vi.fn(),
  }),
}));

// ─── Hooks ───────────────────────────────────────────────────────────────────
vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: () => ({ user: { id: 'user-1' } }),
}));

vi.mock('@/hooks/useReplicationSyncActions', () => ({
  useReplicationSyncActions: () => ({ triggerSync: vi.fn() }),
}));

const draftPersistenceConfigs: Array<{ suppressSave?: boolean }> = [];

vi.mock('@/hooks/useDraftPersistence', () => ({
  useDraftPersistence: (_showId: string, _userId: string, _step: string, config = {}) => {
    draftPersistenceConfigs.push(config);
    return {
      loadDraft: vi.fn(),
      deleteDraft: vi.fn(),
      availableDrafts: [],
      hasUnsavedChanges: false,
    };
  },
}));

vi.mock('@/hooks/useDogStoreCompat', () => ({
  useDogStoreCompat: () => ({ dogs: [], isLoading: false }),
}));

vi.mock('@/hooks/useClassStoreCompat', () => ({
  useClassStoreCompat: () => ({ classes: [] }),
}));

// ─── RegistrationContext — page wraps content in RegistrationProvider.
//     The page must NOT derive workflowMode from RegistrationContext.mode.
vi.mock('@/context/RegistrationContext', () => ({
  RegistrationProvider: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

// ─── useRegistrationPermissions — mutable per test ───────────────────────────
const mockPermissions = {
  canCreateExhibitor: false,
  isSecretary: false,
  isClubAdmin: false,
  isSiteAdmin: false,
};
vi.mock('@/hooks/useRegistrationPermissions', () => ({
  useRegistrationPermissions: () => mockPermissions,
}));

// ─── Child components — capture the workflowConfig passed to WorkflowStepContent
let capturedWorkflowConfig: (typeof WORKFLOW_CONFIGS)[keyof typeof WORKFLOW_CONFIGS] | null = null;

vi.mock('@/components/shows/RegistrationWorkflow/WorkflowStepContent', () => ({
  WorkflowStepContent: (props: {
    currentWorkflowConfig: (typeof WORKFLOW_CONFIGS)[keyof typeof WORKFLOW_CONFIGS];
  }) => {
    capturedWorkflowConfig = props.currentWorkflowConfig;
    return (
      <div
        data-testid="step-content"
        data-advanced-search={String(props.currentWorkflowConfig?.features?.advancedSearch)}
      />
    );
  },
}));

vi.mock('@/components/shows/wizard/components/HorizontalProgressIndicator', () => ({
  default: ({ trailing }: { trailing?: React.ReactNode }) => (
    <div data-testid="progress">{trailing}</div>
  ),
}));

vi.mock('@/components/shows/wizard/components/WizardNavigation', () => ({
  default: () => <div data-testid="nav" />,
}));

vi.mock('@/components/shows/RegistrationWorkflow/DraftManager', () => ({
  DraftManager: () => <div data-testid="draft-manager" />,
}));

vi.mock('@/components/common/ErrorBoundary', () => ({
  RegistrationErrorBoundary: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

vi.mock('@/services/database/armbands', () => ({
  claimNextArmband: vi.fn(),
}));

// ─── Import page after all mocks ─────────────────────────────────────────────
import RegistrationWizardPage from '../RegistrationWizardPage';

describe('RegistrationWizardPage — workflowMode derivation', () => {
  beforeEach(() => {
    capturedWorkflowConfig = null;
    draftPersistenceConfigs.length = 0;
    navigateMock.mockReset();
    // Reset to exhibitor defaults
    mockPermissions.canCreateExhibitor = false;
    mockPermissions.isSecretary = false;
    mockPermissions.isClubAdmin = false;
    mockPermissions.isSiteAdmin = false;
    mockIsSecretaryRoute.current = false;
    mockShow.current.entryOpenDate = undefined;
    mockShow.current.entryCloseDate = undefined;
  });

  it('uses exhibitor config when user is an exhibitor', async () => {
    // All flags false → exhibitor
    render(<RegistrationWizardPage />, { initialRoute: '/shows/show-1/register' });

    await waitFor(() => expect(screen.getByTestId('step-content')).toBeInTheDocument());

    expect(capturedWorkflowConfig?.features.advancedSearch).toBe(false);
    expect(capturedWorkflowConfig?.steps).toEqual([
      'dog-selection',
      'class-selection',
      'payment',
      'confirmation',
    ]);
  });

  it('blocks a direct closed-show wizard URL before step content renders', async () => {
    mockShow.current.entryCloseDate = '2020-01-01';

    render(<RegistrationWizardPage />, { initialRoute: '/shows/show-1/register' });

    expect(await screen.findByRole('heading', { name: 'Entries are closed' })).toBeInTheDocument();
    expect(screen.getByText(/no longer accepting normal online entries/i)).toBeInTheDocument();
    // MYK9-3296: nothing to step through, so no progress bar.
    expect(screen.queryByTestId('progress')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /message the show secretary/i })).toHaveAttribute(
      'href',
      '/messages/show-1'
    );
    expect(screen.queryByTestId('step-content')).not.toBeInTheDocument();
  });

  it('shows a not-yet-open panel (not the closed panel) before entries open', async () => {
    mockShow.current.entryOpenDate = '2099-01-01';

    render(<RegistrationWizardPage />, { initialRoute: '/shows/show-1/register' });

    expect(
      await screen.findByRole('heading', { name: 'Entries are not open yet' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Entries are closed' })).not.toBeInTheDocument();
    expect(screen.queryByTestId('step-content')).not.toBeInTheDocument();
    expect(screen.queryByTestId('nav')).not.toBeInTheDocument();
  });

  it('keeps the public show registration route in exhibitor self-service mode for secretary-owned dogs', async () => {
    mockPermissions.isSecretary = true;
    mockPermissions.canCreateExhibitor = false;

    render(<RegistrationWizardPage />, { initialRoute: '/shows/show-1/register' });

    await waitFor(() => expect(screen.getByTestId('step-content')).toBeInTheDocument());

    expect(capturedWorkflowConfig).toStrictEqual(WORKFLOW_CONFIGS.exhibitor);
    expect(capturedWorkflowConfig?.features.advancedSearch).toBe(false);
    expect(capturedWorkflowConfig?.features.createNew).toBe(false);
  });

  it('uses secretary_new config for the secretary registration route', async () => {
    mockPermissions.isSecretary = true;
    mockPermissions.canCreateExhibitor = true;
    mockIsSecretaryRoute.current = true;

    render(<RegistrationWizardPage />, { initialRoute: '/secretary/register/show-1' });

    await waitFor(() => expect(screen.getByTestId('step-content')).toBeInTheDocument());

    expect(capturedWorkflowConfig?.features.advancedSearch).toBe(true);
    expect(capturedWorkflowConfig?.features.createNew).toBe(true);
  });

  it('does not save drafts for staff on-behalf entries, so they never resurface as the exhibitor resume prompt (MYK9-3181)', async () => {
    mockPermissions.isSecretary = true;
    mockPermissions.canCreateExhibitor = true;
    mockIsSecretaryRoute.current = true;

    render(<RegistrationWizardPage />, { initialRoute: '/secretary/register/show-1' });

    await waitFor(() => expect(screen.getByTestId('step-content')).toBeInTheDocument());

    expect(draftPersistenceConfigs.length).toBeGreaterThan(0);
    expect(draftPersistenceConfigs.every(config => config.suppressSave === true)).toBe(true);
    expect(screen.queryByTestId('draft-indicator')).not.toBeInTheDocument();
  });

  it('still saves drafts for exhibitor self-service entries (MYK9-3181)', async () => {
    render(<RegistrationWizardPage />, { initialRoute: '/shows/show-1/register' });

    await waitFor(() => expect(screen.getByTestId('step-content')).toBeInTheDocument());

    expect(draftPersistenceConfigs.some(config => config.suppressSave === false)).toBe(true);
    expect(screen.getByTestId('draft-indicator')).toBeInTheDocument();
  });

  it('uses club_admin config when user is a club admin', async () => {
    mockPermissions.isClubAdmin = true;
    mockIsSecretaryRoute.current = true;

    render(<RegistrationWizardPage />, { initialRoute: '/secretary/register/show-1' });

    await waitFor(() => expect(screen.getByTestId('step-content')).toBeInTheDocument());

    expect(capturedWorkflowConfig?.features.advancedSearch).toBe(true);
  });

  it('uses site_admin config when user is a site admin', async () => {
    mockPermissions.isSiteAdmin = true;
    mockIsSecretaryRoute.current = true;

    render(<RegistrationWizardPage />, { initialRoute: '/secretary/register/show-1' });

    await waitFor(() => expect(screen.getByTestId('step-content')).toBeInTheDocument());

    expect(capturedWorkflowConfig?.features.advancedSearch).toBe(true);
  });

  it('site_admin takes precedence over secretary flag', async () => {
    mockPermissions.isSiteAdmin = true;
    mockPermissions.isSecretary = true;
    mockIsSecretaryRoute.current = true;

    render(<RegistrationWizardPage />, { initialRoute: '/secretary/register/show-1' });

    await waitFor(() => expect(screen.getByTestId('step-content')).toBeInTheDocument());

    // Should map to 'site_admin' config, not a secretary config
    expect(capturedWorkflowConfig).toStrictEqual(WORKFLOW_CONFIGS.site_admin);
  });

  it('keeps secretary config and labels late-entry context from Show Desk', async () => {
    mockPermissions.isSecretary = true;
    mockIsSecretaryRoute.current = true;

    render(<RegistrationWizardPage />, {
      initialRoute: '/secretary/register/show-1?source=show-desk&entryMode=late',
    });

    await waitFor(() => expect(screen.getByTestId('step-content')).toBeInTheDocument());

    expect(screen.getAllByText('Late entry').length).toBeGreaterThan(0);
    expect(capturedWorkflowConfig).toStrictEqual(WORKFLOW_CONFIGS.secretary_new);
    expect(capturedWorkflowConfig?.features.advancedSearch).toBe(true);
    expect(capturedWorkflowConfig?.features.createNew).toBe(true);
    expect(capturedWorkflowConfig?.features.paymentOverride).toBe(true);
  });

  it('recognizes only Show Desk late-entry search params as late-entry mode', () => {
    expect(isShowDeskLateEntryMode(new URLSearchParams('source=show-desk&entryMode=late'))).toBe(
      true
    );
    expect(isShowDeskLateEntryMode(new URLSearchParams('source=show-desk'))).toBe(false);
    expect(isShowDeskLateEntryMode(new URLSearchParams('entryMode=late'))).toBe(false);
  });

  it('builds canonical entry-start routes', () => {
    expect(buildExhibitorRegistrationPath('show 1/late')).toBe('/shows/show%201%2Flate/register');
    expect(buildSecretaryRegistrationPath('show 1/late')).toBe(
      '/secretary/register/show%201%2Flate'
    );
    expect(buildShowDeskLateEntryPath('show 1/late')).toBe(
      '/secretary/register/show%201%2Flate?source=show-desk&entryMode=late'
    );
  });

  it('returns to Entries after late-entry completion (MYK9-954)', () => {
    expect(resolveRegistrationExitPath('show 1/late', true)).toBe('/shows/show%201%2Flate/entries');
    expect(resolveRegistrationExitPath('show 1/late', false)).toBeNull();
    expect(resolveRegistrationCompletionPath('show 1/late', true)).toBe(
      '/shows/show%201%2Flate/entries'
    );
    expect(resolveRegistrationCompletionPath('show 1/late', false)).toBe('/shows/show%201%2Flate');
  });
});
