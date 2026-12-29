/**
 * MYK9-2679: the offline premium preview Edit Show builds prints the entry moments in the show's
 * zone, read off its first trial as the server's generate-premium reads it.
 */
import { describe, expect, it, vi } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { ShowEditPremiumTab } from '../ShowEditPremiumTab';
import type { ShowEditFormData } from '../ShowEditPanel.types';
import { buildExperienceSnapshot } from '@/features/experience/experienceSnapshot';
import { buildEntryWindowFacts } from '@/features/premium/premiumEntryWindow';
import type { GeneratedPremium } from '@/types/premium-types';
import type { ShowTrial } from '@/types/show-types';

const editorProps = vi.hoisted(() => [] as Array<{ initialPremium?: unknown }>);

// The class judges read (MYK9-3721) is the main tab test's business.
vi.mock('@/hooks/queries/useShowTrials', () => ({
  useShowTrials: () => ({ data: [], isSuccess: true, isLoading: false }),
}));
vi.mock('@/hooks/queries/useShowClassRows', () => ({
  useShowClassRows: () => ({ data: [], isSuccess: true, isLoading: false }),
}));
vi.mock('@/features/premium/useReplicatedAccentColor', () => ({
  useReplicatedAccentColor: () => ({ accentColor: null, isLoading: false }),
}));
vi.mock('@/components/ui/tabs', () => import('../../../common/__tests__/mockTabs'));
vi.mock('@/features/premium/PremiumContentEditor', () => ({
  PremiumContentEditor: (props: { initialPremium?: unknown }) => {
    editorProps.push(props);
    return <div data-testid="premium-content-editor" />;
  },
}));
vi.mock('@/features/experience/usePublishedExperienceContent', () => ({
  usePublishedExperienceContent: () => ({ data: null, isLoading: false }),
}));
// Offline: no server facts, so the preview is the form-built draft.
vi.mock('@/features/premium/usePremiumFacts', () => ({
  usePremiumFacts: () => ({ data: undefined, isLoading: false }),
}));
vi.mock('@/hooks/queries/useShowOfficials', () => ({
  useShowOfficials: () => ({ data: undefined }),
}));

const snapshot = buildExperienceSnapshot({
  premium: {
    org: 'AKC',
    style: 'monogram',
    show: { startDate: '2026-11-07' },
    trials: [],
    narratives: { showHours: 'Doors at 7.', trialInformation: 'Bring water.' },
    supplemental: {
      vetClinic: null,
      accommodations: [],
      coverImageUrl: null,
      hospitalityNotes: null,
      awardsDescription: null,
      additionalNotes: null,
    },
  },
  premiumPath: 'show-1/artifact-1.pdf',
  premiumUrl: 'https://trusted.example/premium-published/show-1/artifact-1.pdf',
});

const trial = (id: string, date: string, timezone: string): ShowTrial => ({
  id,
  name: 'Trial',
  date,
  trialNumber: '1',
  status: 'scheduled',
  timezone,
});

const data: ShowEditFormData = {
  id: 'show-1',
  name: 'Fall Trial',
  status: 'draft',
  organization: 'AKC',
  clubId: 'c1',
  startDate: '2026-11-07',
  endDate: '2026-11-08',
  location: 'Expo Hall',
  entryOpenDate: '2026-10-01',
  entryOpenTime: '08:00',
  entryCloseDate: '2026-10-24',
  entryCloseTime: '17:00',
  preEntryFee: '30',
  dayOfShowFee: '35',
  assignedJudges: [],
  acceptCheckPayments: false,
  acceptCashPayments: false,
  style: 'monogram',
  experiencePublishedContent: snapshot,
  // The second day's trial is listed first: the zone is the first trial's by date.
  trials: [
    trial('t-2', '2026-11-08', 'America/New_York'),
    trial('t-1', '2026-11-07', 'America/Chicago'),
  ],
};

describe('the offline premium preview prints the show zone (MYK9-2679)', () => {
  it('a Chicago show previews its entry moments in Central time', () => {
    render(
      <ShowEditPremiumTab
        data={data}
        clubId="c1"
        showOrg="AKC"
        isActive
        isCurrent
        handleCheckboxChange={vi.fn(() => vi.fn())}
        handleValueChange={vi.fn(() => vi.fn())}
      />
    );

    const show = (editorProps.at(-1)?.initialPremium as GeneratedPremium).show;
    expect(show.entryWindowTimeZone).toBe('America/Chicago');
    expect(buildEntryWindowFacts(show).closes).toMatch(/5:00 PM Central$/);
  });
});
