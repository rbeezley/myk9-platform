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
}) {
  const perms = opts.permissions ?? [
    permission('p1', 'check_in:read', 'check_in'),
    permission('p2', 'show:read', 'show'),
  ];
  vi.doMock('@/config/features', () => ({ features: { roleEditing: false } }));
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
});
