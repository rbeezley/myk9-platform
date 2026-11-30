import { render, screen, waitFor } from '@/test/utils/testUtils';
import { vi } from 'vitest';

const navigateMock = vi.fn();
const flags = { roleEditing: true };

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return {
    ...actual,
    useParams: () => ({ roleId: 'role-1' }),
    useNavigate: () => navigateMock,
  };
});

const deleteRoleMock = vi.fn().mockResolvedValue(true);

const customRole = {
  id: 'role-1',
  name: 'ring_steward',
  description: 'Assists at ringside',
  is_system: false,
  permissions: null,
  created_at: null,
  display_name: 'Ring Steward',
  permission_count: 4,
  user_count: 2,
};

const systemRole = {
  ...customRole,
  id: 'role-2',
  name: 'site_admin',
  display_name: 'Site Admin',
  is_system: true,
};

function mockFeatures() {
  vi.doMock('@/config/features', () => ({ features: flags }));
}

function mockRbacService(role: typeof customRole) {
  vi.doMock('@/services/rbac/RBACService', () => ({
    rbacService: {
      getRole: vi.fn().mockResolvedValue(role),
      getAllRoles: vi.fn().mockResolvedValue([role]),
      getAllPermissions: vi.fn().mockResolvedValue([]),
      getRolePermissions: vi.fn().mockResolvedValue([]),
      updateRole: vi.fn().mockResolvedValue(role),
      deleteRole: deleteRoleMock,
    },
  }));
}

describe('RoleEditPage — role actions', () => {
  beforeEach(() => {
    vi.resetModules();
    flags.roleEditing = true;
    mockFeatures();
    navigateMock.mockClear();
    deleteRoleMock.mockClear();
    deleteRoleMock.mockResolvedValue(true);
  });

  it('offers Delete Role for a custom role', async () => {
    mockRbacService(customRole);
    const { default: RoleEditPage } = await import('../RoleEditPage');
    render(<RoleEditPage />);
    expect(await screen.findByRole('button', { name: /delete role/i })).toBeInTheDocument();
  });

  it('hides Delete Role for a system role — the guard is the point', async () => {
    mockRbacService(systemRole);
    const { default: RoleEditPage } = await import('../RoleEditPage');
    render(<RoleEditPage />);
    // Wait for the page to finish loading before asserting absence.
    await screen.findByText('Role Actions');
    expect(screen.queryByRole('button', { name: /delete role/i })).not.toBeInTheDocument();
  });

  it('links Clone Role at the expected href', async () => {
    mockRbacService(customRole);
    const { default: RoleEditPage } = await import('../RoleEditPage');
    render(<RoleEditPage />);
    const link = await screen.findByRole('link', { name: /clone role/i });
    expect(link).toHaveAttribute('href', '/admin/permissions/roles/role-1/clone');
  });

  it('confirming the dialog calls rbacService.deleteRole with the role id', async () => {
    mockRbacService(customRole);
    const { default: RoleEditPage } = await import('../RoleEditPage');
    const { user } = render(<RoleEditPage />);

    await user.click(await screen.findByRole('button', { name: /delete role/i }));
    await user.click(await screen.findByRole('button', { name: /^delete$/i }));

    await waitFor(() => expect(deleteRoleMock).toHaveBeenCalledWith('role-1'));
    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith('/admin/permissions'));
  });
});

// MYK9-1409: the permission save goes through updateRole by code, which replaces the whole set
// in one transaction. The page holds permission ids, so the last hop must map them to codes.
describe('RoleEditPage — saving permissions', () => {
  const permission = (id: string, code: string) => ({
    id,
    code,
    name: code,
    description: null,
    category: 'show',
    created_at: null,
  });
  const updateRoleMock = vi.fn().mockResolvedValue(customRole);

  beforeEach(() => {
    vi.resetModules();
    flags.roleEditing = true;
    mockFeatures();
    updateRoleMock.mockClear();
    const view = permission('p1', 'show:view');
    vi.doMock('@/services/rbac/RBACService', () => ({
      rbacService: {
        getRole: vi.fn().mockResolvedValue(customRole),
        getAllRoles: vi.fn().mockResolvedValue([customRole]),
        getAllPermissions: vi.fn().mockResolvedValue([view, permission('p2', 'show:manage')]),
        getRolePermissions: vi.fn().mockResolvedValue([{ permission_id: 'p1', permission: view }]),
        updateRole: updateRoleMock,
        deleteRole: deleteRoleMock,
      },
    }));
  });

  it('says grant or revoke and keeps Recent Changes on the Summary while editing is on', async () => {
    const { default: RoleEditPage } = await import('../RoleEditPage');
    const { user } = render(<RoleEditPage />);
    expect(
      await screen.findByText(/Grant or revoke permissions for this role/)
    ).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /summary/i }));
    expect(await screen.findByText('Recent Changes')).toBeInTheDocument();
    expect(screen.getByText('All changes saved')).toBeInTheDocument();
  });

  it('sends the full set of permission codes to updateRole', async () => {
    const { default: RoleEditPage } = await import('../RoleEditPage');
    const { user } = render(<RoleEditPage />);

    // The resource header is itself a role="button" that contains Grant All; click the real one.
    const grantAll = (await screen.findAllByRole('button', { name: /grant all/i })).find(
      el => el.tagName === 'BUTTON'
    );
    await user.click(grantAll!);
    await user.click(screen.getByRole('button', { name: /save changes/i }));

    await waitFor(() =>
      expect(updateRoleMock).toHaveBeenCalledWith('role-1', {
        permissions: ['show:view', 'show:manage'],
      })
    );
  });
});

