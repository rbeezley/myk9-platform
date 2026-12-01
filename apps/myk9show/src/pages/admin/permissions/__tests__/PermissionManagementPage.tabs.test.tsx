import { describe, it, expect, vi } from 'vitest';
import { within } from '@testing-library/react';
import { render, screen } from '@/test/utils/testUtils';

const flags = vi.hoisted(() => ({ roleEditing: false }));
vi.mock('@/config/features', () => ({ features: flags }));

vi.mock('@/hooks/useRBAC', () => ({
  useRBAC: () => ({
    userRoles: [],
    userPermissions: [],
    effectivePermissions: [],
    isLoading: false,
  }),
}));

vi.mock('@/services/rbac/RBACService', () => ({
  rbacService: {
    getAllRoles: vi.fn().mockResolvedValue([
      {
        id: 'r1',
        name: 'show_secretary',
        description: 'Runs entries, classes, and results',
        is_system: true,
        permissions: null,
        created_at: null,
        display_name: 'Show Secretary',
        permission_count: 37,
        user_count: 14,
        grant_count: 20,
      },
    ]),
    getAllPermissions: vi.fn().mockResolvedValue([
      {
        id: 'p1',
        code: 'show:manage',
        name: 'Manage Shows',
        description: 'Full control over shows',
        category: null,
        created_at: null,
      },
    ]),
    getAuditLogs: vi.fn().mockResolvedValue([]),
    clearAllCache: vi.fn(),
    clearUserCache: vi.fn(),
  },
}));

vi.mock('../PermissionAuditPage', () => ({ default: () => <div>Audit Content</div> }));

// Must import AFTER mock setup
const { default: PermissionManagementPage } = await import('../PermissionManagementPage');

