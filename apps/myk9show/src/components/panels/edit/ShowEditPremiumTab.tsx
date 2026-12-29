import { useCallback, useMemo } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { isLivePremiumTrial } from '@myk9/core';
import { useShowOfficials } from '@/hooks/queries/useShowOfficials';
import { useReplicatedAccentColor } from '@/features/premium/useReplicatedAccentColor';
import { applyOfficialsToPremium } from '@/features/premium/premiumOfficials';
import { FileText, Palette } from 'lucide-react';
import { Alert, AlertDescription } from '@/components/ui/alert';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { OwnPremiumSwitch } from './OwnPremiumSwitch';
import { PanelSection } from './sections/PanelSections';
import { draftTrialJudges, useClassJudges } from './useClassJudges';
import { usePublishedExperienceContent } from '@/features/experience/usePublishedExperienceContent';
import { PremiumContentEditor } from '@/features/premium/PremiumContentEditor';
import { ShowStyleControl } from '@/features/premium/stylePicker/ShowStyleControl';
import { useShowStyle } from '@/features/premium/stylePicker/useShowStyle';
import type { ShowExperienceSnapshot } from '@/features/experience/experienceSnapshot';
import { type GeneratedPremium, type PremiumStyle } from '@/types/premium-types';
import { normalizeEntryLimit } from '@/features/premium/premiumEntryLimit';
import { getEntryWindowTimezone } from '@/utils/entryWindowDate';
import { usePremiumFacts } from '@/features/premium/usePremiumFacts';
import { usePremiumDraftCache } from '@/features/premium/premiumDraftCache';
import { hasUnsavedNarrativeInputs } from '@/features/premium/premiumNarrativeInputs';
import { applyEditorCopyToPremium } from '@/features/premium/premiumEditorCopy';
import {
  PREMIUM_JUDGE_AFFILIATIONS_KEY,
  type ShowJudgeAffiliation,
} from '@/services/database/judges/judgeAffiliations';
import type { ShowEditFormData } from './ShowEditPanel.types';
import { ShowAscaFactsCard } from './ShowAscaFactsCard';
import { ShowEditVenueDetailsCard } from './ShowEditVenueDetailsCard';
import { ascaFactsFromForm } from './ShowEditPanel.helpers';
import { publicVenueLines } from '../../../../../../supabase/functions/_shared/showPublicFacts.ts';

interface ShowEditPremiumTabProps {
  data: ShowEditFormData;
  clubId: string;
  showOrg: 'AKC' | 'UKC' | 'ASCA' | null;
  /** The organization saved on the show; the generator reads it, not the unsaved form value. */
  savedOrganization?: string | undefined;
  /** The show as saved, to tell whether a narrative input has unsaved changes (MYK9-2280). */
  savedFormData?: ShowEditFormData | undefined;
  isActive: boolean;
  /** Whether it is the section she is looking at; an unedited premium only counts then. */
  isCurrent: boolean;
  handleCheckboxChange: (field: keyof ShowEditFormData) => (checked: boolean) => void;
  handleValueChange: <K extends keyof ShowEditFormData>(
    field: K
  ) => (value: ShowEditFormData[K]) => void;
  /** Told when a Regenerate starts and settles, so the panel can hold Save (MYK9-2144). */
  onPremiumPendingChange?: (pending: boolean) => void;
  /** Told whether the premium narratives or details were edited since they loaded (MYK9-2201). */
  onPremiumEditedChange?: (edited: boolean) => void;
}

