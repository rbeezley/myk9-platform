import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@/test/utils/testUtils';
import { EmbeddedDetailProvider } from '@/components/layout/embeddedDetail';
import { GuestAwarePageShell } from './GuestAwarePageShell';

const state = vi.hoisted(() => ({
  user: null as { id: string } | null,
  stale: false,
}));

vi.mock('@/hooks/useAuthContext', () => ({
  // Roles are deliberately unresolved: only the session user says who is signed out.
  useAuthContext: () => ({ user: state.user, userWithRoles: null }),
}));

vi.mock('@/services/pwa/staleSchemaRecovery', () => ({
  getStaleSchemaSnapshot: () => state.stale,
  subscribeStaleSchema: () => () => {},
}));

const CLEARANCE = 'pt-[calc(var(--app-header-height,3rem)+var(--app-shell-page-gap,1.5rem))]';

function renderShell() {
  render(<GuestAwarePageShell>content</GuestAwarePageShell>);
  return screen.getByTestId('app-shell-page');
}

describe('GuestAwarePageShell header clearance (MYK9-3548)', () => {
  beforeEach(() => {
    state.user = null;
    state.stale = false;
  });

  it('clears the fixed header for a signed-out visitor', () => {
    expect(renderShell()).toHaveClass(CLEARANCE);
  });

  it('adds nothing for a signed-in person whose roles are not resolved yet', () => {
    state.user = { id: 'u1' };
    expect(renderShell()).not.toHaveClass(CLEARANCE);
  });

  it('adds nothing while the stale-schema banner already clears the header', () => {
    state.stale = true;
    expect(renderShell()).not.toHaveClass(CLEARANCE);
  });

  it('adds nothing inside a split pane, where the outer page has already cleared it', () => {
    render(
      <EmbeddedDetailProvider value>
        <GuestAwarePageShell>content</GuestAwarePageShell>
      </EmbeddedDetailProvider>
    );
    expect(screen.getByText('content')).not.toHaveClass(CLEARANCE);
  });
});
