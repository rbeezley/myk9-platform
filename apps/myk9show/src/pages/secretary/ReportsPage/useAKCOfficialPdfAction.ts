import { useCallback, useMemo, useState } from 'react';
import { toast } from 'sonner';
import { getTrialRegistry } from '@/features/registries';
import { useEntryFormData } from '@/hooks/queries/useEntryFormData';
import { dogsWithLiveEntries, isActiveGridEntry } from '@/lib/reports/entryFormUtils';
import type { ReportProps } from '@/lib/reports/types';
import type { OfficialPdfAction } from './ReportControlsBar';
import { reportOfficialPdfDownloadFailed } from './officialPdfDownloadError';
import { downloadPdfBytes } from '@/features/organization-forms/downloadPdf';
import {
  buildAKCScentWorkCertificationPageFilename,
  buildAKCScentWorkCertificationPagePdfBytes,
} from '@/features/organization-forms/akcScentWorkCertificationPage';
import {
  buildAKCScentWorkEntryFormFilename,
  buildAKCScentWorkEntryFormPacketFilename,
  buildAKCScentWorkEntryFormPacketPdfBytes,
  buildAKCScentWorkEntryFormValues,
} from '@/features/organization-forms/akcScentWorkEntryForm';
import {
  buildAKCScentWorkScoreSheetFilename,
  buildAKCScentWorkScoreSheetPdfBytes,
} from '@/features/organization-forms/akcScentWorkScoreSheet';
import {
  buildAKCScentWorkTransferFormFilename,
  buildAKCScentWorkTransferFormValues,
} from '@/features/organization-forms/akcScentWorkTransferForm';
import {
  getOrganizationFormTemplate,
  getOrganizationFormTemplateUrl,
} from '@/features/organization-forms/organizationFormTemplates';
import { AKC_SCENT_WORK_ENTRY_FORM_REQUIRED_FIELDS } from '@/features/organization-forms/akcScentWorkEntryFormFields';
import { AKC_SCENT_WORK_TRANSFER_FORM_REQUIRED_FIELDS } from '@/features/organization-forms/akcScentWorkTransferFormFields';
import { findMissingPdfRequiredFieldLabels } from '@/features/organization-forms/pdfFormCompleteness';
import {
  buildOfficialPdfFilename,
  getOfficialPdfMissingFieldLabels,
  getOfficialPdfReportConfig,
  officialPdfCopies,
} from '@/features/organization-forms/officialPdfReports';
import {
  ENTRIES_NOT_SYNCED_MESSAGE,
  lacksSyncedEntries,
} from '@/features/organization-forms/syncedEntriesGate';
import {
  buildUKCNoseworkChangeEntryFormFilename,
  buildUKCNoseworkChangeEntryFormValues,
} from '@/features/organization-forms/ukcNoseworkChangeEntryForm';
import { UKC_NOSEWORK_CHANGE_ENTRY_FORM_REQUIRED_FIELDS } from '@/features/organization-forms/ukcNoseworkChangeEntryFormFields';
import {
  buildUKCNoseworkEntryFormFilename,
  buildUKCNoseworkEntryFormPacketFilename,
  buildUKCNoseworkEntryFormPacketPdfBytes,
  buildUKCNoseworkEntryFormPdfBytes,
  buildUKCNoseworkEntryFormValues,
} from '@/features/organization-forms/ukcNoseworkEntryForm';
import { UKC_NOSEWORK_ENTRY_FORM_REQUIRED_FIELDS } from '@/features/organization-forms/ukcNoseworkEntryFormFields';

