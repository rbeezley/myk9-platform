import { screen } from '@testing-library/react';
import { render } from '@/test/utils/testUtils';
import { describe, it, expect, vi } from 'vitest';
import { ShowPublicLanding } from '../ShowPublicLanding';
import type { Show } from '@/types/show-types';
import type { Trial } from '@/components/trials/types/trial.types';

// Stub the styled landing pages the registry maps to. We exercise the REAL
// getShowStyle + STYLED_LANDING_BY_STYLE so the null/default → Monogram fallback
// is genuinely covered; the stubs only echo the props they receive.
vi.mock('@/features/heritage/landing/HeritageLandingPage', () => ({
  HeritageLandingPage: ({ show }: { show: { style?: string | null } }) => (
    <div data-testid="heritage-landing" data-style={show?.style ?? 'null'}>
      heritage
    </div>
  ),
}));
vi.mock('@/features/banner/landing/BannerLandingPage', () => ({
  BannerLandingPage: ({ show }: { show: { style?: string | null } }) => (
    <div data-testid="banner-landing" data-style={show?.style ?? 'null'}>
      banner
    </div>
  ),
}));
vi.mock('@/features/monogram/landing/MonogramLandingPage', () => ({
  MonogramLandingPage: ({
    show,
    trial,
    allTrials,
    hasEntryClassInventory,
    entryPendingReason,
  }: {
    show: {
      style?: string | null;
      trials?: { id: string; registryId?: string | null; classes?: { element?: string }[] }[];
    };
    trial: { id?: string } | null;
    allTrials: { id: string }[];
    hasEntryClassInventory?: boolean | null;
    entryPendingReason?: string | undefined;
  }) => (
    <div
      data-testid="monogram-landing"
      data-style={show?.style ?? 'null'}
      data-trial={trial?.id ?? 'none'}
      data-all={allTrials.length}
      data-preview={show?.trials?.map(trial => trial.classes?.[0]?.element).join(',') ?? ''}
      data-registries={show?.trials?.map(trial => trial.registryId ?? '').join(',') ?? ''}
      data-inventory={String(hasEntryClassInventory)}
      data-entry-pending-reason={String(entryPendingReason)}
    >
      monogram
    </div>
  ),
}));

function makeShow(overrides: Partial<Show> = {}): Show {
  return { id: 'show-1', name: 'Test Show', onlineEntriesEnabled: true, ...overrides } as Show;
}

function makeTrial(id: string): Trial {
  return { id } as unknown as Trial;
}

