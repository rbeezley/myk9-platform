import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import Home from './Home';
import { BANNED_COPY } from '@/components/landing/lifecycle/__tests__/landingCopy';
const auth = vi.hoisted(() => ({ user: null as { id: string } | null }));
const fee = vi.hoisted(() => ({
  rates: { percent: 7, flatCents: 0, minCents: 0 } as {
    percent: number;
    flatCents: number;
    minCents: number;
  } | null,
}));
const read = vi.hoisted(() => ({ fees: vi.fn(), formLoaded: vi.fn() }));
vi.mock('@/hooks/queries/platformFeeRatesRead', () => ({
  readPlatformFeeRates: () => {
    read.fees();
    return Promise.resolve(fee.rates);
  },
}));
vi.mock('@/hooks/useAuthContext', () => ({ useAuthContext: () => ({ user: auth.user }) }));
vi.mock('@/features/show-today/ShowTodayBanner', () => ({
  ShowTodayBanner: () => <div data-testid="show-today-banner" />,
}));
vi.mock('@/components/landing/lifecycle/ClubOnboarding', () => ({
  ClubOnboarding: () => {
    read.formLoaded();
    return <section id="get-started" aria-label="Add your club form" />;
  },
}));

// The landing page loads the club form when its section nears the viewport (MYK9-2584), and never
// reads the fee rate (MYK9-2765): the fee read stays mocked so a stray read would show up.
// `viewport.near` is whether the observed sections are near it.
const viewport = vi.hoisted(() => ({ near: true }));
class FakeIntersectionObserver {
  constructor(private callback: IntersectionObserverCallback) {}
  observe() {
    if (viewport.near) {
      this.callback(
        [{ isIntersecting: true } as IntersectionObserverEntry],
        this as unknown as IntersectionObserver
      );
    }
  }
  unobserve() {}
  disconnect() {}
}
const linkTexts = (root: Element) =>
  Array.from(root.querySelectorAll('a')).map(a => a.textContent?.trim());

