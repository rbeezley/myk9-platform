import { render, screen, waitFor } from '@/test/utils/testUtils';
import { VolunteerOfferBar, showTakesVolunteerOffers } from '../VolunteerOfferBar';

const { rpc, useAuth } = vi.hoisted(() => ({
  rpc: vi.fn(),
  useAuth: vi.fn(),
}));

vi.mock('@/services/database/supabaseClient', () => ({ supabase: { rpc } }));
vi.mock('@/hooks/useAuth', () => ({ useAuth }));

const SHOW = 'show-1';

function signedInAs(status: string) {
  useAuth.mockReturnValue({ user: { id: 'u1', is_anonymous: false } });
  rpc.mockImplementation(async (name: string) => {
    if (name === 'volunteer_offer_status') return { data: status, error: null };
    return { data: true, error: null };
  });
}

describe('VolunteerOfferBar', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('signed out, leads to sign-in and back to this page', () => {
    useAuth.mockReturnValue({ user: null });
    render(<VolunteerOfferBar showId={SHOW} />, { initialRoute: '/shows/show-1?x=1' });
    const link = screen.getByRole('link', { name: /volunteer at this show/i });
    expect(link).toHaveAttribute(
      'href',
      `/sign-in?returnTo=${encodeURIComponent('/shows/show-1?x=1')}`
    );
    expect(rpc).not.toHaveBeenCalled();
  });

  it('treats an anonymous session as signed out', () => {
    useAuth.mockReturnValue({ user: { id: 'anon', is_anonymous: true } });
    render(<VolunteerOfferBar showId={SHOW} />);
    expect(screen.getByRole('link', { name: /volunteer at this show/i })).toBeInTheDocument();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('signed in, one tap offers for this show', async () => {
    signedInAs('none');
    const { user } = render(<VolunteerOfferBar showId={SHOW} />);
    await user.click(await screen.findByRole('button', { name: /volunteer at this show/i }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('offer_to_volunteer', { p_show_id: SHOW })
    );
  });

  it('after offering, the same place takes the offer back', async () => {
    signedInAs('offered');
    const { user } = render(<VolunteerOfferBar showId={SHOW} />);
    await user.click(await screen.findByRole('button', { name: /take back my offer/i }));
    await waitFor(() =>
      expect(rpc).toHaveBeenCalledWith('withdraw_volunteer_offer', { p_show_id: SHOW })
    );
  });

  it('a person the secretary added is told it is the secretary’s to change', async () => {
    signedInAs('listed');
    render(<VolunteerOfferBar showId={SHOW} />);
    expect(await screen.findByText(/on this show's volunteer list/i)).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('says the secretary has given a job when the database refuses the take-back', async () => {
    useAuth.mockReturnValue({ user: { id: 'u1', is_anonymous: false } });
    rpc.mockImplementation(async (name: string) => {
      if (name === 'volunteer_offer_status') return { data: 'offered', error: null };
      return { data: null, error: { hint: 'volunteer_offer_has_jobs', message: 'x' } };
    });
    const { user } = render(<VolunteerOfferBar showId={SHOW} />);
    await user.click(await screen.findByRole('button', { name: /take back my offer/i }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/already given you a job/i);
  });

  it('only shows that are not over take offers', () => {
    expect(showTakesVolunteerOffers('published')).toBe(true);
    expect(showTakesVolunteerOffers('upcoming')).toBe(true);
    expect(showTakesVolunteerOffers('in_progress')).toBe(true);
    expect(showTakesVolunteerOffers('completed')).toBe(false);
    expect(showTakesVolunteerOffers('draft')).toBe(false);
    expect(showTakesVolunteerOffers(undefined)).toBe(false);
  });
});
