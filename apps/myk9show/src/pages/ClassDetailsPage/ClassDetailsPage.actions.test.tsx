import type { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook } from '@testing-library/react';
import { screen, within } from '@/test/utils/testUtils';
import { useIsPageManagerView } from '@/features/admin-help/pageManagerView';
import { render } from '@/test/utils/testUtils';
import type { ClassData } from '@/components/classes/types/classTypes';
import { usePageEditTargetStore } from '@/features/actions/pageEditTarget';
import { registeredPageActions, runPageAction } from '@/test/utils/pageActions';

const mockUseClassDetailsData = vi.hoisted(() => vi.fn());
const mockUseClassDetailsDialogs = vi.hoisted(() => vi.fn());
const mockUseAuthContext = vi.hoisted(() => vi.fn());
const openEditClassPanel = vi.hoisted(() => vi.fn());

vi.mock('@/hooks/useConnectionHint', () => ({ useConnectionHint: () => undefined }));
// The past-show loader has its own tests; this page suite is about the header.
vi.mock('@/hooks/useEnsureShowLoaded', () => ({ useEnsureShowLoaded: () => 'ready' }));
vi.mock('./useClassDetailsData', () => ({
  useClassDetailsData: mockUseClassDetailsData,
}));

vi.mock('./useClassDetailsDialogs', () => ({
  useClassDetailsDialogs: mockUseClassDetailsDialogs,
}));

vi.mock('./useMyEntriesInClass', () => ({
  useMyEntriesInClass: () => ({ myEntries: [], isAfterClass: false }),
}));

vi.mock('@/hooks/useAuthContext', () => ({
  useAuthContext: mockUseAuthContext,
}));

vi.mock('@/components/common/PageShell', () => ({
  PageShell: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

vi.mock('@/components/common/PageHeader', () => ({
  PageHeader: ({
    breadcrumbs = [],
    omitTitle,
  }: {
    breadcrumbs?: Array<{ label: string; href: string }>;
    omitTitle?: boolean;
  }) => (
    <div data-testid="page-header" data-omit-title={String(Boolean(omitTitle))}>
      <nav aria-label="Breadcrumb">
        {breadcrumbs.map(crumb => (
          <a key={crumb.href} href={crumb.href}>
            {crumb.label}
          </a>
        ))}
      </nav>
    </div>
  ),
}));

vi.mock('@/components/classes/ClassCompactHeader', () => ({
  ClassCompactHeader: ({
    actions,
    statusLabel,
  }: {
    actions?: ReactNode;
    statusLabel?: string | undefined;
  }) => (
    <div data-testid="class-compact-header" data-status-label={statusLabel ?? ''}>
      {actions}
    </div>
  ),
}));

vi.mock('@/components/classes/ClassDetailsMain', () => ({
  default: (props: Record<string, unknown>) => (
    <div data-testid="class-details-main" data-prop-names={Object.keys(props).sort().join(',')} />
  ),
}));

vi.mock('@/components/panels/edit/ClassEditPanel', () => ({
  ClassEditPanel: ({ onDelete }: { onDelete?: { kind: string } }) => (
    <div data-testid="class-edit-panel" data-delete-kind={onDelete?.kind ?? ''} />
  ),
}));

vi.mock('@/features/delete/DeleteObjectDialog', () => ({
  DeleteObjectDialog: ({ kind }: { kind: string }) => <div data-testid={`delete-${kind}-dialog`} />,
}));

vi.mock('@/components/classes/ClassRequirementsPanel', () => ({
  ClassRequirementsPanel: ({ open, classId }: { open: boolean; classId?: string }) =>
    open ? <div data-testid="requirements-panel" data-class-id={classId ?? ''} /> : null,
}));

vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => <div role="menu">{children}</div>,
  DropdownMenuItem: ({
    children,
    onClick,
    className,
  }: {
    children: ReactNode;
    onClick?: () => void;
    className?: string | undefined;
  }) => (
    <button type="button" role="menuitem" className={className} onClick={onClick}>
      {children}
    </button>
  ),
}));