describe('ShowPublicLanding', () => {
  it('renders the styled landing matching the show style', () => {
    render(
      <ShowPublicLanding
        show={makeShow({ style: 'heritage' })}
        landingTrials={[]}
        hasEntryClassInventory={null}
        entryPendingReason={undefined}
      />
    );
    expect(screen.getByTestId('heritage-landing')).toBeInTheDocument();
  });

  it('uses the complete offered-class preview catalog when the landing store is partial', () => {
    render(
      <ShowPublicLanding
        show={makeShow({ style: 'monogram' })}
        landingTrials={[makeTrial('cached'), makeTrial('uncached')]}
        offeredClasses={[
          {
            id: 'class-1',
            trialId: 'uncached',
            name: 'Exterior Novice',
            element: 'Exterior',
          } as never,
        ]}
        hasEntryClassInventory={true}
        entryPendingReason={undefined}
      />
    );
    expect(screen.getByTestId('monogram-landing')).toHaveAttribute('data-preview', ',Exterior');
  });

  // MYK9-3482: the class levels are ordered by the trial's registry, which the preview rebuild dropped.
  it('keeps each trial registry on the offered-class preview', () => {
    render(
      <ShowPublicLanding
        show={makeShow({ style: 'monogram' })}
        landingTrials={[{ ...makeTrial('t1'), registryId: 'UKC' }]}
        offeredClasses={[{ id: 'class-1', trialId: 't1', element: 'Vehicle' } as never]}
        hasEntryClassInventory={true}
        entryPendingReason={undefined}
      />
    );
    expect(screen.getByTestId('monogram-landing')).toHaveAttribute('data-registries', 'UKC');
  });

  it('renders a different styled landing for a different style', () => {
    render(
      <ShowPublicLanding
        show={makeShow({ style: 'banner' })}
        landingTrials={[]}
        hasEntryClassInventory={null}
        entryPendingReason={undefined}
      />
    );
    expect(screen.getByTestId('banner-landing')).toBeInTheDocument();
    expect(screen.queryByTestId('monogram-landing')).toBeNull();
  });

  it('falls back to the Monogram default for a null style', () => {
    render(
      <ShowPublicLanding
        show={makeShow({ style: null })}
        landingTrials={[]}
        hasEntryClassInventory={null}
        entryPendingReason={undefined}
      />
    );
    expect(screen.getByTestId('monogram-landing')).toBeInTheDocument();
  });

  it('falls back to the Monogram default for a "default" style', () => {
    render(
      <ShowPublicLanding
        show={makeShow({ style: 'default' })}
        landingTrials={[]}
        hasEntryClassInventory={null}
        entryPendingReason={undefined}
      />
    );
    expect(screen.getByTestId('monogram-landing')).toBeInTheDocument();
  });

  it('uses the published experience style over the show draft style', () => {
    render(
      <ShowPublicLanding
        show={makeShow({
          style: 'poster',
          experienceIsPublished: true,
          experiencePublishedStyle: 'heritage',
        })}
        landingTrials={[]}
        hasEntryClassInventory={null}
        entryPendingReason={undefined}
      />
    );
    const landing = screen.getByTestId('heritage-landing');
    expect(landing).toBeInTheDocument();
    // The show handed to the landing carries the published style, not 'poster'.
    expect(landing).toHaveAttribute('data-style', 'heritage');
  });

  it('passes the first landing trial, all trials, and inventory flag through', () => {
    render(
      <ShowPublicLanding
        show={makeShow({ style: null })}
        landingTrials={[makeTrial('t1'), makeTrial('t2')]}
        hasEntryClassInventory={true}
        entryPendingReason={undefined}
      />
    );
    const landing = screen.getByTestId('monogram-landing');
    expect(landing).toHaveAttribute('data-trial', 't1');
    expect(landing).toHaveAttribute('data-all', '2');
    expect(landing).toHaveAttribute('data-inventory', 'true');
  });

  /**
   * The not-yet-open signal has to REACH the variant, because that is where the
   * entry CTA is gated. The landings only ever checked `entryClosed`, so a show
   * opening months from now advertised "Enter This Show" and dead-ended the
   * visitor. Asserting on getEntryStatus alone would be vacuous -- that function
   * was already correct and untouched; the defect was that its answer never got
   * this far.
   */
  it.each(['not_yet_open', 'window_unknown'] as const)(
    'passes the %s reason through to the styled landing',
    reason => {
      render(
        <ShowPublicLanding
          show={makeShow({ style: null })}
          landingTrials={[makeTrial('t1')]}
          hasEntryClassInventory={true}
          entryPendingReason={reason}
        />
      );
      expect(screen.getByTestId('monogram-landing')).toHaveAttribute(
        'data-entry-pending-reason',
        reason
      );
    }
  );

  it('passes no reason through unchanged when entries are not pending', () => {
    render(
      <ShowPublicLanding
        show={makeShow({ style: null })}
        landingTrials={[makeTrial('t1')]}
        hasEntryClassInventory={true}
        entryPendingReason={undefined}
      />
    );
    expect(screen.getByTestId('monogram-landing')).toHaveAttribute(
      'data-entry-pending-reason',
      'undefined'
    );
  });

  it('reports an unknown online-entry setting as its own reason, keeping the CTA withheld', () => {
    render(
      <ShowPublicLanding
        show={makeShow({ style: null, onlineEntriesEnabled: undefined })}
        landingTrials={[makeTrial('t1')]}
        hasEntryClassInventory={true}
        entryPendingReason={undefined}
      />
    );
    expect(screen.getByTestId('monogram-landing')).toHaveAttribute(
      'data-entry-pending-reason',
      'online_setting_unknown'
    );
  });

  it('keeps not_yet_open when the online-entry setting is also unknown', () => {
    render(
      <ShowPublicLanding
        show={makeShow({ style: null, onlineEntriesEnabled: undefined })}
        landingTrials={[makeTrial('t1')]}
        hasEntryClassInventory={true}
        entryPendingReason="not_yet_open"
      />
    );
    expect(screen.getByTestId('monogram-landing')).toHaveAttribute(
      'data-entry-pending-reason',
      'not_yet_open'
    );
  });

  it('passes a null trial when there are no landing trials', () => {
    render(
      <ShowPublicLanding
        show={makeShow({ style: null })}
        landingTrials={[]}
        hasEntryClassInventory={null}
        entryPendingReason={undefined}
      />
    );
    expect(screen.getByTestId('monogram-landing')).toHaveAttribute('data-trial', 'none');
  });
});
