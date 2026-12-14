import { useRef, useState } from 'react';
import { createMemoryRouter, Link, Outlet, RouterProvider } from 'react-router-dom';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { UnsavedChangesRouteGuardProvider } from '@/components/navigation/UnsavedChangesRouteGuard';
import { WizardCreateLeaveGuard } from './WizardCreateLeaveGuard';

function FakeWizard({ startDirty }: { startDirty: boolean }) {
  const selfNavigationRef = useRef(0);
  const [dirty, setDirty] = useState(startDirty);
  return (
    <>
      <WizardCreateLeaveGuard hasUnsavedWork={dirty} selfNavigationRef={selfNavigationRef} />
      <button onClick={() => setDirty(false)}>finish</button>
      <Link to="/elsewhere">Sidebar link</Link>
    </>
  );
}

function renderWizard(startDirty: boolean) {
  const router = createMemoryRouter(
    [
      {
        element: (
          <UnsavedChangesRouteGuardProvider>
            <Outlet />
          </UnsavedChangesRouteGuardProvider>
        ),
        children: [
          { path: '/shows/new', element: <FakeWizard startDirty={startDirty} /> },
          { path: '/elsewhere', element: <div>Elsewhere page</div> },
        ],
      },
    ],
    { initialEntries: ['/shows/new'] }
  );
  render(<RouterProvider router={router} />);
  return router;
}

describe('WizardCreateLeaveGuard', () => {
  it('asks before leaving with unsaved work, and Keep working stays', async () => {
    const router = renderWizard(true);
    await userEvent.click(screen.getByText('Sidebar link'));
    expect(await screen.findByText('Leave without finishing this show?')).toBeTruthy();
    await userEvent.click(screen.getByText('Keep working'));
    expect(router.state.location.pathname).toBe('/shows/new');
  });

  it('Leave for now continues to the clicked page', async () => {
    const router = renderWizard(true);
    await userEvent.click(screen.getByText('Sidebar link'));
    await userEvent.click(await screen.findByText('Leave for now'));
    expect(router.state.location.pathname).toBe('/elsewhere');
  });

  it('does not ask when there is nothing to lose', async () => {
    const router = renderWizard(false);
    await userEvent.click(screen.getByText('Sidebar link'));
    expect(router.state.location.pathname).toBe('/elsewhere');
  });

  it('registers a beforeunload prompt only while there is unsaved work', async () => {
    renderWizard(true);
    const dirtyEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(dirtyEvent);
    expect(dirtyEvent.defaultPrevented).toBe(true);
    await userEvent.click(screen.getByText('finish'));
    const cleanEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(cleanEvent);
    expect(cleanEvent.defaultPrevented).toBe(false);
  });
});
