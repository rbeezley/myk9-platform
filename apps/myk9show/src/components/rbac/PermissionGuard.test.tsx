import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { PermissionGuard, IfPermission, IfRole, IfAdmin } from './PermissionGuard';

// The one PermissionGuard (the former components/auth copy was deleted).

vi.mock('@/hooks/useRBAC', () => ({
  useRBAC: vi.fn(),
}));

import { useRBAC } from '@/hooks/useRBAC';

type MockRBACReturn = {
  hasPermission: (permission: string, scope?: { type: string; id: string }) => boolean;
  userRoles: Array<{
    is_active: boolean;
    expires_at?: string | null;
    role?: { name?: string };
    scope_type?: string;
    scope_id?: string;
    club_id?: string | null;
  }>;
  userPermissions?: Array<{
    permission_code: string;
    role_name: string;
    scope_type: string;
    scope_id: string | null;
  }>;
  isLoading: boolean;
};

function mockRBAC(overrides: Partial<MockRBACReturn>) {
  const base: MockRBACReturn = {
    hasPermission: () => false,
    userRoles: [],
    isLoading: false,
  };
  (useRBAC as ReturnType<typeof vi.fn>).mockReturnValue({ ...base, ...overrides });
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('PermissionGuard (rbac) — single permission', () => {
  it('renders children when hasPermission grants the single permission', async () => {
    mockRBAC({ hasPermission: perm => perm === 'show:create' });
    render(
      <PermissionGuard permission="show:create">
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() => expect(screen.getByTestId('content')).toBeInTheDocument());
  });

  it('renders default denied message when permission is missing', async () => {
    mockRBAC({ hasPermission: () => false });
    render(
      <PermissionGuard permission="show:create">
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() =>
      expect(screen.getByText(/don't have permission to access this feature/i)).toBeInTheDocument()
    );
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });

  it('renders custom fallback when provided and denied', async () => {
    mockRBAC({ hasPermission: () => false });
    render(
      <PermissionGuard permission="show:create" fallback={<div data-testid="fallback">nope</div>}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() => expect(screen.getByTestId('fallback')).toBeInTheDocument());
  });

  it('renders nothing when showFallback=false and denied', async () => {
    mockRBAC({ hasPermission: () => false });
    const { container } = render(
      <PermissionGuard permission="show:create" showFallback={false}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() => expect(container.querySelector('[role="status"]')).not.toBeInTheDocument());
    expect(container).toBeEmptyDOMElement();
  });

  it('shows loading state while rbac is loading', () => {
    mockRBAC({ isLoading: true });
    render(
      <PermissionGuard permission="show:create">
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    expect(screen.getByText(/checking permissions/i)).toBeInTheDocument();
  });

  it('calls onPermissionDenied when access is denied', async () => {
    const onDenied = vi.fn();
    mockRBAC({ hasPermission: () => false });
    render(
      <PermissionGuard permission="show:create" onPermissionDenied={onDenied}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() => expect(onDenied).toHaveBeenCalledTimes(1));
  });
});

describe('PermissionGuard (rbac) — requireAll / requireAny', () => {
  it('requireAll: grants only when every permission is held', async () => {
    mockRBAC({ hasPermission: perm => perm === 'dog:read' || perm === 'dog:create' });
    render(
      <PermissionGuard requireAll={['dog:read', 'dog:create']}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() => expect(screen.getByTestId('content')).toBeInTheDocument());
  });

  it('requireAll: denies when any one permission is missing', async () => {
    mockRBAC({ hasPermission: perm => perm === 'dog:read' });
    render(
      <PermissionGuard requireAll={['dog:read', 'dog:create']}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() => expect(screen.queryByTestId('content')).not.toBeInTheDocument());
  });

  it('requireAny: grants when at least one permission is held', async () => {
    mockRBAC({ hasPermission: perm => perm === 'dog:create' });
    render(
      <PermissionGuard requireAny={['dog:read', 'dog:create']}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() => expect(screen.getByTestId('content')).toBeInTheDocument());
  });

  it('requireAny: denies when none of the permissions are held', async () => {
    mockRBAC({ hasPermission: () => false });
    render(
      <PermissionGuard requireAny={['dog:read', 'dog:create']}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() => expect(screen.queryByTestId('content')).not.toBeInTheDocument());
  });
});

describe('PermissionGuard (rbac) — role-based checking', () => {
  it('grants access when the user holds one of the listed roles', async () => {
    mockRBAC({
      userRoles: [
        { is_active: true, role: { name: 'secretary' } },
        { is_active: true, role: { name: 'exhibitor' } },
      ],
    });
    render(
      <PermissionGuard roles={['secretary', 'club_admin']}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() => expect(screen.getByTestId('content')).toBeInTheDocument());
  });

  it('denies access when the matching role assignment is inactive', async () => {
    mockRBAC({
      userRoles: [{ is_active: false, role: { name: 'secretary' } }],
    });
    render(
      <PermissionGuard roles={['secretary']}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() => expect(screen.queryByTestId('content')).not.toBeInTheDocument());
  });

  it('denies access when the user holds none of the listed roles', async () => {
    mockRBAC({
      userRoles: [{ is_active: true, role: { name: 'exhibitor' } }],
    });
    render(
      <PermissionGuard roles={['secretary', 'club_admin']}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    await waitFor(() => expect(screen.queryByTestId('content')).not.toBeInTheDocument());
  });
});

describe('IfPermission / IfRole / IfAdmin', () => {
  it('IfPermission renders children synchronously when permission is granted', () => {
    mockRBAC({ hasPermission: perm => perm === 'dog:read' });
    render(
      <IfPermission permission="dog:read">
        <div data-testid="content">content</div>
      </IfPermission>
    );
    expect(screen.getByTestId('content')).toBeInTheDocument();
  });

  it('IfPermission renders fallback when permission is denied', () => {
    mockRBAC({ hasPermission: () => false });
    render(
      <IfPermission permission="dog:read" fallback={<div data-testid="fallback">no</div>}>
        <div data-testid="content">content</div>
      </IfPermission>
    );
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
    expect(screen.getByTestId('fallback')).toBeInTheDocument();
  });

  it('IfRole accepts a single role string', () => {
    mockRBAC({ userRoles: [{ is_active: true, role: { name: 'judge' } }] });
    render(
      <IfRole roles="judge">
        <div data-testid="content">content</div>
      </IfRole>
    );
    expect(screen.getByTestId('content')).toBeInTheDocument();
  });

  it('IfRole denies when role is not present among active roles', () => {
    mockRBAC({ userRoles: [{ is_active: true, role: { name: 'exhibitor' } }] });
    render(
      <IfRole roles={['judge', 'secretary']}>
        <div data-testid="content">content</div>
      </IfRole>
    );
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });

  it('IfAdmin is IfPermission("admin:manage") under the hood', () => {
    mockRBAC({ hasPermission: perm => perm === 'admin:manage' });
    render(
      <IfAdmin>
        <div data-testid="content">content</div>
      </IfAdmin>
    );
    expect(screen.getByTestId('content')).toBeInTheDocument();
  });

  it('IfAdmin denies non-admins', () => {
    mockRBAC({ hasPermission: () => false });
    render(
      <IfAdmin>
        <div data-testid="content">content</div>
      </IfAdmin>
    );
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });
});

describe('PermissionGuard — checks combine with AND', () => {
  const content = <div data-testid="content">content</div>;

  it('denies when the permission passes but the role does not', () => {
    mockRBAC({
      hasPermission: () => true,
      userRoles: [{ is_active: true, role: { name: 'exhibitor' } }],
    });
    render(
      <PermissionGuard permission="dog:delete" roles={['secretary']} showFallback={false}>
        {content}
      </PermissionGuard>
    );
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });

  it.each([
    ['roles', { roles: [] }],
    ['requireAny', { requireAny: [] }],
  ])('denies an explicitly empty %s list beside a passing permission', (_name, emptyList) => {
    mockRBAC({
      hasPermission: () => true,
      userRoles: [{ is_active: true, role: { name: 'secretary' } }],
    });
    render(
      <PermissionGuard permission="dog:delete" showFallback={false} {...emptyList}>
        {content}
      </PermissionGuard>
    );
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });

  it('denies when the role passes but the permission does not', () => {
    mockRBAC({
      hasPermission: () => false,
      userRoles: [{ is_active: true, role: { name: 'secretary' } }],
    });
    render(
      <PermissionGuard permission="dog:delete" roles={['secretary']} showFallback={false}>
        {content}
      </PermissionGuard>
    );
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });

  it('denies when requireAny passes but a later requireAll fails', () => {
    mockRBAC({ hasPermission: perm => perm === 'dog:read' });
    render(
      <PermissionGuard
        requireAny={['dog:read']}
        requireAll={['dog:read', 'dog:create']}
        showFallback={false}
      >
        {content}
      </PermissionGuard>
    );
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });

  it('grants when every supplied check passes', () => {
    mockRBAC({
      hasPermission: () => true,
      userRoles: [{ is_active: true, role: { name: 'secretary' } }],
    });
    render(
      <PermissionGuard permission="dog:delete" requireAny={['dog:read']} roles={['secretary']}>
        {content}
      </PermissionGuard>
    );
    expect(screen.getByTestId('content')).toBeInTheDocument();
  });

  it('denies when no check is supplied', () => {
    mockRBAC({ hasPermission: () => true });
    render(<PermissionGuard showFallback={false}>{content}</PermissionGuard>);
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });

  it('checks every code against the show: its club, then the show itself', () => {
    const hasPermission = vi.fn(() => false);
    mockRBAC({ hasPermission });
    render(
      <PermissionGuard
        show={{ id: 's1', clubId: 'c1' }}
        permission="dog:read"
        requireAll={['dog:create']}
        requireAny={['dog:update']}
      >
        {content}
      </PermissionGuard>
    );
    // Every lookup is denied, so each code is asked at both scopes, and never unscoped.
    const club = { type: 'club', id: 'c1' };
    const onShow = { type: 'show', id: 's1' };
    expect(hasPermission.mock.calls).toEqual([
      ['dog:read', club],
      ['dog:read', onShow],
      ['dog:create', club],
      ['dog:create', onShow],
      ['dog:update', club],
      ['dog:update', onShow],
    ]);
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });

  it('renders nothing while loading when showFallback is false', () => {
    mockRBAC({ isLoading: true });
    const { container } = render(
      <PermissionGuard permission="dog:read" showFallback={false}>
        {content}
      </PermissionGuard>
    );
    expect(container).toBeEmptyDOMElement();
  });
});

describe('PermissionGuard — role expiry', () => {
  const day = 24 * 60 * 60 * 1000;

  it('denies a role whose expires_at is in the past', () => {
    mockRBAC({
      userRoles: [
        {
          is_active: true,
          expires_at: new Date(Date.now() - day).toISOString(),
          role: { name: 'secretary' },
        },
      ],
    });
    render(
      <PermissionGuard roles={['secretary']} showFallback={false}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });

  it('grants a role whose expires_at is in the future', () => {
    mockRBAC({
      userRoles: [
        {
          is_active: true,
          expires_at: new Date(Date.now() + day).toISOString(),
          role: { name: 'secretary' },
        },
      ],
    });
    render(
      <PermissionGuard roles={['secretary']}>
        <div data-testid="content">content</div>
      </PermissionGuard>
    );
    expect(screen.getByTestId('content')).toBeInTheDocument();
  });

  it('IfRole ignores an expired role', () => {
    mockRBAC({
      userRoles: [
        {
          is_active: true,
          expires_at: new Date(Date.now() - day).toISOString(),
          role: { name: 'judge' },
        },
      ],
    });
    render(
      <IfRole roles="judge">
        <div data-testid="content">content</div>
      </IfRole>
    );
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });
});

describe('PermissionGuard — a staff permission is checked against this show (MYK9-2634)', () => {
  const content = <div data-testid="content">content</div>;
  const SHOW = { id: 'show-x', clubId: 'club-x' };

  /** Holds `registration:mark_payment` only at the given scope, as useRBAC answers it. */
  function heldAt(scope: { type: string; id: string } | 'global') {
    mockRBAC({
      hasPermission: (perm, asked) =>
        perm === 'registration:mark_payment' &&
        (scope === 'global' || (asked?.type === scope.type && asked.id === scope.id)),
    });
  }

  it('denies a code held only in ANOTHER club', () => {
    heldAt({ type: 'club', id: 'club-y' });
    render(
      <PermissionGuard show={SHOW} permission="registration:mark_payment" showFallback={false}>
        {content}
      </PermissionGuard>
    );
    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });

  it.each([
    ['in the show’s club', { type: 'club', id: 'club-x' }],
    ['on the show itself', { type: 'show', id: 'show-x' }],
    ['globally', 'global' as const],
  ])('grants a code held %s', (_label, scope) => {
    heldAt(scope);
    render(
      <PermissionGuard show={SHOW} permission="registration:mark_payment" showFallback={false}>
        {content}
      </PermissionGuard>
    );
    expect(screen.getByTestId('content')).toBeInTheDocument();
  });

  it('checks only the show itself while its club is still unknown', () => {
    const hasPermission = vi.fn(() => false);
    mockRBAC({ hasPermission });
    render(
      <PermissionGuard
        show={{ id: 'show-x', clubId: undefined }}
        permission="registration:mark_payment"
        showFallback={false}
      >
        {content}
      </PermissionGuard>
    );
    expect(hasPermission.mock.calls).toEqual([
      ['registration:mark_payment', { type: 'show', id: 'show-x' }],
    ]);
  });

  describe('a grant pinned to another show (R3-a open: fails closed)', () => {
    const SISTER = { id: 'show-b', clubId: 'club-x' };

    /** `role` pinned to show A of club-x, holding override_fees there. */
    function pinnedToShowA(role: string, clubId: string | null = 'club-x') {
      mockRBAC({
        hasPermission: (perm, asked) =>
          perm === 'registration:override_fees' && asked?.type === 'show' && asked.id === 'show-a',
        userRoles: [
          {
            is_active: true,
            expires_at: null,
            role: { name: role },
            scope_type: 'show',
            scope_id: 'show-a',
            club_id: clubId,
          },
        ],
        userPermissions: [
          {
            permission_code: 'registration:override_fees',
            role_name: role,
            scope_type: 'show',
            scope_id: 'show-a',
          },
        ],
      });
    }

    function renderOn(show: { id: string; clubId: string | undefined }) {
      return render(
        <PermissionGuard show={show} permission="registration:override_fees" showFallback={false}>
          {content}
        </PermissionGuard>
      );
    }

    it('counts on its own show', () => {
      pinnedToShowA('club_admin');
      renderOn({ id: 'show-a', clubId: 'club-x' });
      expect(screen.getByTestId('content')).toBeInTheDocument();
    });

    it('does not count a pinned club admin’s code on a sister show of the same club', () => {
      pinnedToShowA('club_admin');
      renderOn(SISTER);
      expect(screen.queryByTestId('content')).not.toBeInTheDocument();
    });

    it('does not carry it to a show of another club', () => {
      pinnedToShowA('club_admin');
      renderOn({ id: 'show-z', clubId: 'club-z' });
      expect(screen.queryByTestId('content')).not.toBeInTheDocument();
    });

    it('does not count any other pinned role there either', () => {
      pinnedToShowA('secretary');
      renderOn(SISTER);
      expect(screen.queryByTestId('content')).not.toBeInTheDocument();
    });
  });

  it('does not compile a code widened to string without a show', () => {
    mockRBAC({ hasPermission: () => true });
    const fromProp: string = 'show:create';
    const fromList: string[] = ['show:create'];
    render(
      <>
        {/* @ts-expect-error MYK9-2634: a string could be a staff code. */}
        <PermissionGuard permission={fromProp}>{content}</PermissionGuard>
        {/* @ts-expect-error requireAll widened to string[]. */}
        <PermissionGuard requireAll={fromList}>{content}</PermissionGuard>
        {/* @ts-expect-error requireAny widened to string[]. */}
        <PermissionGuard requireAny={fromList}>{content}</PermissionGuard>
      </>
    );
  });

  it('does not compile a staff permission without a show', () => {
    mockRBAC({ hasPermission: () => true });
    render(
      <>
        {/* @ts-expect-error MYK9-2634: a staff code needs the show it is checked against. */}
        <PermissionGuard permission="registration:mark_payment">{content}</PermissionGuard>
        {/* @ts-expect-error requireAny is a check too. */}
        <PermissionGuard requireAny={['registration:override_fees']}>{content}</PermissionGuard>
        {/* A non-staff code needs no show. */}
        <PermissionGuard permission="show:create">{content}</PermissionGuard>
      </>
    );
  });
});
