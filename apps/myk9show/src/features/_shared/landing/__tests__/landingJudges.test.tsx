/**
 * MYK9-985 — the public landing listed no judges: `Trial.judge` is never assigned, so every
 * style fell back to "Judges to be announced" (Headline) or dropped the section (the rest).
 * These render the REAL page + REAL data hooks for all eight styles; only the get_show_judges
 * transport is stubbed, with the row shape the RPC returns to an anonymous visitor.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import type { ComponentType } from 'react';
import { render } from '@/test/utils/testUtils';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';
import { mockViewportWidth } from '@/test/utils/mockViewportWidth';

const mockRpc = vi.hoisted(() => vi.fn());

vi.mock('@/services/database/supabaseClient', async importOriginal => {
  const actual = await importOriginal<typeof import('@/services/database/supabaseClient')>();
  return {
    ...actual,
    supabase: {
      // MYK9-2045 / MYK9-2064: the club officers and committee reads are not this test's
      // subject; answer them with none.
      rpc: (name: string, ...rest: unknown[]) =>
        name === 'get_show_club_officers' || name === 'get_show_committee'
          ? Promise.resolve({ data: [], error: null })
          : mockRpc(name, ...rest),
    },
  };
});

const { BannerLandingPage } = await import('@/features/banner/landing/BannerLandingPage');
const { FieldGuideLandingPage } =
  await import('@/features/fieldGuide/landing/FieldGuideLandingPage');
const { GazetteLandingPage } = await import('@/features/gazette/landing/GazetteLandingPage');
const { HeadlineLandingPage } = await import('@/features/headline/landing/HeadlineLandingPage');
const { HeritageLandingPage } = await import('@/features/heritage/landing/HeritageLandingPage');
const { MagazineLandingPage } = await import('@/features/magazine/landing/MagazineLandingPage');
const { MonogramLandingPage } = await import('@/features/monogram/landing/MonogramLandingPage');
const { PosterLandingPage } = await import('@/features/poster/landing/PosterLandingPage');
const { CancelledClassIdsContext } = await import('@/features/_shared/landing/publicJudges');

interface PageProps {
  show: Show;
  trial: Trial;
  allTrials: Trial[];
}

const STYLES: Array<[string, ComponentType<PageProps>]> = [
  ['banner', BannerLandingPage],
  ['fieldGuide', FieldGuideLandingPage],
  ['gazette', GazetteLandingPage],
  ['headline', HeadlineLandingPage],
  ['heritage', HeritageLandingPage],
  ['magazine', MagazineLandingPage],
  ['monogram', MonogramLandingPage],
  ['poster', PosterLandingPage],
];

const show = {
  id: 'show-heartland',
  name: 'Heartland Scent Work Classic',
  organization: 'Heartland Dog Club',
} as Show;

function makeTrial(id: string, trialNumber: string, trialDate: string): Trial {
  return {
    id,
    showId: show.id,
    showName: show.name,
    trialDate,
    trialNumber,
    status: 'no-status',
  } as unknown as Trial;
}

const trial1 = makeTrial('trial-1', 'Trial 1', '2026-08-01');
const trial2 = makeTrial('trial-2', 'Trial 2', '2026-08-02');

function rpcRow(
  id: string,
  personId: string,
  first: string,
  last: string,
  trialId: string,
  status = 'confirmed'
) {
  return {
    assignment_id: id,
    person_id: personId,
    first_name: first,
    last_name: last,
    trial_id: trialId,
    class_id: `class-${id}`,
    status,
  };
}

describe.each(STYLES)('%s landing judges (MYK9-985)', (_style, Page) => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockViewportWidth(1280);
  });

  const renderPage = () => render(<Page show={show} trial={trial1} allTrials={[trial1, trial2]} />);

  it('does not name a judge whose only class is cancelled (MYK9-3493)', async () => {
    mockRpc.mockResolvedValue({
      data: [
        rpcRow('a-1', 'p-donovan', 'Pat', 'Donovan', 'trial-1'),
        rpcRow('a-2', 'p-ortiz', 'Lee', 'Ortiz', 'trial-2'),
      ],
      error: null,
    });

    const { container } = render(
      <CancelledClassIdsContext.Provider value={new Set(['class-a-2'])}>
        <Page show={show} trial={trial1} allTrials={[trial1, trial2]} />
      </CancelledClassIdsContext.Provider>
    );

    // textContent: a style may split a name across elements.
    await waitFor(() => expect(container.textContent).toMatch(/Donovan/i));
    expect(container.textContent).not.toMatch(/Ortiz/i);
  });

  it('lists each confirmed judge once, across trials, with no placeholder', async () => {
    mockRpc.mockResolvedValue({
      data: [
        rpcRow('a-1', 'p-donovan', 'Pat', 'Donovan', 'trial-1'),
        rpcRow('a-2', 'p-donovan', 'Pat', 'Donovan', 'trial-1'),
        rpcRow('a-3', 'p-donovan', 'Pat', 'Donovan', 'trial-2'),
        rpcRow('a-4', 'p-lee', 'Sam', 'Lee', 'trial-2'),
        rpcRow('a-5', 'p-invited', 'Ina', 'Invited', 'trial-2', 'invited'),
      ],
      error: null,
    });
    renderPage();

    await waitFor(() => expect(screen.getAllByText(/pat donovan/i).length).toBeGreaterThan(0));
    expect(mockRpc).toHaveBeenCalledWith('get_show_judges', { p_show_id: show.id });
    expect(screen.getAllByText(/sam lee/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/ina invited/i)).toBeNull();
    expect(screen.queryByText(/Judges to be announced/i)).toBeNull();
  });

  it('shows no judge names when the show has no assignments', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    renderPage();

    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(screen.queryByText(/pat donovan/i)).toBeNull();
  });

  it('shows neither names nor a placeholder while the judge read is loading', async () => {
    mockRpc.mockReturnValue(new Promise(() => undefined));
    renderPage();

    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(screen.queryByText(/pat donovan/i)).toBeNull();
    expect(screen.queryByText(/Judges to be announced/i)).toBeNull();
  });

  it('shows no placeholder when the judge read fails', async () => {
    mockRpc.mockResolvedValue({ data: null, error: { message: 'boom' } });
    renderPage();

    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    // Let the failed read settle into the error state before asserting its absence.
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(screen.queryByText(/Judges to be announced/i)).toBeNull();
  });
});

// MYK9-3431: class by class, the same answer the secretary's Details tab gives.
const classShow = {
  ...show,
  trials: [
    {
      id: 'trial-1',
      name: 'Trial 1',
      classes: [
        { id: 'class-a-1', element: 'Container', level: 'Novice' },
        { id: 'class-a-2', element: 'Container', level: 'Advanced' },
      ],
    },
    {
      id: 'trial-2',
      name: 'Trial 2',
      classes: [
        { id: 'class-b-1', element: 'Interior', level: 'Novice' },
        { id: 'class-b-2', element: 'Interior', level: 'Advanced' },
      ],
    },
  ],
} as unknown as Show;

describe.each(STYLES)('%s landing judges by class (MYK9-3431)', (_style, Page) => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockViewportWidth(1280);
    mockRpc.mockImplementation((name: string) =>
      Promise.resolve({
        data:
          name === 'get_show_judges'
            ? [
                rpcRow('a-1', 'p-donovan', 'Pat', 'Donovan', 'trial-1'),
                rpcRow('a-2', 'p-donovan', 'Pat', 'Donovan', 'trial-1'),
                rpcRow('b-1', 'p-lee', 'Sam', 'Lee', 'trial-2'),
              ]
            : [],
        error: null,
      })
    );
  });

  it('names a whole trial once, and says which class of another has nobody yet', async () => {
    render(<Page show={classShow} trial={trial1} allTrials={[trial1, trial2]} />);

    await waitFor(() =>
      expect(screen.getAllByTestId('offered-classes-judge').map(n => n.textContent)).toEqual([
        'Judge Pat Donovan, all classes',
        'Judge Sam Lee',
        'Judge to be announced',
      ])
    );
  });
});

describe('Headline with nobody assigned (MYK9-3874)', () => {
  beforeEach(() => {
    mockRpc.mockReset();
    mockViewportWidth(1280);
  });

  it('shows no judging panel once the read answers with none', async () => {
    mockRpc.mockResolvedValue({ data: [], error: null });
    const { container } = render(
      <HeadlineLandingPage show={classShow} trial={trial1} allTrials={[trial1, trial2]} />
    );
    // The class list says this only after the read has answered.
    await waitFor(() =>
      expect(screen.getAllByText('Judge to be announced').length).toBeGreaterThan(0)
    );
    expect(screen.queryByText(/Judges to be announced/i)).toBeNull();
    expect(container.querySelector('#judges')).toBeNull();
  });
});