// MYK9-2564: with features.roleEditing off the role page only shows the list.
describe('RoleEditPage — read-only (roleEditing off)', () => {
  const permission = (id: string, code: string) => ({
    id,
    code,
    name: code,
    description: null,
    category: 'show',
    created_at: null,
  });

  beforeEach(() => {
    vi.resetModules();
    flags.roleEditing = false;
    mockFeatures();
    const view = permission('p1', 'show:view');
    vi.doMock('@/services/rbac/RBACService', () => ({
      rbacService: {
        getRole: vi.fn().mockResolvedValue(customRole),
        getAllRoles: vi.fn().mockResolvedValue([customRole]),
        getAllPermissions: vi.fn().mockResolvedValue([view, permission('p2', 'show:manage')]),
        getRolePermissions: vi.fn().mockResolvedValue([{ permission_id: 'p1', permission: view }]),
        updateRole: vi.fn(),
        deleteRole: deleteRoleMock,
      },
    }));
  });

  afterEach(() => {
    flags.roleEditing = true;
  });

  it('has no control that edits the role, and no checkbox that can change', async () => {
    const { default: RoleEditPage } = await import('../RoleEditPage');
    const { user } = render(<RoleEditPage />);

    // The permission rows have rendered, so the absences below are not a loading state.
    const boxes = await screen.findAllByRole('checkbox');
    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) expect(box).toHaveAttribute('aria-disabled', 'true');
    // Each disabled checkbox still announces its permission and whether it is granted.
    for (const box of boxes) expect(box).toHaveAccessibleName(/\S/);
    expect(boxes.map(box => box.getAttribute('aria-checked')).sort()).toEqual(['false', 'true']);

    for (const name of [
      /save changes/i,
      /reset/i,
      /grant all/i,
      /revoke all/i,
      /clone role/i,
      /delete role/i,
    ]) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
      expect(screen.queryByRole('link', { name })).not.toBeInTheDocument();
    }

    const before = boxes.map(box => box.getAttribute('aria-checked'));
    for (const box of boxes) await user.click(box);
    expect(screen.getAllByRole('checkbox').map(box => box.getAttribute('aria-checked'))).toEqual(
      before
    );
    expect(screen.queryByText(/unsaved changes/i)).not.toBeInTheDocument();
  });

  it('does not offer to grant or revoke, and the Summary has no Recent Changes', async () => {
    const { default: RoleEditPage } = await import('../RoleEditPage');
    const { user } = render(<RoleEditPage />);
    await screen.findAllByRole('checkbox');
    expect(screen.queryByText(/Grant or revoke/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /summary/i }));
    expect(await screen.findByText('Permission Summary')).toBeInTheDocument();
    expect(screen.queryByText('Recent Changes')).not.toBeInTheDocument();
    expect(screen.queryByText(/All changes saved/)).not.toBeInTheDocument();
    expect(screen.getByText(/Coverage:/)).toBeInTheDocument();
  });

  it('makes the permission grid read-only too', async () => {
    const { default: RoleEditPage } = await import('../RoleEditPage');
    const { user } = render(<RoleEditPage />);
    await screen.findAllByRole('checkbox');
    await user.click(screen.getByRole('tab', { name: /permission grid/i }));
    expect(await screen.findByText(/show permissions/i)).toBeInTheDocument();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);
    expect(screen.getByText('Ring Steward: Granted')).toBeInTheDocument();
    expect(screen.getByText('Ring Steward: Not granted')).toBeInTheDocument();
  });
});