describe('PermissionManagementPage tab consolidation', () => {
  it('does not promise that opening a role lets you change what it can do', () => {
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
    expect(screen.queryByText(/change what it can do/i)).not.toBeInTheDocument();
    expect(screen.getByText(/Open one to see what it holds/i)).toBeInTheDocument();
  });

  it('sizes its single header and actions from the available admin content width', () => {
    const { container } = render(<PermissionManagementPage />, {
      initialRoute: '/admin/permissions',
    });

    const heading = screen.getByRole('heading', { name: 'Roles & Permissions' });
    const header = heading.closest('.manager-page-header');
    expect(header).toHaveClass('manager-page-header--compact');
    expect(header?.closest('.manager-content-container')).not.toBeNull();

    const assignLink = screen.getByRole('link', { name: 'Assign roles in User Management' });
    expect(assignLink.parentElement).toHaveClass('manager-page-actions');
    expect(container.querySelectorAll('h1')).toHaveLength(1);
    expect(screen.queryByRole('link', { name: 'New role' })).not.toBeInTheDocument();
  });

  it('offers New role only while role editing is switched on', () => {
    flags.roleEditing = true;
    try {
      render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
      expect(screen.getByRole('link', { name: 'New role' })).toHaveAttribute(
        'href',
        '/admin/permissions/roles/new'
      );
    } finally {
      flags.roleEditing = false;
    }
  });

  it('shows Overview, Permissions, and Permission Audit tabs', () => {
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
    expect(screen.getByRole('tab', { name: 'Overview' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Permissions' })).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Permission Audit' })).toBeInTheDocument();
  });

  it('shows Audit content when ?tab=audit', async () => {
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions?tab=audit' });
    expect(await screen.findByText('Audit Content')).toBeInTheDocument();
  });

  it('renders the permission inventory when ?tab=permissions', async () => {
    const { user } = render(<PermissionManagementPage />, {
      initialRoute: '/admin/permissions?tab=permissions',
    });
    await user.click(await screen.findByRole('button', { name: /show 1 permission/i }));
    expect(await screen.findByText('Manage Shows')).toBeInTheDocument();
    expect(screen.getByText('show:manage')).toBeInTheDocument();
  });

  it('links the Total Permissions stat to the inventory tab, not the roles list', async () => {
    const { container } = render(<PermissionManagementPage />, {
      initialRoute: '/admin/permissions',
    });
    // Wait for the async load to resolve so the stat card is rendered.
    await screen.findByRole('row', { name: /Show Secretary/ });
    const inventoryLinks = container.querySelectorAll(
      'a[href="/admin/permissions?tab=permissions"]'
    );
    expect(inventoryLinks.length).toBe(1);
  });

  it('keeps the overview focused on the two places where access is managed', () => {
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
    // The explainer section is gone; the roles table is now the console itself,
    // and Assign roles is the only action while role editing is switched off.
    expect(screen.queryByRole('link', { name: 'New role' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Assign roles in User Management' })).toHaveAttribute(
      'href',
      '/admin/users'
    );
  });

  it('does not expose completed migration or debug tools in the routine admin path', () => {
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
    expect(screen.queryByText(/migration complete/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/debug permission/i)).not.toBeInTheDocument();
  });

  it('uses an en dash (not an em dash) for empty stat counts before they load', () => {
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
    // Both stats (Active grants, Permissions) are unresolved on first paint.
    // Scope to the stat region so the table's own, sanctioned em-dash
    // ("Last changed" with no audit entry) can never satisfy this assertion.
    const statSummary = screen.getByRole('group', { name: 'Access summary' });
    const placeholders = within(statSummary).getAllByText('–');
    expect(placeholders.length).toBe(2);
    // The UI-copy ban forbids em dashes in the stats specifically.
    expect(within(statSummary).queryByText('—')).not.toBeInTheDocument();
  });

  it('labels the "Active grants" stat with a number that matches its name (grant rows, not distinct members)', async () => {
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
    await screen.findByRole('row', { name: /Show Secretary/ });
    const statSummary = screen.getByRole('group', { name: 'Access summary' });
    // Fixture: user_count (distinct members) = 14, grant_count (active
    // user_roles rows) = 20. "Active grants" must report 20 — the row count
    // the label promises — not the distinct-member figure from user_count.
    expect(within(statSummary).getByText('20')).toBeInTheDocument();
    expect(within(statSummary).queryByText('14')).not.toBeInTheDocument();
  });

  it('lands the admin on the roles themselves, not a lobby', async () => {
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
    const row = await screen.findByRole('row', { name: /Show Secretary/ });
    expect(row).toHaveTextContent('37');
    expect(screen.getByRole('link', { name: /Show Secretary/ })).toHaveAttribute(
      'href',
      '/admin/permissions/roles/r1'
    );
  });

  it('keeps the recent-changes rail pointed at the audit tab', async () => {
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
    expect(await screen.findByRole('link', { name: /view full audit/i })).toHaveAttribute(
      'href',
      '/admin/permissions?tab=audit'
    );
  });

  it('still shows the roles console when the audit log fails to load', async () => {
    const { rbacService } = await import('@/services/rbac/RBACService');
    vi.mocked(rbacService.getAuditLogs).mockRejectedValueOnce(new Error('audit down'));
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
    expect(await screen.findByRole('row', { name: /Show Secretary/ })).toBeInTheDocument();
    // The audit read failed — the rail must say so, not assert the false
    // fact that nothing has ever changed.
    expect(screen.getByText(/recent changes couldn't be loaded/i)).toBeInTheDocument();
    expect(screen.queryByText(/no access changes recorded yet/i)).not.toBeInTheDocument();
  });

  it('does not claim a role has no recorded change when the audit read simply failed', async () => {
    const { rbacService } = await import('@/services/rbac/RBACService');
    // Only the role-targeted query (the one that feeds "Last changed") fails
    // here — the unfiltered query still succeeds. This is deliberate: the
    // "Last changed" column must react to its OWN query's failure, not to
    // whichever of the two audit reads happens to fail.
    vi.mocked(rbacService.getAuditLogs).mockImplementation(async filter => {
      if (filter?.targetType === 'role') {
        throw new Error('audit down');
      }
      return [];
    });
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
    const row = await screen.findByRole('row', { name: /Show Secretary/ });
    // The em dash reads as "no recorded change" — a fact the failed audit
    // read cannot support. The row must say the change history is unknown.
    expect(row).not.toHaveTextContent('—');
    expect(row).toHaveTextContent('Unknown');
  });

  it('does not state false facts on the overview when roles fail to load', async () => {
    const { rbacService } = await import('@/services/rbac/RBACService');
    vi.mocked(rbacService.getAllRoles).mockRejectedValueOnce(new Error('roles down'));
    render(<PermissionManagementPage />, { initialRoute: '/admin/permissions' });
    expect(await screen.findByText(/couldn't load the access summary/i)).toBeInTheDocument();

    const statSummary = screen.getByRole('group', { name: 'Access summary' });
    // "Active grants" must not settle on a confident 0 while the alert says
    // nothing loaded — both stats stay unresolved.
    expect(within(statSummary).getAllByText('–')).toHaveLength(2);
    expect(within(statSummary).queryByText('0')).not.toBeInTheDocument();

    // The rail must not assert "nothing has ever happened" either.
    expect(screen.queryByText(/no access changes recorded yet/i)).not.toBeInTheDocument();
  });
});