import ClassDetailsPage from './index';

const currentClass: ClassData = {
  id: 'class-1',
  trialId: 'trial-1',
  trial: 'Saturday Trial 1',
  trialDate: '2026-05-22',
  trialNumber: '1',
  classOrder: '1',
  status: 'In Progress',
  judge: 'Judge Judy',
  className: 'Interior Novice A',
  element: 'Interior',
  level: 'Novice',
  section: 'A',
};

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderClassDetailsPage() {
  return render(
    <>
      <ClassDetailsPage />
      <LocationProbe />
    </>,
    {
      initialRoute: '/shows/show-1/trials/trial-1/classes/class-1',
    }
  );
}

/**
 * Restate the ownership gate for one scenario, leaving the rest of the page's
 * data fixture intact.
 */
function mockManageScope(scope: {
  status: 'resolved' | 'resolving' | 'unavailable';
  canManage: boolean;
  /** Show-day staff. Strictly narrower than canManage — a club admin has the
   *  first without the second, so every scenario states it explicitly. */
  canOperate: boolean;
  hasOperationalStaffRole: boolean;
  clubId?: string;
}) {
  mockUseClassDetailsData.mockReturnValue({
    ...mockUseClassDetailsData(),
    manageScope: { clubId: undefined, ...scope },
  });
}