interface UseAKCOfficialPdfActionInput {
  reportType: string;
  showId: string | undefined;
  showName: string | null | undefined;
  currentShowName: string | null | undefined;
  /**
   * True only when the trials/classes/entries backing this PDF are all present
   * and current. Replaces the old `isLoading || isError` pair, which left two
   * states uncovered -- a PAUSED query (offline: not loading, not erroring, no
   * data) and PLACEHOLDER data from the previously selected trial. Both used to
   * produce a downloadable registry PDF built from the wrong roster, announced
   * with a success toast.
   */
  isDataReady: boolean;
  hasShow: boolean;
  trialId: string;
  classId: string;
  dogId: string;
  officialPdfProps: ReportProps | null;
  officialClassPdfProps: ReportProps | null;
  /**
   * True while `useUKCTrialReportContext` is still fetching the Trial Report's
   * city/state/club/officials data. Without this, a secretary could download
   * the UKC Trial Report the instant a trial is selected and get a PDF with
   * those fields blank even though the records exist (MYK9-828).
   */
  ukcTrialReportContextLoading: boolean;
  /** MYK9-1386: the AKC Trial Chair's / Secretary's officials read has not settled yet. */
  officialsLoading?: boolean;
}

function isAKCRegistry(props: ReportProps | null | undefined): boolean {
  return props?.trial ? getTrialRegistry(props.trial).id === 'AKC' : false;
}

function isUKCRegistry(props: ReportProps | null | undefined): boolean {
  return props?.trial ? getTrialRegistry(props.trial).id === 'UKC' : false;
}

/**
 * Why a disabled control no longer speaks in imperatives. "Select trial for
 * official PDF" is an instruction printed on a button that cannot be pressed,
 * so it reads as a broken control rather than an unmet precondition. The button
 * now always names the action it performs, and the requirement is said once,
 * underneath, in a sentence.
 */
const NEEDS_TRIAL = 'Pick a trial above to enable this.';
const NEEDS_CLASS = 'Pick a trial and a class above to enable this.';
const NEEDS_DOG_AND_CLASS = 'Pick a trial, a class, and a dog above to enable this.';
const SECRETARY_UNREAD = 'The show Secretary could not be read. Restart the app to try again.';
const SECRETARY_OFFLINE = 'You are offline. Reconnect to read the show Secretary.';
/** MYK9-3317: a form filled from entries has nothing to fill when the selection has none. */
const NEEDS_ENTRIES = 'This form fills in from entries, and nobody has entered this selection yet.';
/** Entries exist, but none is a dog this form lists (withdrawn, moved or held). */
const ALL_MOVED_ENTRIES =
  'None of the dogs in this selection go on this form, so there is nothing to fill in.';

