import { render, screen, within } from '@/test/utils/testUtils';
import { vi } from 'vitest';

vi.mock('react-router-dom', async () => {
  const actual = await vi.importActual<typeof import('react-router-dom')>('react-router-dom');
  return { ...actual, useParams: () => ({ roleId: 'role-1' }), useNavigate: () => vi.fn() };
});

const baseRole = {
  id: 'role-1',
  name: 'site_admin',
  description: null,
  is_system: true,
  permissions: null,
  created_at: '2024-01-01T00:00:00Z',
  display_name: null as string | null,
  user_count: 0,
};

const permission = (id: string, code: string, category: string) => ({
  id,
  code,
  name: code,
  description: null,
  category,
  created_at: null,
});

function mockService(opts: {
  role: typeof baseRole;
  overviewMembers: number;
  granted: string[];
  permissions?: ReturnType<typeof permission>[];
  editing?: boolean;
}) {
  const perms = opts.permissions ?? [
    permission('p1', 'check_in:read', 'check_in'),
    permission('p2', 'show:read', 'show'),
  ];
  vi.doMock('@/config/features', () => ({ features: { roleEditing: opts.editing ?? false } }));
  vi.doMock('@/services/rbac/RBACService', () => ({
    rbacService: {
      getRole: vi.fn().mockResolvedValue(opts.role),
      getAllRoles: vi.fn().mockResolvedValue([{ ...opts.role, user_count: opts.overviewMembers }]),
      getAllPermissions: vi.fn().mockResolvedValue(perms),
      getRolePermissions: vi
        .fn()
        .mockResolvedValue(opts.granted.map(id => ({ permission_id: id, permission: {} }))),
    },
  }));
}

async function renderPage() {
  const { default: RoleEditPage } = await import('../RoleEditPage');
  return render(<RoleEditPage />);
}

