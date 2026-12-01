import { afterEach, describe, it, expect, vi } from 'vitest';
import { within } from '@testing-library/react';
import { render, screen } from '@/test/utils/testUtils';
import { UrlProbe, readUrlParams } from '@/test/utils/UrlProbe';
import type { Role } from '@/types/rbac-types';
import { RolesOverviewTable } from '../RolesOverviewTable';

const flags = vi.hoisted(() => ({ roleEditing: false }));
vi.mock('@/config/features', () => ({ features: flags }));

afterEach(() => {
  flags.roleEditing = false;
});

const roles: Role[] = [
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
  },
  {
    id: 'r2',
    name: 'ring_helper',
    description: 'Custom club role',
    is_system: false,
    permissions: null,
    created_at: null,
    permission_count: 4,
    user_count: 0,
  },
];

function renderTable(overrides: Partial<React.ComponentProps<typeof RolesOverviewTable>> = {}) {
  return render(
    <RolesOverviewTable
      roles={roles}
      lastChanged={new Map([['r1', '2026-08-18T10:00:00Z']])}
      isLoading={false}
      error={null}
      onRetry={vi.fn()}
      {...overrides}
    />
  );
}

describe('RolesOverviewTable', () => {
  it('renders one row per role with its member and permission counts', () => {
    renderTable();
    const secretaryRow = screen.getByRole('row', { name: /Show Secretary/ });
    expect(secretaryRow).toHaveTextContent('37');
    expect(secretaryRow).toHaveTextContent('14');
  });

  it('links each role to its existing editor rather than editing in place', () => {
    renderTable();
    expect(screen.getByRole('link', { name: /Show Secretary/ })).toHaveAttribute(
      'href',
      '/admin/permissions/roles/r1'
    );

    // The whole point of this table is NAVIGATION-ONLY: no inline edit
    // affordance of any shape may live in the row body. The search input
    // lives outside the tbody, so scope the query there.
    const tbody = screen.getByRole('table').querySelector('tbody');
    expect(tbody).not.toBeNull();
    const scope = within(tbody as HTMLElement);
    expect(scope.queryAllByRole('textbox')).toHaveLength(0);
    expect(scope.queryAllByRole('checkbox')).toHaveLength(0);
    expect(scope.queryAllByRole('combobox')).toHaveLength(0);
    expect(scope.queryAllByRole('button')).toHaveLength(0);
  });

  it('marks system roles and custom roles distinctly', () => {
    renderTable();
    expect(screen.getByRole('row', { name: /Show Secretary/ })).toHaveTextContent('System');
    expect(screen.getByRole('row', { name: /Ring Helper/ })).toHaveTextContent('Custom');
  });

  it('shows an em-dash when a role has no recorded change', () => {
    renderTable();
    expect(screen.getByRole('row', { name: /Ring Helper/ })).toHaveTextContent('—');
  });

  it('does not claim "no recorded change" when the audit read failed', () => {
    // lastChanged is empty here too, but for a different reason: the audit
    // fetch failed, so the map was built from a swallowed-failure []. The
    // em dash reads as a fact ("never changed") the failed read can't back.
    renderTable({ lastChanged: new Map(), auditFailed: true });
    const row = screen.getByRole('row', { name: /Show Secretary/ });
    expect(row).not.toHaveTextContent('—');
    expect(row).toHaveTextContent('Unknown');
  });

  it('filters rows as the admin types', async () => {
    const { user } = renderTable();
    await user.type(screen.getByRole('textbox', { name: /search roles/i }), 'ring');
    expect(screen.queryByText('Show Secretary')).not.toBeInTheDocument();
    expect(screen.getByText('Ring Helper')).toBeInTheDocument();
    expect(screen.getByText(/^Showing 1 of \d+ roles\.$/)).toBeInTheDocument();
  });

  it('tells the admin when a search matches nothing, and offers a way back', async () => {
    const { user } = renderTable();
    await user.type(screen.getByRole('textbox', { name: /search roles/i }), 'zzzz');
    expect(screen.getByText(/no roles match/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show all roles' }));
    expect(screen.getByText('Show Secretary')).toBeInTheDocument();
  });

  it('shows a loading state instead of a false empty state', () => {
    renderTable({ roles: [], isLoading: true });
    expect(screen.getByRole('status', { name: /loading roles/i })).toBeInTheDocument();
    expect(screen.queryByText(/no roles/i)).not.toBeInTheDocument();
  });

  // Zero roles and zero *matching* roles are different states with different
  // exits — a search-clear button is nonsense when there is no search.
  it('shows an empty-system state with no search and no create link while role editing is off', () => {
    renderTable({ roles: [] });
    expect(screen.getByText(/no roles defined yet/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /clear search/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /create the first role/i })).not.toBeInTheDocument();
  });

  it('links to create the first role when role editing is on', () => {
    flags.roleEditing = true;
    renderTable({ roles: [] });
    expect(screen.getByRole('link', { name: /create the first role/i })).toHaveAttribute(
      'href',
      '/admin/permissions/roles/new'
    );
  });

  it('shows an empty-search-result state distinct from the empty-system state', async () => {
    const { user } = renderTable();
    await user.type(screen.getByRole('textbox', { name: /search roles/i }), 'zzzz');
    expect(screen.getByText(/no roles match/i)).toBeInTheDocument();
  });

  it('surfaces an error with a retry that calls back', async () => {
    const onRetry = vi.fn();
    const { user } = renderTable({ roles: [], error: "We couldn't load roles.", onRetry });
    await user.click(screen.getByRole('button', { name: /try again/i }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it('applies the search from the URL and writes edits back without dropping other params', async () => {
    const { user } = render(
      <>
        <RolesOverviewTable
          roles={roles}
          lastChanged={new Map()}
          isLoading={false}
          error={null}
          onRetry={vi.fn()}
        />
        <UrlProbe />
      </>,
      { initialRoute: '/admin/permissions?tab=roles&roles_q=ring' }
    );

    expect(screen.queryByText('Show Secretary')).not.toBeInTheDocument();
    expect(screen.getByText('Ring Helper')).toBeInTheDocument();

    const box = screen.getByRole('textbox', { name: /search roles/i });
    await user.clear(box);
    await user.type(box, 'sec');

    const params = readUrlParams(screen.getByTestId('url-search').textContent);
    expect(params.get('roles_q')).toBe('sec');
    expect(params.get('tab')).toBe('roles');
    expect(screen.getByText('Show Secretary')).toBeInTheDocument();
  });
});