export function useAKCOfficialPdfAction({
  reportType,
  showId,
  showName,
  currentShowName,
  isDataReady,
  hasShow,
  trialId,
  classId,
  dogId,
  officialPdfProps,
  officialClassPdfProps,
  ukcTrialReportContextLoading,
  officialsLoading,
}: UseAKCOfficialPdfActionInput): OfficialPdfAction | undefined {
  const [isDownloadingOfficialPdf, setIsDownloadingOfficialPdf] = useState(false);
  const isAKCEntryFormReport = reportType === 'akc-scent-work-entry-form';
  const isAKCTransferFormReport = reportType === 'akc-scent-work-transfer-form';
  const isAKCScoreSheetReport = reportType === 'scoresheet';
  const isAKCCertificationPageReport = reportType === 'judges-certification';
  const isUKCEntryFormReport = reportType === 'ukc-nosework-entry-form';
  const isUKCChangeEntryFormReport = reportType === 'ukc-nosework-change-entry-form';

  const entryFormData = useEntryFormData({
    showId: showId ?? '',
    trialId: trialId === 'all' ? undefined : trialId,
    dogId: dogId === 'all' ? undefined : dogId,
    preferredRegistrationOrganization:
      isUKCEntryFormReport || isUKCChangeEntryFormReport ? 'UKC' : 'AKC',
    // The one form here that prints the Secretary: its download, reason and warnings follow the read.
    withSecretary: isAKCTransferFormReport,
    enabled:
      isAKCEntryFormReport ||
      isAKCTransferFormReport ||
      isUKCEntryFormReport ||
      isUKCChangeEntryFormReport,
  });

  const officialPdfConfig = useMemo(
    () => getOfficialPdfReportConfig(reportType, officialPdfProps),
    [officialPdfProps, reportType]
  );
  const officialPdfMissingFieldLabels = useMemo(() => {
    // MYK9-1386: officials still loading are not missing; the button is disabled meanwhile.
    if (!officialPdfProps || officialsLoading === true) return [];
    return getOfficialPdfMissingFieldLabels(reportType, officialPdfProps);
  }, [officialPdfProps, reportType, officialsLoading]);

  const akcFormDogs = useMemo(() => dogsWithLiveEntries(entryFormData.dogs), [entryFormData.dogs]);
  const officialEntryPdfDog =
    isAKCEntryFormReport && dogId !== 'all' ? (akcFormDogs[0] ?? null) : null;
  const officialEntryPdfValues = useMemo(() => {
    if (!officialEntryPdfDog) return null;
    return buildAKCScentWorkEntryFormValues({
      dog: officialEntryPdfDog,
      trials: entryFormData.trials,
    });
  }, [entryFormData.trials, officialEntryPdfDog]);
  const officialEntryPdfMissingFieldLabels = useMemo(() => {
    if (!isAKCEntryFormReport) return [];

    const values =
      dogId === 'all'
        ? akcFormDogs.map(dog =>
            buildAKCScentWorkEntryFormValues({
              dog,
              trials: entryFormData.trials,
            })
          )
        : officialEntryPdfValues
          ? [officialEntryPdfValues]
          : [];

    const labels = new Set<string>();
    for (const value of values) {
      for (const label of findMissingPdfRequiredFieldLabels(
        AKC_SCENT_WORK_ENTRY_FORM_REQUIRED_FIELDS,
        value
      )) {
        labels.add(label);
      }
    }

    return [...labels];
  }, [dogId, akcFormDogs, entryFormData.trials, isAKCEntryFormReport, officialEntryPdfValues]);

  const officialTransferPdfDog =
    isAKCTransferFormReport && dogId !== 'all' ? (akcFormDogs[0] ?? null) : null;
  const officialTransferPdfEntry = useMemo(() => {
    if (!officialTransferPdfDog || classId === 'all') return null;
    return (
      officialTransferPdfDog.entries.find(
        entry => entry.classId === classId && isActiveGridEntry(entry)
      ) ?? null
    );
  }, [classId, officialTransferPdfDog]);
  const officialTransferPdfValues = useMemo(() => {
    if (!officialTransferPdfDog || !officialTransferPdfEntry || !officialClassPdfProps) {
      return null;
    }

    return buildAKCScentWorkTransferFormValues({
      dog: officialTransferPdfDog,
      entry: officialTransferPdfEntry,
      props: officialClassPdfProps,
      secretary: entryFormData.secretary,
    });
  }, [
    entryFormData.secretary,
    officialClassPdfProps,
    officialTransferPdfDog,
    officialTransferPdfEntry,
  ]);
  const officialTransferPdfMissingFieldLabels = useMemo(() => {
    // MYK9-3572: a Secretary still unread is not missing; the button is off meanwhile.
    if (!isAKCTransferFormReport || !officialTransferPdfValues || entryFormData.secretaryUnread) {
      return [];
    }
    return findMissingPdfRequiredFieldLabels(
      AKC_SCENT_WORK_TRANSFER_FORM_REQUIRED_FIELDS,
      officialTransferPdfValues
    );
  }, [entryFormData.secretaryUnread, isAKCTransferFormReport, officialTransferPdfValues]);

  const officialUKCEntryPdfDog =
    isUKCEntryFormReport && dogId !== 'all' ? (entryFormData.dogs[0] ?? null) : null;
  const officialUKCEntryPdfValues = useMemo(() => {
    if (!officialUKCEntryPdfDog) return null;
    return buildUKCNoseworkEntryFormValues(officialUKCEntryPdfDog);
  }, [officialUKCEntryPdfDog]);
  const officialUKCEntryPdfMissingFieldLabels = useMemo(() => {
    if (!isUKCEntryFormReport) return [];

    const values =
      dogId === 'all'
        ? entryFormData.dogs.map(dog => buildUKCNoseworkEntryFormValues(dog))
        : officialUKCEntryPdfValues
          ? [officialUKCEntryPdfValues]
          : [];

    const labels = new Set<string>();
    for (const value of values) {
      for (const label of findMissingPdfRequiredFieldLabels(
        UKC_NOSEWORK_ENTRY_FORM_REQUIRED_FIELDS,
        value
      )) {
        labels.add(label);
      }
    }

    return [...labels];
  }, [dogId, entryFormData.dogs, isUKCEntryFormReport, officialUKCEntryPdfValues]);

  const officialUKCChangeEntryPdfDog =
    isUKCChangeEntryFormReport && dogId !== 'all' ? (entryFormData.dogs[0] ?? null) : null;
  const officialUKCChangeEntryPdfEntry = useMemo(() => {
    if (!officialUKCChangeEntryPdfDog || classId === 'all') return null;
    return officialUKCChangeEntryPdfDog.entries.find(entry => entry.classId === classId) ?? null;
  }, [classId, officialUKCChangeEntryPdfDog]);
  const officialUKCChangeEntryPdfValues = useMemo(() => {
    if (
      !officialUKCChangeEntryPdfDog ||
      !officialUKCChangeEntryPdfEntry ||
      !officialClassPdfProps
    ) {
      return null;
    }

    return buildUKCNoseworkChangeEntryFormValues({
      dog: officialUKCChangeEntryPdfDog,
      entry: officialUKCChangeEntryPdfEntry,
      props: officialClassPdfProps,
    });
  }, [officialClassPdfProps, officialUKCChangeEntryPdfDog, officialUKCChangeEntryPdfEntry]);
  const officialUKCChangeEntryPdfMissingFieldLabels = useMemo(() => {
    if (!isUKCChangeEntryFormReport || !officialUKCChangeEntryPdfValues) return [];
    return findMissingPdfRequiredFieldLabels(
      UKC_NOSEWORK_CHANGE_ENTRY_FORM_REQUIRED_FIELDS,
      officialUKCChangeEntryPdfValues
    );
  }, [isUKCChangeEntryFormReport, officialUKCChangeEntryPdfValues]);

  const handleOfficialPdfDownload = useCallback(async () => {
    if (!officialPdfProps) {
      toast.error('Select a trial before downloading the official PDF');
      return;
    }
    if (!officialPdfConfig) return;

    setIsDownloadingOfficialPdf(true);
    try {
      if (await lacksSyncedEntries(officialPdfConfig, showId)) {
        toast.error(ENTRIES_NOT_SYNCED_MESSAGE);
        return;
      }
      const { buildOfficialPdfBytes } =
        await import('@/features/organization-forms/officialPdfDownload');
      // One file per copy, so each judge's report stays fillable.
      const copies = officialPdfCopies(officialPdfConfig, officialPdfProps);
      // An event-wide form splits by trials, not by judge, so its files are numbered.
      const numbered = officialPdfConfig.showWide === true && copies.length > 1;
      for (const [index, copy] of copies.entries()) {
        const bytes = await buildOfficialPdfBytes(officialPdfConfig, copy);
        const part = numbered ? index + 1 : undefined;
        downloadPdfBytes(bytes, buildOfficialPdfFilename(officialPdfConfig, copy, part));
      }
      const split = numbered ? 'splitting the trials between them' : 'one per judge';
      toast.success(
        copies.length > 1
          ? `Downloaded ${copies.length} PDFs, ${split}. If you see only one, allow multiple downloads for this site.`
          : 'Official PDF downloaded'
      );
    } catch (error) {
      reportOfficialPdfDownloadFailed(error);
    } finally {
      setIsDownloadingOfficialPdf(false);
    }
  }, [officialPdfConfig, officialPdfProps, showId]);

  const handleOfficialEntryPdfDownload = useCallback(async () => {
    if (dogId !== 'all' && (!officialEntryPdfDog || !officialEntryPdfValues)) {
      toast.error('The entry form data is still loading. Try again in a moment.');
      return;
    }
    if (dogId === 'all' && akcFormDogs.length === 0) {
      toast.error('No dogs are ready for an official entry form packet yet.');
      return;
    }

    setIsDownloadingOfficialPdf(true);
    try {
      let bytes: Uint8Array;
      let filename: string;

      if (dogId === 'all') {
        const response = await fetch(getOrganizationFormTemplateUrl('akc-scent-work-entry-form'));
        if (!response.ok) {
          throw new Error('Unable to load AKC Scent Work entry form template.');
        }
        bytes = await buildAKCScentWorkEntryFormPacketPdfBytes({
          dogs: akcFormDogs,
          trials: entryFormData.trials,
          templateBytes: new Uint8Array(await response.arrayBuffer()),
        });
        filename = buildAKCScentWorkEntryFormPacketFilename(showName ?? currentShowName);
      } else {
        const { buildOfficialPdfBytesFromValues } =
          await import('@/features/organization-forms/officialPdfDownload');
        bytes = await buildOfficialPdfBytesFromValues(
          'akc-scent-work-entry-form',
          officialEntryPdfValues!
        );
        filename = buildAKCScentWorkEntryFormFilename(officialEntryPdfDog!);
      }

      downloadPdfBytes(bytes, filename);
      toast.success('Official PDF downloaded');
    } catch (error) {
      reportOfficialPdfDownloadFailed(error, 'AKC entry');
    } finally {
      setIsDownloadingOfficialPdf(false);
    }
  }, [
    currentShowName,
    dogId,
    akcFormDogs,
    entryFormData.trials,
    officialEntryPdfDog,
    officialEntryPdfValues,
    showName,
  ]);

  const handleOfficialScoreSheetPdfDownload = useCallback(async () => {
    if (trialId === 'all' || classId === 'all') {
      toast.error('Select a trial and class before downloading the official score sheet PDF');
      return;
    }
    if (!officialClassPdfProps) {
      toast.error('The class data is still loading. Try again in a moment.');
      return;
    }

    setIsDownloadingOfficialPdf(true);
    try {
      const response = await fetch(getOrganizationFormTemplateUrl('akc-scent-work-score-sheet'));
      if (!response.ok) {
        throw new Error('Unable to load AKC Scent Work score sheet template.');
      }

      const bytes = await buildAKCScentWorkScoreSheetPdfBytes({
        props: officialClassPdfProps,
        templateBytes: new Uint8Array(await response.arrayBuffer()),
      });
      downloadPdfBytes(bytes, buildAKCScentWorkScoreSheetFilename(officialClassPdfProps));
      toast.success('Official PDF downloaded');
    } catch (error) {
      reportOfficialPdfDownloadFailed(error, 'AKC score sheet');
    } finally {
      setIsDownloadingOfficialPdf(false);
    }
  }, [classId, officialClassPdfProps, trialId]);

  const handleOfficialTransferPdfDownload = useCallback(async () => {
    if (trialId === 'all' || classId === 'all' || dogId === 'all') {
      toast.error('Select a trial, class, and dog before downloading the transfer form PDF');
      return;
    }
    if (!officialTransferPdfDog || !officialTransferPdfEntry || !officialTransferPdfValues) {
      toast.error('The selected dog is not entered in that class yet.');
      return;
    }

    setIsDownloadingOfficialPdf(true);
    try {
      const { buildOfficialPdfBytesFromValues } =
        await import('@/features/organization-forms/officialPdfDownload');
      const bytes = await buildOfficialPdfBytesFromValues(
        'akc-scent-work-transfer-form',
        officialTransferPdfValues
      );
      downloadPdfBytes(
        bytes,
        buildAKCScentWorkTransferFormFilename({
          dog: officialTransferPdfDog,
          entry: officialTransferPdfEntry,
        })
      );
      toast.success('Official PDF downloaded');
    } catch (error) {
      reportOfficialPdfDownloadFailed(error, 'AKC transfer');
    } finally {
      setIsDownloadingOfficialPdf(false);
    }
  }, [
    classId,
    dogId,
    officialTransferPdfDog,
    officialTransferPdfEntry,
    officialTransferPdfValues,
    trialId,
  ]);

  const handleOfficialCertificationPdfDownload = useCallback(async () => {
    if (!officialPdfProps) {
      toast.error('Select a trial before downloading the official certification PDF');
      return;
    }

    setIsDownloadingOfficialPdf(true);
    try {
      const response = await fetch(
        getOrganizationFormTemplateUrl('akc-scent-work-certification-page')
      );
      if (!response.ok) {
        throw new Error('Unable to load AKC Scent Work certification page template.');
      }

      const bytes = await buildAKCScentWorkCertificationPagePdfBytes({
        props: officialPdfProps,
        templateBytes: new Uint8Array(await response.arrayBuffer()),
      });
      downloadPdfBytes(bytes, buildAKCScentWorkCertificationPageFilename(officialPdfProps));
      toast.success('Official PDF downloaded');
    } catch (error) {
      reportOfficialPdfDownloadFailed(error, 'AKC certification');
    } finally {
      setIsDownloadingOfficialPdf(false);
    }
  }, [officialPdfProps]);

  const handleOfficialUKCEntryPdfDownload = useCallback(async () => {
    if (dogId !== 'all' && (!officialUKCEntryPdfDog || !officialUKCEntryPdfValues)) {
      toast.error('The entry form data is still loading. Try again in a moment.');
      return;
    }
    if (dogId === 'all' && entryFormData.dogs.length === 0) {
      toast.error('No dogs are ready for an official UKC entry form packet yet.');
      return;
    }

    setIsDownloadingOfficialPdf(true);
    try {
      let bytes: Uint8Array;
      let filename: string;

      if (dogId === 'all') {
        const response = await fetch(getOrganizationFormTemplateUrl('ukc-nosework-entry-form'));
        if (!response.ok) {
          throw new Error('Unable to load UKC Nosework entry form template.');
        }
        bytes = await buildUKCNoseworkEntryFormPacketPdfBytes({
          dogs: entryFormData.dogs,
          trials: entryFormData.trials,
          templateBytes: new Uint8Array(await response.arrayBuffer()),
        });
        filename = buildUKCNoseworkEntryFormPacketFilename(showName ?? currentShowName);
      } else {
        const response = await fetch(getOrganizationFormTemplateUrl('ukc-nosework-entry-form'));
        if (!response.ok) {
          throw new Error('Unable to load UKC Nosework entry form template.');
        }
        bytes = await buildUKCNoseworkEntryFormPdfBytes({
          dog: officialUKCEntryPdfDog!,
          trials: entryFormData.trials,
          templateBytes: new Uint8Array(await response.arrayBuffer()),
          flatten: false,
        });
        filename = buildUKCNoseworkEntryFormFilename(officialUKCEntryPdfDog!);
      }

      downloadPdfBytes(bytes, filename);
      toast.success('Official PDF downloaded');
    } catch (error) {
      reportOfficialPdfDownloadFailed(error, 'UKC entry');
    } finally {
      setIsDownloadingOfficialPdf(false);
    }
  }, [
    currentShowName,
    dogId,
    entryFormData.dogs,
    entryFormData.trials,
    officialUKCEntryPdfDog,
    officialUKCEntryPdfValues,
    showName,
  ]);

  const handleOfficialUKCChangeEntryPdfDownload = useCallback(async () => {
    if (trialId === 'all' || classId === 'all' || dogId === 'all') {
      toast.error('Select a trial, class, and dog before downloading the change entry PDF');
      return;
    }
    if (
      !officialUKCChangeEntryPdfDog ||
      !officialUKCChangeEntryPdfEntry ||
      !officialUKCChangeEntryPdfValues
    ) {
      toast.error('The selected dog is not entered in that class yet.');
      return;
    }

    setIsDownloadingOfficialPdf(true);
    try {
      const { buildOfficialPdfBytesFromValues } =
        await import('@/features/organization-forms/officialPdfDownload');
      const bytes = await buildOfficialPdfBytesFromValues(
        'ukc-nosework-change-entry-form',
        officialUKCChangeEntryPdfValues
      );
      downloadPdfBytes(
        bytes,
        buildUKCNoseworkChangeEntryFormFilename({
          dog: officialUKCChangeEntryPdfDog,
          entry: officialUKCChangeEntryPdfEntry,
        })
      );
      toast.success('Official PDF downloaded');
    } catch (error) {
      reportOfficialPdfDownloadFailed(error, 'UKC change entry');
    } finally {
      setIsDownloadingOfficialPdf(false);
    }
  }, [
    classId,
    dogId,
    officialUKCChangeEntryPdfDog,
    officialUKCChangeEntryPdfEntry,
    officialUKCChangeEntryPdfValues,
    trialId,
  ]);

  const selectedTrialAllowsAKCAction = trialId === 'all' || isAKCRegistry(officialPdfProps);
  const selectedClassAllowsAKCAction = classId === 'all' || isAKCRegistry(officialClassPdfProps);
  const selectedTrialAllowsUKCAction = trialId === 'all' || isUKCRegistry(officialPdfProps);
  const selectedClassAllowsUKCAction = classId === 'all' || isUKCRegistry(officialClassPdfProps);
  const officialPdfConfigRegistry = officialPdfConfig
    ? getOrganizationFormTemplate(officialPdfConfig.templateId).registry
    : null;
  const selectedTrialAllowsOfficialPdfConfig =
    trialId === 'all' || officialPdfConfigRegistry == null
      ? true
      : officialPdfConfig?.showWide
        ? // An event-wide form has no one trial: it needs a trial of its registry in the show.
          (officialPdfProps?.allTrials ?? []).some(
            trial => trial.registryId === officialPdfConfigRegistry
          )
        : officialPdfProps?.trial
          ? officialPdfConfigRegistry === getTrialRegistry(officialPdfProps.trial).id
          : false;
  const canShowScoreSheetAction =
    isAKCScoreSheetReport && selectedTrialAllowsAKCAction && selectedClassAllowsAKCAction;
  const canShowTransferFormAction =
    isAKCTransferFormReport && selectedTrialAllowsAKCAction && selectedClassAllowsAKCAction;
  const canShowUKCEntryFormAction = isUKCEntryFormReport && selectedTrialAllowsUKCAction;
  const canShowUKCChangeEntryFormAction =
    isUKCChangeEntryFormReport && selectedTrialAllowsUKCAction && selectedClassAllowsUKCAction;

  if (officialPdfConfig && selectedTrialAllowsOfficialPdfConfig) {
    const waitingOnUKCContext = isUKCRegistry(officialPdfProps) && ukcTrialReportContextLoading;
    const hasNoEntries =
      isDataReady &&
      officialPdfProps != null &&
      officialPdfConfig.hasEntriesToFill != null &&
      !officialPdfConfig.hasEntriesToFill(officialPdfProps);
    const noEntriesReason =
      (officialPdfProps?.entries ?? []).length > 0 ? ALL_MOVED_ENTRIES : NEEDS_ENTRIES;
    return {
      disabled:
        hasNoEntries ||
        !isDataReady ||
        !hasShow ||
        (trialId === 'all' && !officialPdfConfig.showWide) ||
        waitingOnUKCContext ||
        officialsLoading === true,
      isLoading: isDownloadingOfficialPdf,
      label: officialPdfConfig.actionLabel,
      disabledReason:
        trialId === 'all' && !officialPdfConfig.showWide
          ? NEEDS_TRIAL
          : hasNoEntries
            ? noEntriesReason
            : undefined,
      missingFieldLabels: officialPdfMissingFieldLabels,
      onClick: handleOfficialPdfDownload,
    };
  }

  if (canShowUKCEntryFormAction) {
    return {
      disabled:
        !isDataReady ||
        entryFormData.isLoading ||
        entryFormData.isError ||
        (dogId === 'all' ? entryFormData.dogs.length === 0 : !officialUKCEntryPdfValues),
      isLoading: isDownloadingOfficialPdf,
      label: dogId === 'all' ? 'Download UKC Entry Form Packet' : 'Download UKC Entry Form PDF',
      missingFieldLabels: officialUKCEntryPdfMissingFieldLabels,
      onClick: handleOfficialUKCEntryPdfDownload,
    };
  }

  if (canShowUKCChangeEntryFormAction) {
    return {
      disabled:
        !isDataReady ||
        entryFormData.isLoading ||
        entryFormData.isError ||
        trialId === 'all' ||
        classId === 'all' ||
        dogId === 'all' ||
        !officialUKCChangeEntryPdfValues,
      isLoading: isDownloadingOfficialPdf,
      label: 'Download UKC Change Entry PDF',
      disabledReason:
        trialId === 'all' || classId === 'all' || dogId === 'all' ? NEEDS_DOG_AND_CLASS : undefined,
      missingFieldLabels: officialUKCChangeEntryPdfMissingFieldLabels,
      onClick: handleOfficialUKCChangeEntryPdfDownload,
    };
  }

  if (isAKCEntryFormReport && selectedTrialAllowsAKCAction) {
    return {
      disabled:
        !isDataReady ||
        entryFormData.isLoading ||
        entryFormData.isError ||
        (dogId === 'all' ? akcFormDogs.length === 0 : !officialEntryPdfValues),
      isLoading: isDownloadingOfficialPdf,
      label: dogId === 'all' ? 'Download AKC Entry Form Packet' : 'Download AKC Entry Form PDF',
      missingFieldLabels: officialEntryPdfMissingFieldLabels,
      onClick: handleOfficialEntryPdfDownload,
    };
  }

  if (canShowScoreSheetAction) {
    return {
      disabled:
        !isDataReady ||
        !hasShow ||
        trialId === 'all' ||
        classId === 'all' ||
        !officialClassPdfProps,
      isLoading: isDownloadingOfficialPdf,
      label: 'Download AKC Score Sheet PDF',
      disabledReason: trialId === 'all' || classId === 'all' ? NEEDS_CLASS : undefined,
      missingFieldLabels: [],
      onClick: handleOfficialScoreSheetPdfDownload,
    };
  }

  // Why the transfer form is off.
  const transferFormReason =
    trialId === 'all' || classId === 'all' || dogId === 'all'
      ? NEEDS_DOG_AND_CLASS
      : entryFormData.secretaryRead.isError
        ? SECRETARY_UNREAD
        : !entryFormData.secretaryRead.hasData &&
            entryFormData.secretaryRead.fetchStatus === 'paused'
          ? SECRETARY_OFFLINE
          : undefined;

  if (canShowTransferFormAction) {
    return {
      disabled:
        !isDataReady ||
        entryFormData.isLoading ||
        entryFormData.isError ||
        entryFormData.secretaryUnread ||
        trialId === 'all' ||
        classId === 'all' ||
        dogId === 'all' ||
        !officialTransferPdfValues,
      isLoading: isDownloadingOfficialPdf,
      label: 'Download AKC Transfer Form PDF',
      disabledReason: transferFormReason,
      missingFieldLabels: officialTransferPdfMissingFieldLabels,
      onClick: handleOfficialTransferPdfDownload,
    };
  }

  if (isAKCCertificationPageReport && selectedTrialAllowsAKCAction) {
    return {
      disabled: !isDataReady || !hasShow || trialId === 'all' || !officialPdfProps,
      isLoading: isDownloadingOfficialPdf,
      label: 'Download AKC Certification Page PDF',
      disabledReason: trialId === 'all' ? NEEDS_TRIAL : undefined,
      missingFieldLabels: [],
      onClick: handleOfficialCertificationPdfDownload,
    };
  }

  return undefined;
}