describe('ClassDetailsPage detail-page header (MYK9-930)', () => {
  function mountSecretaryClass() {
    mockUseAuthContext.mockReturnValue({
      user: { id: 'secretary-1' },
      isSecretary: true,
      isAdmin: false,
      hasRole: () => false,
      userWithRoles: { id: 'secretary-1', scopes: [] },
    });
    mockUseClassDetailsDialogs.mockReturnValue({
      editClassPanelOpen: false,
      deleteDialogOpen: false,
      openEditClassPanel: vi.fn(),
      openDeleteDialog: vi.fn(),
      closeDeleteDialog: vi.fn(),
      closeEditClassPanel: vi.fn(),
      setDeleteDialogOpen: vi.fn(),
    });
    mockUseClassDetailsData.mockReturnValue({
      classId: 'class-1',
      trialId: 'trial-1',
      classes: [currentClass],
      currentClass,
      trialClasses: [currentClass],
      localRawEntries: [],
      dbRawEntries: [],
      classEntries: [],
      entriesLoading: false,
      entriesError: null,
      manageScope: {
        status: 'resolved',
        canManage: true,
        canOperate: true,
        hasOperationalStaffRole: true,
        clubId: 'club-1',
      },
      parentTrial: { id: 'trial-1', showId: 'show-1', trialNumber: 'Saturday Trial 1' },
      parentShow: { id: 'show-1', name: 'Spring Classic', organization: 'AKC', clubId: 'club-1' },
      dogs: [],
      updateClass: vi.fn(),
      deleteClass: vi.fn(),
    });
  }

  it('breadcrumb links up through Shows, the show and the trial', () => {
    mountSecretaryClass();
    renderClassDetailsPage();

    const trail = within(screen.getByRole('navigation', { name: 'Breadcrumb' }));
    expect(trail.getByRole('link', { name: 'Shows' })).toHaveAttribute('href', '/shows');
    expect(trail.getByRole('link', { name: 'Spring Classic' })).toHaveAttribute(
      'href',
      '/shows/show-1'
    );
    expect(trail.getByRole('link', { name: 'Saturday Trial 1' })).toHaveAttribute(
      'href',
      '/trials/trial-1'
    );
  });

  it("tells the header's ? it is on the staff view", () => {
    mountSecretaryClass();
    renderClassDetailsPage();

    expect(renderHook(() => useIsPageManagerView()).result.current).toBe(true);
  });

  it('lets the hero own the h1, so the breadcrumb header renders no title', () => {
    mountSecretaryClass();
    renderClassDetailsPage();

    expect(screen.getByTestId('page-header')).toHaveAttribute('data-omit-title', 'true');
  });

  it('shows the shared not-found state, in the page shell, when the class is gone', async () => {
    mountSecretaryClass();
    mockUseClassDetailsData.mockReturnValue({
      ...mockUseClassDetailsData(),
      currentClass: null,
      classes: [],
      trialClasses: [currentClass],
    });
    const { user } = renderClassDetailsPage();

    expect(screen.getByRole('heading', { level: 1, name: 'Class Not Found' })).toBeInTheDocument();
    // `/classes` is not a list page; the way back is the parent trial.
    await user.click(screen.getByRole('button', { name: 'Back to Trial' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/trials/trial-1');
  });
});

describe('ClassDetailsPage header actions', () => {
  beforeEach(() => {
    openEditClassPanel.mockReset();
    usePageEditTargetStore.setState({ target: null, owner: null });
    // A club-scoped secretary grant for THIS show's club (club-1). A secretary
    // with no scopes cannot exist — every secretary row in user_roles carries a
    // club_id, and the server's is_trial_secretary(club) matches on it — so the
    // scope has to be present for this fixture to represent a real user.
    mockUseAuthContext.mockReturnValue({
      user: { id: 'secretary-1' },
      isSecretary: true,
      isAdmin: false,
      hasRole: () => false,
      userWithRoles: {
        id: 'secretary-1',
        scopes: [
          {
            userId: 'secretary-1',
            roleId: 'secretary',
            scopeType: 'club',
            scopeId: 'club-1',
            createdAt: new Date(),
          },
        ],
      },
    });
    mockUseClassDetailsDialogs.mockReturnValue({
      editClassPanelOpen: false,
      openEditClassPanel,
      closeEditClassPanel: vi.fn(),
    });
    mockUseClassDetailsData.mockReturnValue({
      classId: 'class-1',
      trialId: 'trial-1',
      isResultsView: false,
      classes: [currentClass],
      currentClass,
      trialClasses: [currentClass],
      localRawEntries: [],
      dbRawEntries: [],
      classEntries: [],
      entriesLoading: false,
      entriesError: null,
      // The page reads ONE gate result (MYK9-464) instead of re-deriving RBAC.
      // Which viewer maps to which result is covered by the gate's own tests in
      // hooks/__tests__/useShowManageScope.test.tsx; here we assert what the
      // page renders GIVEN a result, so each scenario states its result.
      manageScope: {
        status: 'resolved',
        canManage: true,
        canOperate: true,
        hasOperationalStaffRole: true,
        clubId: 'club-1',
      },
      parentTrial: { id: 'trial-1', showId: 'show-1', trialNumber: 'Saturday Trial 1' },
      parentShow: {
        id: 'show-1',
        name: 'Spring Classic',
        organization: 'AKC',
        clubId: 'club-1',
      },
      dogs: [],
      updateClass: vi.fn(),
      deleteClass: vi.fn(),
    });
  });

  it('offers every class action in the header Actions menu, and no ⋮ on the page (decision 6)', () => {
    renderClassDetailsPage();

    expect(registeredPageActions()).toEqual(['Edit class', 'Manage entries', 'Print score sheets']);
    // No lifecycle duplicates: the show's own surfaces own those.
    expect(registeredPageActions().join()).not.toMatch(/mark in progress|mark completed/i);
    // "Show home" was navigation the breadcrumb already carries.
    expect(screen.queryByRole('button', { name: 'Class options' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: /^show home$/i })).not.toBeInTheDocument();
  });

  it("opens this class's score sheet on the show's Reports page", () => {
    renderClassDetailsPage();

    runPageAction('Print score sheets');

    expect(screen.getByTestId('location')).toHaveTextContent(
      '/shows/show-1/reports?report=scoresheet&trialId=trial-1&classId=class-1'
    );
  });

  it('does not duplicate show messaging from the class header', () => {
    renderClassDetailsPage();

    expect(screen.queryByRole('button', { name: /message class/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /message show/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /show messages/i })).not.toBeInTheDocument();
  });

  it('keeps the current class when opening Manage Entries', () => {
    renderClassDetailsPage();

    expect(screen.queryByRole('button', { name: /manage entries/i })).not.toBeInTheDocument();
    runPageAction('Manage entries');

    expect(screen.getByTestId('location')).toHaveTextContent(
      '/shows/show-1/entries?trial=trial-1&class=class-1&queue=all'
    );
  });

  it('offers class-lifecycle controls to a secretary, with Edit in the Actions menu (MYK9-928)', () => {
    renderClassDetailsPage();

    // No visible page-level Edit button; the header Actions menu carries "Edit class".
    expect(screen.queryByRole('button', { name: /^edit/i })).not.toBeInTheDocument();
    expect(usePageEditTargetStore.getState().target?.kind).toBe('class');
    usePageEditTargetStore.getState().target?.run();
    expect(openEditClassPanel).toHaveBeenCalledTimes(1);
    // Delete class is the Edit panel's footer button, never a header menu item.
    expect(screen.queryByRole('menuitem', { name: /delete/i })).not.toBeInTheDocument();
    expect(screen.getByTestId('class-edit-panel')).toHaveAttribute('data-delete-kind', 'class');
    // The shared delete dialog mounts only when Delete is chosen.
    expect(screen.queryByTestId('delete-class-dialog')).not.toBeInTheDocument();
  });

  // MYK9-123: this route is public, so an exhibitor lands here from a show page.
  // The page tells them it is read-only; the controls have to agree, and the
  // panels behind them must not even be mounted.
  describe('viewed by an exhibitor', () => {
    beforeEach(() => {
      mockUseAuthContext.mockReturnValue({
        user: { id: 'exhibitor-1' },
        isSecretary: false,
        isAdmin: false,
        hasRole: () => false,
        userWithRoles: { id: 'exhibitor-1', scopes: [] },
      });
      mockManageScope({
        status: 'resolved',
        canManage: false,
        canOperate: false,
        hasOperationalStaffRole: false,
      });
    });

    it("keeps the header's ? on the exhibitor view", () => {
      renderClassDetailsPage();

      expect(renderHook(() => useIsPageManagerView()).result.current).toBe(false);
    });

    it('hides Edit Class and Delete Class, and mounts neither panel', () => {
      renderClassDetailsPage();

      expect(screen.queryByRole('button', { name: /^edit/i })).not.toBeInTheDocument();
      expect(usePageEditTargetStore.getState().target).toBeNull();
      expect(screen.queryByRole('menuitem', { name: /delete/i })).not.toBeInTheDocument();
      expect(screen.queryByTestId('class-edit-panel')).not.toBeInTheDocument();
      expect(screen.queryByTestId('delete-class-dialog')).not.toBeInTheDocument();
    });

    it('keeps the read-only affordances that are theirs', async () => {
      const { user } = renderClassDetailsPage();
      expect(screen.queryByTestId('requirements-panel')).not.toBeInTheDocument();

      // Requirements is information for anyone viewing the class: a plain page button, not
      // a header action, so an exhibitor gets no header Actions button for it.
      await user.click(screen.getByRole('button', { name: /requirements/i }));
      expect(screen.getByTestId('requirements-panel')).toBeInTheDocument();
      // A signed-in account's Requirements read the class from this device (MYK9-2429).
      expect(screen.getByTestId('requirements-panel')).toHaveAttribute('data-class-id', 'class-1');
      expect(usePageEditTargetStore.getState().target).toBeNull();
      expect(screen.queryByRole('button', { name: /manage entries/i })).not.toBeInTheDocument();
    });
  });

  describe('viewed by a club admin', () => {
    function mockClubAdmin(scopedClubId: string) {
      mockUseAuthContext.mockReturnValue({
        user: { id: 'club-admin-1' },
        isSecretary: false,
        isAdmin: false,
        hasRole: (role: string) => role === 'club_admin',
        userWithRoles: {
          id: 'club-admin-1',
          scopes: [
            {
              userId: 'club-admin-1',
              roleId: 'club_admin',
              scopeType: 'club',
              scopeId: scopedClubId,
              createdAt: new Date(),
            },
          ],
        },
      });
    }

    it('keeps class controls for an admin of this show’s club', () => {
      mockClubAdmin('club-1');
      // A club admin of THIS club: lifecycle rights, but not show-day staff.
      mockManageScope({
        status: 'resolved',
        canManage: true,
        canOperate: false,
        hasOperationalStaffRole: false,
        clubId: 'club-1',
      });

      renderClassDetailsPage();

      expect(usePageEditTargetStore.getState().target?.kind).toBe('class');
      expect(screen.getByTestId('class-edit-panel')).toHaveAttribute('data-delete-kind', 'class');
      // They can manage, but the page shows the exhibitor view, so the header's ? follows the view.
      expect(renderHook(() => useIsPageManagerView()).result.current).toBe(false);
    });

    it("holds the header's ? on the staff view for a club admin with an operational role while the scope settles", () => {
      mockClubAdmin('club-1');
      mockManageScope({
        status: 'resolving',
        canManage: false,
        canOperate: false,
        hasOperationalStaffRole: true,
      });

      renderClassDetailsPage();

      expect(renderHook(() => useIsPageManagerView()).result.current).toBe(true);
    });

    it('denies an admin of a different club', () => {
      mockClubAdmin('club-2');
      mockManageScope({
        status: 'resolved',
        canManage: false,
        canOperate: false,
        hasOperationalStaffRole: false,
        clubId: 'club-1',
      });

      renderClassDetailsPage();

      expect(usePageEditTargetStore.getState().target).toBeNull();
      expect(screen.queryByRole('menuitem', { name: /delete class/i })).not.toBeInTheDocument();
    });
  });

  // MYK9-2119: a class is run on Show Desk. Staff open the exhibitor's class page, read-only, with
  // a link to the class on Show Desk; the run sheet is gone.
  it('shows operational staff the class page and a link to the class on Show Desk', () => {
    mockUseClassDetailsData.mockReturnValue({
      ...mockUseClassDetailsData(),
      parentTrial: {
        id: 'trial-1',
        showId: 'show-1',
        trialNumber: 'Saturday Trial 1',
        trialDate: '2026-05-22',
      },
    });

    renderClassDetailsPage();

    // The page hands the body data only: no add, delete or edit handler, for any viewer.
    expect(screen.getByTestId('class-details-main')).toHaveAttribute(
      'data-prop-names',
      'classData,classEntries,parentShow,rawEntries'
    );
    expect(screen.queryByTestId('secretary-run-sheet')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open on Show Desk' })).toHaveAttribute(
      'href',
      '/shows/show-1?day=2026-05-22&focus=class-1'
    );
  });

  it('shows the class page for a signed-in exhibitor with no Show Desk link', () => {
    mockManageScope({
      status: 'resolved',
      canManage: false,
      canOperate: false,
      hasOperationalStaffRole: false,
    });

    renderClassDetailsPage();

    // The page hands the body data only: no add, delete or edit handler, for any viewer.
    expect(screen.getByTestId('class-details-main')).toHaveAttribute(
      'data-prop-names',
      'classData,classEntries,parentShow,rawEntries'
    );
    expect(screen.queryByRole('link', { name: 'Open on Show Desk' })).not.toBeInTheDocument();
  });
});

// MYK9-785: a guest's class is the server's answer only, so each state of that
// read renders on its own and never falls through to a store-driven state.
describe('ClassDetailsPage for a signed-out guest', () => {
  const retryGuestClassRead = vi.fn();

  function mockGuestRead(guestClassState: 'loading' | 'offline' | 'error' | 'ready') {
    mockUseClassDetailsData.mockReturnValue({
      classId: 'class-1',
      showId: 'show-1',
      trialId: 'trial-1',
      classes: [],
      currentClass: null,
      trialClasses: [],
      guestClassState,
      retryGuestClassRead,
      localRawEntries: [],
      dbRawEntries: [],
      classEntries: [],
      entriesLoading: false,
      entriesError: null,
      manageScope: {
        status: 'resolved',
        canManage: false,
        canOperate: false,
        hasOperationalStaffRole: false,
      },
      parentTrial: undefined,
      parentShow: undefined,
      dogs: [],
      updateClass: vi.fn(),
      deleteClass: vi.fn(),
    });
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockUseAuthContext.mockReturnValue({ user: null, hasRole: () => false, userWithRoles: null });
    mockUseClassDetailsDialogs.mockReturnValue({});
  });

  it('shows the loading state while the server read runs', () => {
    mockGuestRead('loading');
    renderClassDetailsPage();

    expect(screen.getByRole('status', { name: /loading class details/i })).toBeInTheDocument();
    expect(screen.queryByText(/no classes available/i)).not.toBeInTheDocument();
  });

  it.each([
    ['offline', /you're offline/i],
    ['error', /couldn't load this class/i],
  ] as const)('shows a retryable %s state', async (state, message) => {
    mockGuestRead(state);
    const { user } = renderClassDetailsPage();

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(retryGuestClassRead).toHaveBeenCalledTimes(1);
  });

  it('shows not found, with a way back to the show, when anon may not see the class', async () => {
    mockGuestRead('ready');
    const { user } = renderClassDetailsPage();

    expect(screen.getByRole('heading', { name: /class not found/i })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /back to show/i }));
    expect(screen.getByTestId('location')).toHaveTextContent('/shows/show-1');
  });

  // MYK9-2429: a guest's Requirements never read this device's class replica, which may hold a
  // previous account's saved time.
  it.each([
    ['signed out', null],
    ['a passcode session', { id: 'anon-1', is_anonymous: true }],
  ])('keeps Requirements off the device replica when %s', async (_label, sessionUser) => {
    mockUseAuthContext.mockReturnValue({
      user: sessionUser,
      hasRole: () => false,
      userWithRoles: null,
    });
    mockGuestRead('ready');
    mockUseClassDetailsData.mockReturnValue({
      ...mockUseClassDetailsData(),
      classes: [currentClass],
      currentClass,
      trialClasses: [currentClass],
    });
    const { user } = renderClassDetailsPage();

    await user.click(screen.getByRole('button', { name: /requirements/i }));
    expect(screen.getByTestId('requirements-panel')).toHaveAttribute('data-class-id', '');
  });
});

// MYK9-3464: only a reader gets the past-day wording; anyone who manages the class keeps the
// stored status, including a club admin who does not operate the show.
describe('ClassDetailsPage past-day status', () => {
  it.each([
    ['an exhibitor', false, 'Awaiting results'],
    ['a club admin who manages but does not operate', true, ''],
  ])('for %s', (_who, canManage, expected) => {
    mockUseAuthContext.mockReturnValue({
      user: { id: 'viewer-1' },
      hasRole: () => false,
      userWithRoles: { id: 'viewer-1', scopes: [] },
    });
    mockUseClassDetailsDialogs.mockReturnValue({
      editClassPanelOpen: false,
      openEditClassPanel,
      closeEditClassPanel: vi.fn(),
    });
    const pastClass = { ...currentClass, status: 'Scheduled' as const };
    mockUseClassDetailsData.mockReturnValue({
      classId: 'class-1',
      trialId: 'trial-1',
      classes: [pastClass],
      currentClass: pastClass,
      trialClasses: [pastClass],
      localRawEntries: [],
      dbRawEntries: [],
      classEntries: [],
      entriesLoading: false,
      entriesError: null,
      manageScope: {
        status: 'resolved',
        canManage,
        canOperate: false,
        hasOperationalStaffRole: false,
      },
      parentTrial: {
        id: 'trial-1',
        showId: 'show-1',
        trialNumber: '1',
        trialDate: '2020-01-01',
        timezone: 'America/Chicago',
      },
      parentShow: { id: 'show-1', name: 'Spring Classic', organization: 'AKC', clubId: 'club-1' },
      dogs: [],
      updateClass: vi.fn(),
      deleteClass: vi.fn(),
    });
    renderClassDetailsPage();

    expect(screen.getByTestId('class-compact-header')).toHaveAttribute(
      'data-status-label',
      expected
    );
  });
});