export function ShowEditPremiumTab({
  data,
  clubId,
  showOrg,
  savedOrganization,
  savedFormData,
  isActive,
  isCurrent,
  handleCheckboxChange,
  handleValueChange,
  onPremiumPendingChange,
  onPremiumEditedChange,
}: ShowEditPremiumTabProps) {
  const hasShowId = typeof data.id === 'string' && data.id.length > 0;
  const showId = hasShowId ? (data.id as string) : undefined;
  // The style is not a field of this form: it is saved on its own, so it is read from the show.
  const style = useShowStyle(showId) ?? 'monogram';
  const { data: fetchedPublishedContent, isLoading: publishedContentLoading } =
    usePublishedExperienceContent(hasShowId ? (data.id as string) : undefined);
  const publishedContent = data.experiencePublishedContent ?? fetchedPublishedContent ?? null;
  const handleGeneratedPremiumChange = useCallback(
    (premium: ShowEditFormData['generatedPremium']) => {
      handleValueChange('generatedPremium')(premium);
    },
    [handleValueChange]
  );
  const handleInkSaverChange = useCallback(
    (inkSaver: boolean) => {
      handleValueChange('inkSaver')(inkSaver);
    },
    [handleValueChange]
  );
  const draftCache = usePremiumDraftCache();
  // The preview lists the same secretary and chair the published premium will (MYK9-2053).
  const { data: officials } = useShowOfficials(showId);
  const queryClient = useQueryClient();
  // MYK9-3403: the offline draft prints the replicated accent color; the form has none.
  const accent = useReplicatedAccentColor(showId, clubId);
  // MYK9-2244: online, the preview's facts are the server's (the same ones Save & Publish uses),
  // with only the editor's own copy and style laid over them. Offline or on failure the form-built
  // draft stands. The editor takes its first premium once, so nothing is handed over until the
  // facts call settles.
  const hasPublishedContent = publishedContent !== null;
  const { data: serverFacts, isLoading: factsLoading } = usePremiumFacts(
    showId,
    // Asked again each time she comes back, so a fact changed elsewhere on the page is not stale.
    isActive && isCurrent && Boolean(showOrg) && hasPublishedContent
  );
  // MYK9-2216: changing the organization invalidates the stored premium. Until the change is saved
  // and the premium regenerated, no premium text is carried over, so old-organization narratives
  // are never shown or published under the new organization.
  const organizationChanged = Boolean(
    showOrg && savedOrganization && savedOrganization !== showOrg
  );
  // MYK9-3721: the device's draft names class judges the show's list has not caught up with.
  const {
    classes: judgedClasses,
    judges: classJudges,
    loading: classesLoading,
  } = useClassJudges(
    hasShowId && publishedContent && !factsLoading && !serverFacts ? data.id : undefined
  );
  // One flag for every read the editor's first premium is built from, so no gate misses one.
  const draftInputsLoading = factsLoading || accent.isLoading || classesLoading;
  const initialPremium = useMemo(() => {
    if (draftInputsLoading || organizationChanged) return undefined;
    if (serverFacts && publishedContent && serverFacts.org === showOrg) {
      // templateId null: a published show's cover edits never write to the club's shared template.
      return {
        ...applyEditorCopyToPremium(serverFacts, {
          style,
          // MYK9-2216: a snapshot built for another organization carries nothing over.
          supplemental:
            publishedContent.org === showOrg
              ? publishedContent.supplemental
              : serverFacts.supplemental,
          // The server's narratives already keep a non-blank published edit and fill a blank or
          // legacy-placeholder section, and drop text built for another organization (MYK9-2216);
          // the local snapshot is only the offline fallback below.
          narratives: serverFacts.narratives,
        }),
        templateId: null,
      };
    }
    // MYK9-2292: the device's judge roster carries no affiliation (it lives on the person record,
    // which is not replicated). Use the last checklist read when this device has one; a judge it
    // does not name prints no affiliation rather than a guessed one.
    const cachedAffiliations = showId
      ? queryClient.getQueryData<ShowJudgeAffiliation[]>([PREMIUM_JUDGE_AFFILIATIONS_KEY, showId])
      : undefined;
    const draft = buildLocalPremiumDraft(
      { ...data, style },
      { classes: judgedClasses, judges: classJudges },
      showOrg,
      publishedContent,
      new Map((cachedAffiliations ?? []).map(judge => [judge.id, judge.affiliation])),
      accent.accentColor
    );
    return draft && officials ? applyOfficialsToPremium(draft, officials) : draft;
  }, [
    data,
    style,
    publishedContent,
    showOrg,
    officials,
    serverFacts,
    draftInputsLoading,
    organizationChanged,
    showId,
    queryClient,
    accent.accentColor,
    judgedClasses,
    classJudges,
  ]);

  // generate-premium reads the SAVED organization, so Regenerate waits for the save.
  const regenerateBlockedReason = organizationChanged
    ? `The organization changed. Save the show, then regenerate the premium for ${showOrg} before publishing.`
    : undefined;

  return (
    // Tall before it loads, so scrolling can always bring it up to become current.
    <PanelSection section="premium" aria-label="Premium" className="min-h-[80vh]">
      {/* Mounted when first reached: it reads the show and builds the premium. */}
      {!isActive ? null : (
        <>
          {showId && <OwnPremiumSwitch showId={showId} />}

          <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <Palette className="h-5 w-5" />
                Premium style
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                Sets the look and feel for the premium list, landing page, entry form, and
                confirmation email.
              </p>
            </CardHeader>
            <CardContent>
              {/* Saves at once: the style is not part of this form's own save. */}
              {showId ? (
                <ShowStyleControl showId={showId} />
              ) : (
                <Alert>
                  <AlertDescription>
                    Save the show first to choose a presentation style.
                  </AlertDescription>
                </Alert>
              )}
              <label className="mt-4 flex items-start gap-3 rounded-md border p-3 cursor-pointer">
                <Checkbox
                  aria-label="Generate exhibitor documents on save"
                  checked={Boolean(data.publishExperience)}
                  onCheckedChange={checked =>
                    handleCheckboxChange('publishExperience')(Boolean(checked))
                  }
                />
                <span>
                  <span className="block text-sm font-medium">
                    Generate exhibitor documents on save
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    When you save, publish the premium list, landing page, entry form, and
                    confirmation email from this Experience configuration.
                  </span>
                </span>
              </label>
            </CardContent>
          </Card>

          {clubId && <ShowEditVenueDetailsCard clubId={clubId} />}

          {showOrg === 'ASCA' && (
            <ShowAscaFactsCard data={data} handleValueChange={handleValueChange} />
          )}

          <Card className="transition-all duration-200 hover:shadow-md hover:shadow-primary/5">
            <CardHeader>
              <CardTitle className="flex items-center gap-2">
                <FileText className="h-5 w-5" />
                Shared Show Content
              </CardTitle>
              <p className="text-sm text-muted-foreground">
                Review generated narratives and supplemental details used across the premium list,
                landing page, entry form, and confirmation email.
              </p>
            </CardHeader>
            <CardContent>
              {hasShowId ? (
                <PremiumContentEditor
                  showId={data.id as string}
                  clubId={clubId}
                  showOrg={showOrg}
                  {...(regenerateBlockedReason ? { regenerateBlockedReason } : {})}
                  unsavedShowInputs={hasUnsavedNarrativeInputs(savedFormData, data)}
                  style={style}
                  onScreen={isCurrent}
                  keepInForm={Boolean(data.publishExperience)}
                  {...(initialPremium ? { initialPremium } : {})}
                  deferGeneration={
                    draftInputsLoading ||
                    (hasShowId && !data.experiencePublishedContent && publishedContentLoading)
                  }
                  onPremiumChange={handleGeneratedPremiumChange}
                  onInkSaverChange={handleInkSaverChange}
                  {...(draftCache ? { draftCache } : {})}
                  {...(onPremiumEditedChange ? { onEditedChange: onPremiumEditedChange } : {})}
                  {...(onPremiumPendingChange ? { onPendingChange: onPremiumPendingChange } : {})}
                />
              ) : (
                <Alert>
                  <AlertDescription>
                    Save the show first to generate experience content.
                  </AlertDescription>
                </Alert>
              )}
            </CardContent>
          </Card>
        </>
      )}
    </PanelSection>
  );
}