describe('RoleEditPage: honest words and right numbers (MYK9-2564 PR 2)', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it('says above the list what the list decides', async () => {
    mockService({ role: baseRole, overviewMembers: 3, granted: ['p1'] });
    await renderPage();
    expect(
      await screen.findByText(
        /This list decides which buttons this role sees\. What the role can do is set in the app's rules\./
      )
    ).toBeInTheDocument();
  });

  it('a role with nothing ticked says its access comes from a club or show, with no 0%', async () => {
    mockService({ role: { ...baseRole, name: 'steward' }, overviewMembers: 0, granted: [] });
    await renderPage();
    expect(await screen.findByText(/named on a club or a show/i)).toBeInTheDocument();
    expect(screen.queryByText(/Granted Permissions/i)).not.toBeInTheDocument();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });

  it('titles the page with the role as people read it, never a raw key', async () => {
    mockService({ role: baseRole, overviewMembers: 3, granted: ['p1'] });
    await renderPage();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Site Admin' })
    ).toBeInTheDocument();
    expect(screen.queryByText('site_admin', { selector: 'h1, h3' })).not.toBeInTheDocument();
  });

  it('no heading carries an underscore, ends in "for", or says undefined', async () => {
    mockService({ role: baseRole, overviewMembers: 3, granted: ['p1'] });
    await renderPage();
    await screen.findByRole('heading', { level: 1 });
    const texts = screen.getAllByRole('heading').map(h => h.textContent ?? '');
    expect(texts.length).toBeGreaterThan(0);
    for (const text of texts) {
      expect(text).not.toMatch(/_/);
      expect(text).not.toMatch(/undefined/i);
      expect(text.trim()).not.toMatch(/\bfor$/i);
    }
    expect(screen.getByText(/^Permissions for Site Admin$/)).toBeInTheDocument();
    expect(screen.getByText(/check in permissions/i)).toBeInTheDocument();
  });

  it('while loading shows a loading state, with no half-named heading', async () => {
    mockService({ role: baseRole, overviewMembers: 3, granted: ['p1'] });
    await renderPage();
    expect(screen.getByRole('status', { name: /loading role data/i })).toBeInTheDocument();
    expect(screen.queryByText(/undefined/i)).not.toBeInTheDocument();
    await screen.findByRole('heading', { level: 1 });
  });

  it('Assigned Users matches the Overview member count and Last Modified is gone', async () => {
    mockService({
      role: { ...baseRole, user_count: 0 },
      overviewMembers: 8,
      granted: ['p1'],
    });
    const { user } = await renderPage();
    await user.click(await screen.findByRole('tab', { name: /summary/i }));
    const row = (await screen.findByText(/Assigned Users/)).parentElement as HTMLElement;
    expect(within(row).getByText('8')).toBeInTheDocument();
    expect(screen.queryByText(/Last Modified/i)).not.toBeInTheDocument();
  });

  it('the Summary of an empty role gives the club or show sentence and no coverage figure', async () => {
    mockService({ role: { ...baseRole, name: 'steward' }, overviewMembers: 0, granted: [] });
    const { user } = await renderPage();
    await user.click(await screen.findByRole('tab', { name: /summary/i }));
    expect(await screen.findByText('Permission Summary')).toBeInTheDocument();
    expect(screen.getAllByText(/named on a club or a show/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Coverage:/)).not.toBeInTheDocument();
    expect(screen.queryByText('0%')).not.toBeInTheDocument();
  });

  it('the Summary of a role with permissions still shows Coverage', async () => {
    mockService({ role: baseRole, overviewMembers: 3, granted: ['p1'] });
    const { user } = await renderPage();
    await user.click(await screen.findByRole('tab', { name: /summary/i }));
    const row = (await screen.findByText(/Coverage:/)).parentElement as HTMLElement;
    expect(within(row).getByText('50%')).toBeInTheDocument();
  });

  const underscored = [permission('p1', 'role_assignment:read', 'role_assignment')];

  it('the Grid tab names a role with an empty display name and spaces an underscored group', async () => {
    mockService({
      role: { ...baseRole, name: 'ring_steward', display_name: '  ' },
      overviewMembers: 1,
      granted: ['p1'],
      permissions: underscored,
    });
    const { user } = await renderPage();
    await user.click(await screen.findByRole('tab', { name: /permission grid/i }));
    await user.click(await screen.findByText(/role assignment permissions/i));
    expect(await screen.findByText('Ring Steward: Granted')).toBeInTheDocument();
    expect(screen.getAllByText('Ring Steward').length).toBeGreaterThan(0);
    expect(screen.queryByText(/role_assignment permissions/i)).not.toBeInTheDocument();
  });

  it('the Editor tab spaces an underscored group', async () => {
    mockService({ role: baseRole, overviewMembers: 1, granted: ['p1'], permissions: underscored });
    await renderPage();
    expect(await screen.findByText(/role assignment permissions/i)).toBeInTheDocument();
  });

  it('read-only empty role shows the notice on Grid and Inheritance, no 0%, and a Permissions tab', async () => {
    mockService({ role: baseRole, overviewMembers: 0, granted: [] });
    const { user } = await renderPage();
    expect(await screen.findByRole('tab', { name: 'Permissions' })).toBeInTheDocument();
    expect(screen.queryByRole('tab', { name: 'Permission Editor' })).not.toBeInTheDocument();
    for (const tab of [/permission grid/i, /inheritance/i]) {
      await user.click(screen.getByRole('tab', { name: tab }));
      expect(await screen.findAllByText(/named on a club or a show/i)).not.toHaveLength(0);
      expect(screen.queryByText('0%')).not.toBeInTheDocument();
    }
    expect(screen.queryByText('Direct Permissions')).not.toBeInTheDocument();
  });

  it('with editing on, an empty role still gets the editor, the grid and the Permission Editor tab', async () => {
    mockService({ role: baseRole, overviewMembers: 0, granted: [], editing: true });
    const { user } = await renderPage();
    expect(await screen.findByRole('tab', { name: 'Permission Editor' })).toBeInTheDocument();
    expect(await screen.findByText(/Grant or revoke permissions/)).toBeInTheDocument();
    await user.click(screen.getByRole('tab', { name: /permission grid/i }));
    expect(await screen.findByText(/show permissions/i)).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox').length).toBeGreaterThan(0);
  });

  it('the Inheritance tab names every direct grant and lists what a manage grant implies', async () => {
    mockService({
      role: baseRole,
      overviewMembers: 1,
      granted: ['p1', 'p2'],
      permissions: [
        permission('p1', 'show:manage', 'show'),
        permission('p2', 'entry:read', 'entry'),
      ],
    });
    const { user } = await renderPage();
    await user.click(await screen.findByRole('tab', { name: /inheritance/i }));
    const direct = (await screen.findByText('Direct Permissions')).parentElement as HTMLElement;
    expect(within(direct).getByText('show:manage')).toBeInTheDocument();
    expect(within(direct).getByText('entry:read')).toBeInTheDocument();
    const implied = screen.getByText('Implied Permissions').parentElement as HTMLElement;
    for (const action of ['create', 'read', 'update', 'delete']) {
      expect(within(implied).getByText(`show:${action}`)).toBeInTheDocument();
    }
  });

  it('typing "check in" keeps the Check In group in the editor and in the grid', async () => {
    mockService({ role: baseRole, overviewMembers: 1, granted: ['p1'] });
    const { user } = await renderPage();
    await user.type(await screen.findByPlaceholderText(/search permissions/i), 'check in');
    expect(await screen.findByText(/check in permissions/i)).toBeInTheDocument();
    expect(screen.queryByText(/^show permissions$/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole('tab', { name: /permission grid/i }));
    await user.type(await screen.findByPlaceholderText(/search permissions/i), 'check in');
    expect(await screen.findByText(/check in permissions/i)).toBeInTheDocument();
    expect(screen.queryByText(/^show permissions$/i)).not.toBeInTheDocument();
  });
});
