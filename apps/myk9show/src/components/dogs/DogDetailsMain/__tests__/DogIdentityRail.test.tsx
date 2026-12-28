import { useLocation } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@/test/utils/testUtils';
import type { Dog, Owner } from '@/types/dog-types';
import DogIdentityRail from '../DogIdentityRail';

const owner: Owner = { id: 'owner-1', name: 'Jane Smith', email: 'jane@example.com', phone: '' };
const base = {
  id: 'dog-1',
  name: 'Maple',
  callName: 'Maple',
  breed: 'Golden Retriever',
  sex: 'female',
  ownerId: 'owner-1',
} satisfies Dog;

function renderRail(dog: Dog, props: Partial<React.ComponentProps<typeof DogIdentityRail>> = {}) {
  return render(<DogIdentityRail dog={dog} owner={owner} {...props} />);
}

function daysAgo(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate()
  ).padStart(2, '0')}`;
}

describe('DogIdentityRail', () => {
  it('hides invalid measurements instead of showing NaN', () => {
    renderRail({ ...base, height: 'NaN', weight: 'NaN' });
    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
    expect(screen.queryByText('Height / Weight')).not.toBeInTheDocument();
  });

  it('hides blank measurements instead of showing zero', () => {
    renderRail({ ...base, height: '', weight: '   ' });
    expect(screen.queryByText(/0"/)).not.toBeInTheDocument();
    expect(screen.queryByText('Height / Weight')).not.toBeInTheDocument();
  });

  it('joins height and weight on one row', () => {
    renderRail({ ...base, height: '20', weight: '38' });
    expect(screen.getByText('20" · 38 lbs')).toBeInTheDocument();
  });

  // The rail is the second call site of the shared `formatDogAge`: one date
  // of birth must not read two ways between the /dogs card and this page.
  it('renders the age beside the date of birth for an adult dog', () => {
    renderRail({ ...base, dateOfBirth: daysAgo(365 * 3 + 10) });
    expect(screen.getByText(/3 yrs old/)).toBeInTheDocument();
  });

  it('renders a puppy in months rather than as zero years', () => {
    renderRail({ ...base, dateOfBirth: daysAgo(100) });
    expect(screen.getByText(/3 mos old/)).toBeInTheDocument();
    expect(screen.queryByText(/0 yrs old/)).not.toBeInTheDocument();
  });

  it('hides the Born row when no date of birth is recorded', () => {
    renderRail(base);
    expect(screen.queryByText('Born')).not.toBeInTheDocument();
  });

  it('renders the registry table from live registrations, one row per registry', () => {
    renderRail(base, {
      registrations: [
        { organization: 'AKC', breed: 'Golden Retriever', registration_number: 'SR123' },
        { organization: 'UKC', breed: 'Golden Retriever', registration_number: 'P77' },
      ],
    });
    expect(screen.getByText('AKC')).toBeInTheDocument();
    expect(screen.getByText('SR123')).toBeInTheDocument();
    expect(screen.getByText('P77')).toBeInTheDocument();
    expect(screen.getByText('Golden Retriever')).toBeInTheDocument();
  });

  it('shows the typed breed for a dog with no registration (MYK9-3694)', () => {
    renderRail({ ...base, unregisteredBreed: 'Dutch Shepherd' }, { registrations: [] });
    expect(screen.getByText('Dutch Shepherd')).toBeInTheDocument();
    expect(screen.getByText('No registrations yet.')).toBeInTheDocument();
  });

  it('shows no breed row for a legacy "Unknown" placeholder', () => {
    renderRail({ ...base, unregisteredBreed: 'Unknown' }, { registrations: [] });
    expect(screen.queryByText('Breed')).not.toBeInTheDocument();
  });

  it('lets a registration answer over the typed breed', () => {
    renderRail(
      { ...base, unregisteredBreed: 'Dutch Shepherd' },
      { registrations: [{ organization: 'AKC', registration_number: 'SW1' }] }
    );
    expect(screen.queryByText('Dutch Shepherd')).not.toBeInTheDocument();
    expect(screen.queryByText('Breed')).not.toBeInTheDocument();
  });

  it('offers a secretary no Edit button and no placeholder verification action (MYK9-928)', () => {
    renderRail(base, { role: 'secretary' });
    expect(screen.getByText('Primary contact')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /verify for entry/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /enter a show/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^edit( dog)?$/i })).not.toBeInTheDocument();
  });

  it('shows the owner as plain text to an exhibitor', () => {
    renderRail(base);
    // /people/:id is SECRETARY | SITE_ADMIN only, so an exhibitor gets no link to a refusal page.
    expect(screen.getByText('Jane Smith')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Jane Smith' })).not.toBeInTheDocument();
  });

  it('links the owner for a viewer who may open /people/:id and returns to this dog', () => {
    const Probe = () => (
      <span data-testid="nav-state">{JSON.stringify(useLocation().state ?? null)}</span>
    );
    render(
      <>
        <DogIdentityRail dog={base} owner={owner} canOpenOwnerRecord />
        <Probe />
      </>
    );
    const link = screen.getByRole('link', { name: 'Jane Smith' });
    expect(link).toHaveAttribute('href', '/people/owner-1');
    fireEvent.click(link);
    expect(JSON.parse(screen.getByTestId('nav-state').textContent ?? 'null')).toEqual({
      backTo: {
        href: '/dogs/dog-1',
        label: 'Maple',
        parent: { label: 'Dogs', href: '/dogs' },
      },
    });
  });

  // The old sidebar card held the ONLY ordinary path into the add panel;
  // RegistrationsSection's empty state deliberately carries no action, so
  // the rail must offer it whether or not the dog has registrations yet.
  it('offers Add registration even when the dog has none', () => {
    const onAddRegistration = vi.fn();
    renderRail(base, { onAddRegistration, registrations: [] });
    expect(screen.getByText('No registrations yet.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /add registration/i }));
    expect(onAddRegistration).toHaveBeenCalledTimes(1);
  });

  it('offers registration management for a registered dog', () => {
    const onManageRegistrations = vi.fn();
    renderRail(base, {
      registrations: [{ organization: 'AKC', registration_number: 'SR123' }],
      onManageRegistrations,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Manage registrations' }));
    expect(onManageRegistrations).toHaveBeenCalledOnce();
  });

  // Deleting the last registration and closing the panel must not unmount the
  // control focus returns to, so the trigger is not gated on the row count.
  it('keeps registration management for a dog with no registrations', () => {
    renderRail(base, { registrations: [], onManageRegistrations: vi.fn() });
    expect(screen.getByRole('button', { name: 'Manage registrations' })).toHaveAttribute(
      'aria-haspopup',
      'dialog'
    );
  });

  // React Query keeps `data` across a failed refetch, and dog.registrations is
  // often already populated — a rendered registry must survive both.
  it('keeps showing rows when the query is failing or still loading', () => {
    const rows = [{ organization: 'AKC', registration_number: 'SR123' }];
    const { unmount } = renderRail(base, { registrations: rows, registrationsFailed: true });
    expect(screen.getByText('SR123')).toBeInTheDocument();
    expect(screen.queryByText('Couldn\u2019t load registrations.')).toBeNull();
    unmount();

    renderRail(base, { registrations: rows, registrationsLoading: true });
    expect(screen.getByText('SR123')).toBeInTheDocument();
    expect(screen.queryByText('Loading registrations…')).toBeNull();
  });

  // A failed read must not wear the empty state's clothes: this rail is the only
  // registration summary on the page.
  it('reports a failed registrations read instead of "No registrations yet"', () => {
    const onRetryRegistrations = vi.fn();
    renderRail(base, { registrations: [], registrationsFailed: true, onRetryRegistrations });

    expect(screen.getByText('Couldn\u2019t load registrations.')).toBeInTheDocument();
    expect(screen.queryByText('No registrations yet.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetryRegistrations).toHaveBeenCalledTimes(1);
  });

  // MYK9-1090: an empty offline device copy is unknown, not "none" (Codex).
  it('shows a quiet offline status, not "No registrations yet", when nothing is known offline', () => {
    renderRail(base, { registrationsOffline: true });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Offline. Registrations show when you reconnect.'
    );
    expect(screen.queryByText('No registrations yet.')).toBeNull();
    expect(screen.queryByText(/Couldn.t load registrations/)).toBeNull();
  });

  it('labels an offline copy that has rows', () => {
    renderRail(base, {
      registrationsOffline: true,
      registrations: [{ organization: 'AKC', registration_number: 'SW1' }],
    });
    expect(screen.getByText('SW1')).toBeInTheDocument();
    expect(screen.getByText('Offline copy. It may be out of date.')).toBeInTheDocument();
  });
});
