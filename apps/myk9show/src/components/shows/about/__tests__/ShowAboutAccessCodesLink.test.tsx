import { describe, expect, it, vi } from 'vitest';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { useLocation } from 'react-router-dom';
import { render } from '@/test/utils/testUtils';
import { ShowAboutAccessCodesLink, getAccessCodesHref } from '../ShowAboutAccessCodesLink';

const cardProps = vi.hoisted(() => ({ last: null as Record<string, unknown> | null }));
vi.mock('@/components/secretary/ShowAccessCodesCard', () => ({
  ShowAccessCodesCard: (props: { showId: string; inPanel?: boolean }) => {
    cardProps.last = { ...props };
    return (
      <div
        data-testid="codes-card"
        data-show={props.showId}
        data-in-panel={String(props.inPanel)}
      />
    );
  },
}));

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="probe">{`${location.pathname}${location.search}`}</output>;
}

function renderRow(route: string) {
  return render(
    <>
      <ShowAboutAccessCodesLink
        showId="show-1"
        showName="Heartland"
        showDate="2027-02-03"
        usesDeviceScoring
      />
      <LocationProbe />
    </>,
    { initialRoute: route }
  );
}

describe('ShowAboutAccessCodesLink (MYK9-3253)', () => {
  it('opens the shared Access codes panel over Details, keeping the page and its query', async () => {
    renderRow('/shows/show-1/about?focus=class-1');
    expect(screen.queryByTestId('codes-card')).toBeNull();

    fireEvent.click(screen.getByRole('link', { name: /access codes/i }));

    expect(screen.getByTestId('probe')).toHaveTextContent(
      '/shows/show-1/about?focus=class-1&tool=access-codes'
    );
    const card = await screen.findByTestId('codes-card');
    expect(card).toHaveAttribute('data-show', 'show-1');
    expect(card).toHaveAttribute('data-in-panel', 'true');
    // The panel loads the codes and may regenerate them, for this show.
    expect(cardProps.last).toMatchObject({
      showId: 'show-1',
      showName: 'Heartland',
      showDate: '2027-02-03',
      canLoadCodes: true,
      canRegenerate: true,
      inPanel: true,
    });
    // One panel title: the sheet's.
    expect(screen.getByRole('heading', { name: 'Access codes' })).toBeInTheDocument();
  });

  it('closes on Escape back to Details and returns focus to the row', async () => {
    renderRow('/shows/show-1/about?tool=access-codes');
    await screen.findByTestId('codes-card');

    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });

    await waitFor(() =>
      expect(screen.getByTestId('probe')).toHaveTextContent(/^\/shows\/show-1\/about$/)
    );
    await waitFor(() => expect(screen.getByRole('link', { name: /access codes/i })).toHaveFocus());
  });

  it('never puts a code in the row or its link', () => {
    renderRow('/shows/show-1/about');
    const link = screen.getByRole('link', { name: /access codes/i });
    expect(link.getAttribute('href')).toBe('/shows/show-1/about?tool=access-codes');
  });

  it('shows nothing when judges do not score on devices', () => {
    render(<ShowAboutAccessCodesLink showId="show-1" usesDeviceScoring={false} />, {
      initialRoute: '/shows/show-1/about?tool=access-codes',
    });
    expect(screen.queryByRole('link', { name: /access codes/i })).toBeNull();
    expect(screen.queryByTestId('codes-card')).toBeNull();
  });

  it('keeps the direct Show Desk link for other callers', () => {
    expect(getAccessCodesHref('show-1')).toBe('/shows/show-1?tool=access-codes');
  });
});
