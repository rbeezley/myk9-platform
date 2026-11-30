/** MYK9-2564: role editing, New, Clone and the debug page are switched off in the route table. */
import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';

const flags = vi.hoisted(() => ({ roleEditing: false }));

vi.mock('@/config/features', () => ({ features: flags }));
vi.mock('@/context/AuthContext', () => ({
  ProtectedRoute: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock('@/pages/admin/permissions/CreateRolePage', () => ({
  default: () => <div>Create role page</div>,
}));
vi.mock('@/pages/admin/permissions/CloneRolePage', () => ({
  default: () => <div>Clone role page</div>,
}));
vi.mock('@/pages/admin/RBACTestPage', () => ({
  RBACTestPage: () => <div>RBAC test page</div>,
}));

const { AdminRoutes } = await import('./adminRoutes');

function Overview() {
  const location = useLocation();
  return <div data-testid="overview">{location.pathname}</div>;
}

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/admin/permissions" element={<Overview />} />
        {AdminRoutes()}
        <Route path="*" element={<div>Not found</div>} />
      </Routes>
    </MemoryRouter>
  );
}

describe('admin routes - role editing switch', () => {
  afterEach(() => {
    flags.roleEditing = false;
    vi.unstubAllEnvs();
  });

  it.each(['/admin/permissions/roles/new', '/admin/permissions/roles/r1/clone'])(
    'sends %s to the Overview while role editing is off',
    async path => {
      renderAt(path);
      expect(await screen.findByTestId('overview')).toHaveTextContent('/admin/permissions');
      expect(screen.queryByText(/role page/i)).not.toBeInTheDocument();
    }
  );

  it('still mounts New and Clone when role editing is on, so the code is kept', async () => {
    flags.roleEditing = true;
    renderAt('/admin/permissions/roles/new');
    expect(await screen.findByText('Create role page')).toBeInTheDocument();
    renderAt('/admin/permissions/roles/r1/clone');
    expect(await screen.findByText('Clone role page')).toBeInTheDocument();
  });

  it('does not mount /admin/rbac-test when import.meta.env.DEV is false', async () => {
    vi.stubEnv('DEV', false);
    renderAt('/admin/rbac-test');
    expect(await screen.findByText('Not found')).toBeInTheDocument();
    expect(screen.queryByText('RBAC test page')).not.toBeInTheDocument();
  });

  it('mounts /admin/rbac-test in a development build', async () => {
    vi.stubEnv('DEV', true);
    renderAt('/admin/rbac-test');
    await waitFor(() => expect(screen.getByText('RBAC test page')).toBeInTheDocument());
  });
});
