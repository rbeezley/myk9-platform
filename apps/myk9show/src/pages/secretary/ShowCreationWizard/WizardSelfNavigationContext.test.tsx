import { useRef } from 'react';
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { UnsavedChangesRouteGuardProvider } from '@/components/navigation/UnsavedChangesRouteGuard';
import { WizardCreateLeaveGuard } from './WizardCreateLeaveGuard';
import { useOwnNavigationClick, WizardSelfNavigationContext } from './WizardSelfNavigationContext';

function OwnLink() {
  const markOwn = useOwnNavigationClick();
  return (
    <Link to="/club-onboarding" onClick={markOwn}>
      Add your club
    </Link>
  );
}

function StayingOwnClick() {
  const markOwn = useOwnNavigationClick();
  return <button onClick={markOwn}>Own click that stays</button>;
}

function Page() {
  const ref = useRef(0);
  return (
    <WizardSelfNavigationContext.Provider value={ref}>
      <WizardCreateLeaveGuard hasUnsavedWork selfNavigationRef={ref} />
      <OwnLink />
      <StayingOwnClick />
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

  it('lowers the own-navigation flag again when the click does not leave the page', async () => {
    const router = renderPage();
    // An own-navigation click that ends up not leaving (a new-tab click, a cancelled link).
    await userEvent.click(screen.getByText('Own click that stays'));
    await new Promise(resolve => setTimeout(resolve, 5));

    await userEvent.click(screen.getByText('Sidebar link'));
    expect(await screen.findByText('Leave without finishing this show?')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/');
    const unload = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unload);
    expect(unload.defaultPrevented).toBe(true);
  });
});