describe('Home', () => {
  const originalScrollIntoView = HTMLElement.prototype.scrollIntoView;
  beforeEach(() => {
    viewport.near = true;
    read.fees.mockClear();
    read.formLoaded.mockClear();
    vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver);
    vi.stubGlobal('scrollTo', vi.fn());
    HTMLElement.prototype.scrollIntoView = vi.fn();
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(cb => {
      cb(0);
      return 1;
    });
  });
  afterEach(() => {
    auth.user = null;
    fee.rates = { percent: 7, flatCents: 0, minCents: 0 };
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    HTMLElement.prototype.scrollIntoView = originalScrollIntoView;
    window.history.replaceState({}, '', '/');
  });

  it('leads with club onboarding and show search, then introduces the tour', () => {
    render(<Home />);
    const hero = screen.getByRole('region', { name: /from premium list/i });
    expect(within(hero).getByRole('link', { name: 'Create a free account' })).toHaveAttribute(
      'href',
      '/sign-up'
    );
    expect(
      hero.querySelector('.intro')!.textContent!.trim().split(/\s+/).length
    ).toBeLessThanOrEqual(20);
    expect(linkTexts(hero)).toEqual([
      'Add your club',
      'Find a show',
      'Create a free account',
      'Follow a trial from start to finish',
    ]);
    expect(hero.querySelector('.btn[href="#get-started"]')).toBeTruthy();
    expect(hero.querySelector('a[href="/shows"]')).toBeTruthy();
    expect(
      screen.getAllByRole('link').filter(a => a.getAttribute('href') === 'mailto:richard@myk9t.com')
    ).toHaveLength(2);
  });
  it('keeps the club action while hiding account offers on signed-in returns', () => {
    auth.user = { id: 'signed-in' };
    render(<Home />);
    expect(screen.queryByRole('link', { name: /sign in|create (a free )?account/i })).toBeNull();
    expect(
      within(screen.getByRole('banner')).getByRole('link', { name: 'Add your club' })
    ).toHaveAttribute('href', '#get-started');
  });
  it('lets readers jump directly to the checked-in badge', () => {
    render(<Home />);
    expect(screen.getByRole('heading', { name: /Set the date/ })).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Chapter 4 Check in' }));
    expect(screen.getByAltText('Ziva checked in')).toHaveAttribute(
      'src',
      '/landing/heartland/views/checked.webp'
    );
  });
  it('uses one label per intent across the whole page', () => {
    render(<Home />);
    const labels = screen.getAllByRole('link').map(a => a.textContent?.trim());
    for (const banned of ['Browse shows', 'Join the waitlist', 'Run your next trial'])
      expect(labels).not.toContain(banned);
  });

  it('renders no banned copy anywhere on the page', () => {
    const { container } = render(<Home />);
    for (const re of BANNED_COPY) expect(container.textContent ?? '').not.toMatch(re);
  });

  it('orders the page: trust bar, timeline, pricing, FAQ, then the close', () => {
    render(<Home />);
    const ids = ['facts', 'tour', 'pricing', 'faq', 'close'];
    const nodes = ids.map(id => document.getElementById(id));
    for (const [i, node] of nodes.entries()) expect(node, ids[i]).not.toBeNull();
    for (let i = 1; i < nodes.length; i += 1) {
      const follows =
        nodes[i - 1]!.compareDocumentPosition(nodes[i]!) & Node.DOCUMENT_POSITION_FOLLOWING;
      expect(follows, `${ids[i]} after ${ids[i - 1]}`).toBeTruthy();
    }
  });

  // MYK9-2765: the page names no rate, never reads it, and says nothing about check or cash.
  it('states a small service fee with no rate, no check or cash line, and no fee read', async () => {
    render(<Home />);
    // A fee read would go through a dynamic import, so let pending imports settle first.
    await new Promise(resolve => setTimeout(resolve, 50));
    const pricing = screen.getByRole('region', { name: 'Pricing' });
    expect(pricing).toHaveTextContent('A small service fee for online entries');
    expect(pricing).toHaveTextContent('Free for clubs');
    const faq = screen.getByRole('region', { name: 'FAQ' });
    expect(faq).toHaveTextContent('That fee includes card processing.');
    for (const section of [pricing, faq]) {
      expect(section.textContent).not.toMatch(/%|\$\s*\d/);
      expect(section.textContent).not.toMatch(/\b(check|cash)\b/i);
    }
    expect(document.body.textContent).not.toMatch(/\d\s*%/);
    expect(read.fees).not.toHaveBeenCalled();
  });

  it('links pricing to the one fee explanation and answers seven questions', () => {
    render(<Home />);
    const pricing = screen.getByRole('region', { name: 'Pricing' });
    expect(within(pricing).getByRole('link', { name: 'See current fees' })).toHaveAttribute(
      'href',
      '/fees'
    );
    const faq = screen.getByRole('region', { name: 'FAQ' });
    expect(faq.querySelectorAll('details > summary')).toHaveLength(7);
  });

  it('still scrolls /#get-started to the club form', async () => {
    viewport.near = false;
    window.history.replaceState({}, '', '/#get-started');
    render(<Home />);
    expect(HTMLElement.prototype.scrollIntoView).toHaveBeenCalled();
    expect(await screen.findByLabelText('Add your club form')).toBeInTheDocument();
  });

  // MYK9-2584: the form (and with it the database client) is not fetched for a guest who only
  // reads the page, but the #get-started target is in the page from the first render.
  it('keeps the #get-started target in the page and holds the form back until it nears the viewport', async () => {
    viewport.near = false;
    const { container } = render(<Home />);
    const target = container.querySelector('#get-started');
    expect(target).toBeInTheDocument();
    expect(screen.queryByLabelText('Add your club form')).toBeNull();
    expect(read.formLoaded).not.toHaveBeenCalled();
    expect(read.fees).not.toHaveBeenCalled();
  });

  it('loads the club form once its section is near the viewport', async () => {
    render(<Home />);
    expect(await screen.findByLabelText('Add your club form')).toBeInTheDocument();
    expect(read.formLoaded).toHaveBeenCalled();
  });

  it('keeps the rest of the page and offers a retry when the club form fails to load', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    read.formLoaded.mockImplementation(() => {
      throw new Error('Failed to fetch dynamically imported module');
    });
    const { container } = render(<Home />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The Add your club form did not load.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(container.querySelector('#get-started')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1 })).toBeInTheDocument();
    read.formLoaded.mockReset();
    consoleError.mockRestore();
  });

  // The banner lists a signed-in account's entries for today, so a guest's page never loads it.
  it('loads the show-today banner for a signed-in visitor only', async () => {
    const guest = render(<Home />);
    expect(screen.queryByTestId('show-today-banner')).toBeNull();
    guest.unmount();

    auth.user = { id: 'signed-in' };
    render(<Home />);
    expect(await screen.findByTestId('show-today-banner')).toBeInTheDocument();
  });

  it('ignores retired anchors without error', () => {
    window.history.replaceState({}, '', '/#closing');
    expect(() => render(<Home />)).not.toThrow();
  });
});
