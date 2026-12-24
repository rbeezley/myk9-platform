/**
 * The leave prompt on the REAL Add Show page, inside a data router (the other page tests use a
 * MemoryRouter with a mocked navigate, where route blockers are inert).
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/context/AuthContext';
import { UnsavedChangesRouteGuardProvider } from '@/components/navigation/UnsavedChangesRouteGuard';
import { useWizardStore } from '@/store/wizardStore';
import { createTestQueryClient } from '@/test/utils/testUtils';
import ShowCreationWizardPage from '../ShowCreationWizardPage';

// These tests are about the wizard itself; draft ownership is ShowCreationWizardPage.draftOwner.
vi.mock('@/pages/secretary/ShowCreationWizard/useOwnedWizardDraft', () => ({
  useOwnedWizardDraft: () => true,
}));

vi.mock('@/pages/secretary/ShowCreationWizard/useShowCreationWizardActions', () => ({
  useShowCreationWizardActions: () => ({
    handleCreateShow: vi.fn(),
    handleSaveProgress: vi.fn(),
  }),
}));
vi.mock('qrcode.react', () => ({ QRCodeSVG: () => <svg /> }));

const PROMPT = 'Leave without finishing this show?';

function renderPage(initialEntry = '/secretary/create-show/wizard') {
  const router = createMemoryRouter(
    [
      {
        element: (
          <QueryClientProvider client={createTestQueryClient()}>
            <AuthProvider>
              <UnsavedChangesRouteGuardProvider>
                <Outlet />
              </UnsavedChangesRouteGuardProvider>
            </AuthProvider>
          </QueryClientProvider>
        ),
        children: [
          { path: '/secretary/create-show/wizard', element: <ShowCreationWizardPage /> },
          { path: '/shows', element: <div>Shows list</div> },
          { path: '/elsewhere', element: <div>Elsewhere</div> },
          { path: '/', element: <div>Club onboarding</div> },
        ],
      },
    ],
    { initialEntries: [initialEntry] }
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('ShowCreationWizardPage leave prompt', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn<typeof Element.prototype.scrollIntoView>();
    useWizardStore.getState().endEditVisit();
    useWizardStore.getState().resetWizard();
  });

  it('asks before a sidebar-style navigation away from a show with her own typing', async () => {
    useWizardStore.getState().updateShowData({ name: 'Spring Trial (new)' });
    const router = renderPage();
    await act(async () => {
      await router.navigate('/elsewhere');
    });
    expect(await screen.findByText(PROMPT)).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/secretary/create-show/wizard');
  });

  it('does not ask on an untouched form', async () => {
    const router = renderPage();
    await act(async () => {
      await router.navigate('/elsewhere');
    });
    expect(screen.queryByText(PROMPT)).toBeNull();
    expect(router.state.location.pathname).toBe('/elsewhere');
  });

  it('Cancel is the deliberate exit: it leaves without the prompt', async () => {
    useWizardStore.getState().updateShowData({ name: 'Spring Trial (new)' });
    const router = renderPage();
    await userEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
    expect(screen.queryByText(PROMPT)).toBeNull();
    expect(router.state.location.pathname).toBe('/shows');
  });

  it("the Add your club handoff link is the wizard's own move: no prompt", async () => {
    useWizardStore.getState().updateShowData({ name: 'Spring Trial (new)' });
    const router = renderPage();
    await userEvent.click(await screen.findByRole('link', { name: /add your club/i }));
    expect(screen.queryByText(PROMPT)).toBeNull();
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.location.search).toContain('onboarding=true');
  });
});
