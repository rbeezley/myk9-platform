/** MYK9-2564: role editing, New, Clone and the debug page are switched off in the route table. */
import React from 'react';
import { afterEach, describe, it, expect, vi } from 'vitest';
import { render, screen, waitFor } from '@/test/utils/testUtils';
import { Routes, Route, useLocation } from 'react-router-dom';

const flags = vi.hoisted(() => ({ roleEditing: false }));

vi.mock('@/config/features', () => ({ features: flags }));
vi.mock('@/context/AuthContext', async importOriginal => ({
  ...(await importOriginal<typeof import('@/context/AuthContext')>()),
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

function routePaths(node: React.ReactNode): string[] {
  const paths: string[] = [];
  const walk = (child: React.ReactNode) => {
    if (!React.isValidElement<{ path?: string; children?: React.ReactNode }>(child)) return;
    if (child.props.path) paths.push(child.props.path);
    React.Children.forEach(child.props.children, walk);
  };
  React.Children.forEach(node, walk);
  return paths;
}

function renderAt(path: string) {
  return render(
    <Routes>
      <Route path="/admin/permissions" element={<Overview />} />
      {AdminRoutes()}
      <Route path="*" element={<div>Not found</div>} />
    </Routes>,
    { initialRoute: path }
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
    // The module-level lazy constant reads DEV at import time, so import a fresh copy.
    vi.stubEnv('DEV', false);
    vi.resetModules();
    const fresh = await import('./adminRoutes');
    // A fresh module graph has its own react-router copy, so read the route table
    // as data instead of rendering it with this file's router.
    expect(routePaths(fresh.AdminRoutes())).toContain('/admin/permissions');
    expect(routePaths(fresh.AdminRoutes())).not.toContain('/admin/rbac-test');
  });

  it('mounts /admin/rbac-test in a development build', async () => {
    vi.stubEnv('DEV', true);
    renderAt('/admin/rbac-test');
    await waitFor(() => expect(screen.getByText('RBAC test page')).toBeInTheDocument());
  });
});
