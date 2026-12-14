import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { UnsavedChangesRouteGuardProvider } from '@/components/navigation/UnsavedChangesRouteGuard';
import { WizardCreateLeaveGuard } from './WizardCreateLeaveGuard';
import { useOwnNavigationClick, WizardSelfNavigationContext } from './WizardSelfNavigationContext';

const ref = { current: 0 };

function OwnLink() {
  const markOwn = useOwnNavigationClick();
  return (
    <Link to="/club-onboarding" onClick={markOwn}>
      Add your club
    </Link>
  );
}

function Page() {
  return (
    <WizardSelfNavigationContext.Provider value={ref}>
      <WizardCreateLeaveGuard hasUnsavedWork selfNavigationRef={ref} />
      <OwnLink />
      <Link to="/elsewhere">Sidebar link</Link>
    </WizardSelfNavigationContext.Provider>
  );
}

function renderPage() {
  const router = createMemoryRouter(
    [
      {
        element: (
          <UnsavedChangesRouteGuardProvider>
            <Outlet />
          </UnsavedChangesRouteGuardProvider>
        ),
        children: [
          { path: '/', element: <Page /> },
          { path: '/club-onboarding', element: <div>Onboarding</div> },
          { path: '/elsewhere', element: <div>Elsewhere</div> },
        ],
      },
    ],
    { initialEntries: ['/'] }
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('useOwnNavigationClick', () => {
  it('lets the wizard own link through without the leave prompt, while a stray link still asks', async () => {
    const router = renderPage();
    await userEvent.click(screen.getByText('Sidebar link'));
    expect(await screen.findByText('Leave without finishing this show?')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    await userEvent.click(screen.getByText('Keep working'));

    await userEvent.click(screen.getByText('Add your club'));
    expect(router.state.location.pathname).toBe('/club-onboarding');
  });
});