function currencyToNumber(value: string): number {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function buildLocalPremiumDraft(
  data: ShowEditFormData & { style: PremiumStyle },
  classRead: Pick<ReturnType<typeof useClassJudges>, 'classes' | 'judges'>,
  showOrg: 'AKC' | 'UKC' | 'ASCA' | null,
  publishedContent: ShowExperienceSnapshot | null,
  affiliationByJudgeId: ReadonlyMap<string, string | null>,
  accentColor: string | null
): GeneratedPremium | undefined {
  // MYK9-2216: a snapshot built for another organization, or published before snapshots recorded
  // it, is not reused offline; the editor generates fresh text instead.
  if (!showOrg || !publishedContent || publishedContent.org !== showOrg) return undefined;

  // MYK9-2044: a cancelled trial is not printed, so the recording fee derived from this schedule
  // does not price it either.
  const liveTrials = (data.trials ?? []).filter(trial =>
    isLivePremiumTrial({ status: trial.status ?? null, deleted_at: trial.deletedAt ?? null })
  );

  const asca = ascaFactsFromForm(data);
  const liveTrialIds = new Set(liveTrials.map(trial => String(trial.id)));

  return {
    org: showOrg,
    style: data.style,
    templateId: null,
    show: {
      name: data.name,
      startDate: data.startDate,
      endDate: data.endDate,
      // MYK9-2635: the venue line by the shared rule; null when none, as the server sends it.
      venue:
        publicVenueLines({
          location: data.location,
          venue_name: data.savedVenue?.venueName,
          address: data.savedVenue?.address,
          city: data.savedVenue?.city,
          state: data.savedVenue?.state,
          zip_code: data.savedVenue?.zipCode,
        }).join(', ') || null,
      entryOpenDate: data.entryOpenDate || null,
      entryCloseDate: data.entryCloseDate || null,
      entryOpenTime: data.entryOpenTime || null,
      entryCloseTime: data.entryCloseTime || null,
      // MYK9-2679: the zone the times print in, the first trial's (getTrialTimezone), as the server.
      entryWindowTimeZone: getEntryWindowTimezone(data.trials),
      preEntryFee: currencyToNumber(data.preEntryFee),
      dayOfFee: currencyToNumber(data.dayOfShowFee),
      acceptChecks: Boolean(data.acceptCheckPayments),
      acceptCash: Boolean(data.acceptCashPayments),
      // MYK9-3722: the offline draft states the junior fee the form holds.
      juniorHandlerFee: currencyToNumber(data.juniorHandlerFee ?? ''),
      maxTotalEntries: normalizeEntryLimit(data.maxTotalEntries),
      // MYK9-2290: the form's unsaved ASCA facts, so the offline draft prints what is typed.
      ascaSanctionStatus: asca.ascaSanctionStatus ?? null,
      scentsByLevel: asca.scentsByLevel ?? null,
      spectatorsPolicy: asca.spectatorsPolicy ?? null,
      photographerContact: asca.photographerContact ?? null,
    },
    club: {
      name: data.clubName ?? '',
      logoUrl: data.logoUrl || null,
      accentColor,
    },
    secretary: {
      name: null,
      email: null,
      phone: null,
      mailingAddress: null,
    },
    officials: {
      chairman: null,
    },
    trials: liveTrials.map(trial => ({
      name: trial.name,
      date: trial.date,
      startTime: null,
      eventNumber: trial.eventNumber ?? null,
      type: trial.trialType ?? '',
      judges: draftTrialJudges(
        data.assignedJudges ?? [],
        classRead.judges,
        String(trial.id),
        liveTrialIds
      ).map(judge => ({
        name: judge.judgeName,
        residence: judge.residence ?? null,
        affiliation: affiliationByJudgeId.get(judge.judgeId) ?? null,
        classes: judge.classLabels ?? [],
      })),
      // MYK9-3721: from the rows the judges' labels come from, so the two always match.
      classes:
        classRead.classes
          ?.filter(cls => cls.trialId === String(trial.id) && !cls.cancelled)
          .map(({ element, level, section, name }) => ({ element, level, section, name })) ??
        (trial.classes ?? []).map(cls => ({
          element: cls.element ?? '',
          level: cls.level ?? '',
          section: null,
        })),
    })),
    supplemental: publishedContent.supplemental,
    narratives: publishedContent.narratives,
  };
}
