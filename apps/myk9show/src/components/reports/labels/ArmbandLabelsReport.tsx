import { useIsOnline } from '@/hooks/useNetworkStatus';
import React, { useState, useMemo, useEffect, useCallback } from 'react';
import ReactDOMServer from 'react-dom/server';
import { LABEL_TEMPLATES, DEFAULT_TEMPLATE_ID, getAllTemplates } from '@/lib/labels/labelTemplates';
import { buildLabelPages } from '@/lib/labels/labelLayout';
import { parseArmbandSelection, printRangesFor } from '@/lib/labels/armbandSelection';
import { buildLabelStylesheet } from '@/lib/labels/labelStyles';
import {
  prepareArmbandLabelItems,
  filterEntries,
  selectArmbandLabelEntries,
} from '@/lib/labels/armbandLabelData';
import { withoutPrintedLabels } from '@/lib/labels/armbandLabelChoice';
import type { LabelContentConfig, LabelFilterConfig } from '@/lib/labels/armbandLabelTypes';
import type { ReportScope } from '@/lib/reports/types';
import {
  buildArmbandPaperworkDescriptor,
  type PaperworkDescriptor,
} from '@/features/show-map/cockpit/paperworkPrintState';
import { ArmbandLabelCell } from './ArmbandLabelCell';
import { LabelPreviewSheet } from './LabelPreviewSheet';
import { LabelSetupSection, SetupEyebrow } from './LabelModeChrome';
import { LabelCalibrationPanel } from './LabelCalibrationPanel';
import { LabelSheetStartPicker } from './LabelSheetStartPicker';
import { ArmbandLabelChoiceControls } from './ArmbandLabelChoiceControls';
import { useArmbandLabelChoice } from './useArmbandLabelChoice';
import { useExhibitorPasscode } from '@/components/reports/useExhibitorPasscode';
import { useLabelPreferences } from '@/hooks/useLabelPreferences';
import { useArmbandLabelData } from '@/hooks/queries/useArmbandLabelData';
import { Checkbox } from '@/components/ui/checkbox';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Input } from '@/components/ui/input';

// A full-width, 44px-tall tappable row keeps native-sized controls but gives
// each option a mobile-friendly hit area (WCAG 2.5.5 / 44px touch floor).
const TAP_ROW = 'flex items-center gap-2 min-h-[44px] text-sm cursor-pointer';

interface ArmbandLabelsReportProps {
  showId: string | undefined;
  scope: ReportScope;
  iframeRef?: React.RefObject<HTMLIFrameElement | null>;
  onDescriptorChange?: ((descriptor: PaperworkDescriptor | null) => void) | undefined;
  /** A dog's row opens the panel on that entry's dog and day (MYK9-2073). */
  presetEntryId?: string | undefined;
}

export const ArmbandLabelsReport: React.FC<ArmbandLabelsReportProps> = ({
  showId,
  scope,
  iframeRef: externalIframeRef,
  onDescriptorChange,
  presetEntryId,
}) => {
  const [prefs, setPrefs] = useLabelPreferences();
  const [filter, setFilter] = useState<LabelFilterConfig>({
    earlyEntries: true,
    dayOfShowEntries: true,
  });
  const [armbandText, setArmbandText] = useState('');
  const [showSpecific, setShowSpecific] = useState(false);

  // Derive from prefs — single source of truth
  const templateId = prefs.templateId ?? DEFAULT_TEMPLATE_ID;
  const config = prefs.contentConfig;
  const pitchAdjustment = prefs.pitchAdjustment;
  const offsetTop = prefs.offsetTop;
  const offsetLeft = prefs.offsetLeft;

  const {
    entries: allEntries,
    wifiNetwork,
    wifiPassword,
    isLoading,
    isError,
    usingCachedCopy,
    usingDeviceCopy,
  } = useArmbandLabelData(showId);
  const isOffline = !useIsOnline();
  const template = LABEL_TEMPLATES[templateId];
  // A skip saved for a bigger sheet never runs past this one (MYK9-2073).
  const skip = Math.min(Math.max(0, prefs.skip), template.labelsPerSheet - 1);
  const passcode = useExhibitorPasscode(showId, config.showAccessCode);

  const parsedArmbands = parseArmbandSelection(armbandText);
  const selectionInvalid =
    showSpecific && 'invalid' in parsedArmbands ? parsedArmbands.invalid : null;
  const filterConfig: LabelFilterConfig = useMemo(
    () => ({ ...filter, specificArmbands: showSpecific ? printRangesFor(armbandText) : null }),
    [filter, showSpecific, armbandText]
  );
  // A typed list picks armbands by number, so the Early / Day of Show boxes do nothing meanwhile.
  const listActive = filterConfig.specificArmbands != null && selectionInvalid === null;
  const bucketRowClass = listActive
    ? `${TAP_ROW} cursor-not-allowed text-muted-foreground`
    : TAP_ROW;

  const labelChoice = useArmbandLabelChoice({
    showId,
    scope,
    entries: allEntries,
    presetEntryId,
  });
  const { choice } = labelChoice;
  const filteredCandidates = useMemo(
    () => filterEntries(labelChoice.candidates, filterConfig),
    [labelChoice.candidates, filterConfig]
  );
  const filtered = useMemo(() => {
    const picked = selectArmbandLabelEntries(filteredCandidates, {
      kind: 'show',
      showId: scope.showId,
    });
    // Unknown history (printed === null) includes every label rather than guess.
    return choice.addedOnly && labelChoice.printed
      ? withoutPrintedLabels(picked, labelChoice.printed)
      : picked;
  }, [filteredCandidates, scope.showId, choice.addedOnly, labelChoice.printed]);
  const items = useMemo(() => prepareArmbandLabelItems(filtered), [filtered]);
  const oneDogPrint = choice.dogKey !== null;
  const paperworkDescriptor = useMemo(() => {
    // No print while the show code is still being read: the paper would go out without it.
    if (filtered.length === 0 || passcode.isReading) return null;
    const descriptor = buildArmbandPaperworkDescriptor(
      scope,
      filtered.map(entry => ({
        dogId: entry.dogId,
        calendarDay: entry.calendarDay,
        armband: entry.armband,
        callName: entry.callName,
        handlerName: entry.handler,
        classIds: filteredCandidates
          .filter(
            candidate =>
              (candidate.dogId || `armband:${candidate.armband}`) ===
                (entry.dogId || `armband:${entry.armband}`) &&
              candidate.calendarDay === entry.calendarDay
          )
          .map(candidate => candidate.classId),
        trialIds: filteredCandidates
          .filter(
            candidate =>
              (candidate.dogId || `armband:${candidate.armband}`) ===
                (entry.dogId || `armband:${entry.armband}`) &&
              candidate.calendarDay === entry.calendarDay
          )
          .map(candidate => candidate.trialId),
      }))
    );
    // A one-dog reprint is marked so it never speaks for the whole class card (MYK9-2073).
    return oneDogPrint
      ? { ...descriptor, coverage: { ...descriptor.coverage, oneDog: true } }
      : descriptor;
  }, [filtered, filteredCandidates, scope, oneDogPrint, passcode.isReading]);
  const pages = useMemo(() => buildLabelPages(template, items, skip), [template, items, skip]);

  const numberDigits = useMemo(
    () => items.reduce((max, item) => Math.max(max, String(item.armband).length), 1),
    [items]
  );
  const sharedCellProps = useMemo(
    () => ({
      config,
      labelHeight: template.labelHeight,
      labelWidth: template.labelWidth,
      numberDigits,
      passcode: passcode.code,
      wifiNetwork: config.venueWifi ? (wifiNetwork ?? undefined) : undefined,
      wifiPassword: config.venueWifi ? (wifiPassword ?? undefined) : undefined,
    }),
    [
      config,
      template.labelHeight,
      template.labelWidth,
      numberDigits,
      passcode.code,
      wifiNetwork,
      wifiPassword,
    ]
  );

  const writeLabelIframe = useCallback(() => {
    const iframe = externalIframeRef?.current;
    if (!iframe) return;

    // The paper waits for the show code; the on-screen preview does not.
    if (pages.length === 0 || passcode.isReading) {
      iframe.contentDocument?.open();
      iframe.contentDocument?.write('<!DOCTYPE html><html><head></head><body></body></html>');
      iframe.contentDocument?.close();
      return;
    }

    const sheetsHtml = pages
      .map(page => {
        const cellsHtml = page.cells
          .map(cell => {
            if (cell.type !== 'item' || !cell.item) {
              return `<div class="label-cell label-cell--${cell.type}"></div>`;
            }
            const cellMarkup = ReactDOMServer.renderToStaticMarkup(
              <ArmbandLabelCell item={cell.item} {...sharedCellProps} />
            );
            return `<div class="label-cell">${cellMarkup}</div>`;
          })
          .join('');
        return `<div class="label-sheet">${cellsHtml}</div>`;
      })
      .join('');

    const css = buildLabelStylesheet(template, pitchAdjustment, offsetTop, offsetLeft);
    const html = `<!DOCTYPE html><html><head><meta charset="UTF-8"><title>Armband Labels</title><style>${css}</style></head><body>${sheetsHtml}</body></html>`;

    iframe.contentDocument?.open();
    iframe.contentDocument?.write(html);
    iframe.contentDocument?.close();
  }, [
    pages,
    sharedCellProps,
    template,
    pitchAdjustment,
    offsetTop,
    offsetLeft,
    externalIframeRef,
    passcode.isReading,
  ]);

  useEffect(() => {
    writeLabelIframe();
  }, [writeLabelIframe]);

  useEffect(() => {
    onDescriptorChange?.(paperworkDescriptor);
  }, [onDescriptorChange, paperworkDescriptor]);

  const updateConfig = (key: keyof LabelContentConfig, value: boolean) => {
    setPrefs(p => ({
      ...p,
      contentConfig: { ...p.contentConfig, [key]: value },
    }));
  };

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="flex items-center justify-center p-8 text-muted-foreground"
      >
        Loading entry data...
      </div>
    );
  }

  if (isError) {
    return (
      <div
        role="alert"
        className="flex items-center justify-center p-8 text-center text-destructive"
      >
        {isOffline
          ? "No internet, and this device has no saved copy of the show's entries yet. Connect once to load them, then labels can print offline."
          : 'Could not check the latest entries, so labels cannot print right now. Check the connection and try again.'}
      </div>
    );
  }

  const wifiAvailable = !!wifiNetwork;
  const templates = getAllTemplates();

  return (
    <div className="w-full max-w-[8.5in] mx-auto">
      {usingDeviceCopy && (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          No internet. These labels come from this device&apos;s copy of the show&apos;s entries.
        </p>
      )}
      {usingCachedCopy && (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          Could not check for changes from other devices. These labels use this device&apos;s copy.
        </p>
      )}
      {config.showAccessCode && !passcode.code && (
        <p role="status" className="mb-3 text-sm text-muted-foreground">
          {passcode.isReading
            ? 'Checking the show code. Labels can print in a moment.'
            : 'The show code could not be read, so these labels print without it. Connect to the internet and open the labels again.'}
        </p>
      )}
      <LabelSetupSection>
        <ArmbandLabelChoiceControls
          scope={scope}
          choice={choice}
          onChange={labelChoice.setChoice}
          days={labelChoice.days}
          dogs={labelChoice.dogs}
          note={labelChoice.note}
        />

        {/* Label Size */}
        <div>
          <SetupEyebrow className="mb-2">Label Size</SetupEyebrow>
          <RadioGroup
            value={templateId}
            onValueChange={(id: string) => setPrefs(p => ({ ...p, templateId: id }))}
          >
            {templates.map(t => (
              <label key={t.id} htmlFor={`armband-tpl-${t.id}`} className={TAP_ROW}>
                <RadioGroupItem value={t.id} id={`armband-tpl-${t.id}`} />
                <span>
                  {t.name} · {t.labelsPerSheet}/sheet
                </span>
              </label>
            ))}
          </RadioGroup>
        </div>

        {/* Entry Filter */}
        <div>
          <SetupEyebrow className="mb-2">Select Armbands to Print</SetupEyebrow>
          <div className="flex flex-col">
            <label htmlFor="armband-early" className={bucketRowClass}>
              <Checkbox
                id="armband-early"
                disabled={listActive}
                checked={filter.earlyEntries}
                onCheckedChange={checked =>
                  setFilter(f => ({ ...f, earlyEntries: checked === true }))
                }
              />
              <span>Early Entries</span>
            </label>
            <label htmlFor="armband-day" className={bucketRowClass}>
              <Checkbox
                id="armband-day"
                disabled={listActive}
                checked={filter.dayOfShowEntries}
                onCheckedChange={checked =>
                  setFilter(f => ({
                    ...f,
                    dayOfShowEntries: checked === true,
                  }))
                }
              />
              <span>Day of Show Entries</span>
            </label>
            {/* The number input is a SIBLING of the checkbox's label — never
                nested inside it — so tapping the field cannot toggle the
                checkbox. */}
            <div className="flex items-center gap-2 min-h-[44px]">
              <label
                htmlFor="armband-specific"
                className="flex items-center gap-2 text-sm cursor-pointer min-h-[44px]"
              >
                <Checkbox
                  id="armband-specific"
                  checked={showSpecific}
                  onCheckedChange={checked => {
                    const next = checked === true;
                    setShowSpecific(next);
                    if (!next) setArmbandText('');
                  }}
                />
                <span>Specific Armbands</span>
              </label>
              {showSpecific && (
                <Input
                  type="text"
                  value={armbandText}
                  onChange={e => setArmbandText(e.target.value)}
                  className="w-44 ml-2 h-11"
                  placeholder="e.g. 101, 105-110"
                  aria-label="Armband numbers"
                  aria-invalid={selectionInvalid !== null}
                  aria-describedby="armband-specific-help"
                />
              )}
            </div>
            {showSpecific && (
              <p
                id="armband-specific-help"
                className={`text-xs ${selectionInvalid !== null ? 'text-destructive' : 'text-muted-foreground'}`}
              >
                {selectionInvalid !== null
                  ? `"${selectionInvalid}" is not an armband number or range.`
                  : listActive
                    ? 'These armbands print whether or not Early or Day of Show is ticked.'
                    : 'Numbers and ranges separated by commas, like 101, 105-110.'}
              </p>
            )}
          </div>
        </div>

        {/* Content Config */}
        <div>
          <SetupEyebrow className="mb-2">Include on Label</SetupEyebrow>
          <div className="grid grid-cols-2 gap-x-3">
            <label htmlFor="cfg-callName" className={TAP_ROW}>
              <Checkbox
                id="cfg-callName"
                checked={config.callName}
                onCheckedChange={checked => updateConfig('callName', checked === true)}
              />
              <span>Dog&apos;s Call Name</span>
            </label>
            <label htmlFor="cfg-breed" className={TAP_ROW}>
              <Checkbox
                id="cfg-breed"
                checked={config.breed}
                onCheckedChange={checked => updateConfig('breed', checked === true)}
              />
              <span>Dog&apos;s Breed</span>
            </label>
            <label htmlFor="cfg-trialDate" className={TAP_ROW}>
              <Checkbox
                id="cfg-trialDate"
                checked={config.trialDate}
                onCheckedChange={checked => updateConfig('trialDate', checked === true)}
              />
              <span>Trial Date</span>
            </label>
            <label htmlFor="cfg-handlerName" className={TAP_ROW}>
              <Checkbox
                id="cfg-handlerName"
                checked={config.handlerName}
                onCheckedChange={checked => updateConfig('handlerName', checked === true)}
              />
              <span>Handler&apos;s Name</span>
            </label>
            <label className={`${TAP_ROW} cursor-not-allowed text-muted-foreground`}>
              <Checkbox disabled />
              <span>Club Logo (coming soon)</span>
            </label>
            <label htmlFor="cfg-showAccessCode" className={TAP_ROW}>
              <Checkbox
                id="cfg-showAccessCode"
                checked={config.showAccessCode}
                onCheckedChange={checked => updateConfig('showAccessCode', checked === true)}
              />
              <span>Show Access Code</span>
            </label>
            <label
              htmlFor="cfg-venueWifi"
              className={`${TAP_ROW} ${!wifiAvailable ? 'cursor-not-allowed text-muted-foreground' : ''}`}
            >
              <Checkbox
                id="cfg-venueWifi"
                checked={config.venueWifi}
                onCheckedChange={checked => updateConfig('venueWifi', checked === true)}
                disabled={!wifiAvailable}
              />
              <span>Venue Wi-Fi {!wifiAvailable && '(not configured)'}</span>
            </label>
          </div>
        </div>

        {/* Where on the sheet + Summary */}
        <div className="flex flex-col gap-2 text-sm">
          <LabelSheetStartPicker
            template={template}
            skip={skip}
            onSkipChange={next => setPrefs(p => ({ ...p, skip: next }))}
          />
          <span className="text-xs text-muted-foreground">
            {items.length} label{items.length !== 1 ? 's' : ''} on {pages.length} page
            {pages.length !== 1 ? 's' : ''}
          </span>
        </div>

        {/* Advanced — Printer Calibration */}
        <LabelCalibrationPanel
          prefs={prefs}
          setPrefs={setPrefs}
          template={template}
          iframeRef={externalIframeRef}
          onAfterTestPrint={writeLabelIframe}
        />
      </LabelSetupSection>

      {/* Empty state */}
      {items.length === 0 && !isLoading && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center justify-center p-8 text-muted-foreground"
        >
          {allEntries.length === 0
            ? 'No entries with armbands assigned for this show'
            : choice.addedOnly && filteredCandidates.length > 0
              ? 'Every label here was already printed. Nothing has been added since the last print.'
              : selectionInvalid !== null
                ? 'Fix the armband numbers above to see labels'
                : showSpecific && armbandText.trim()
                  ? `No entry found with armband ${armbandText.trim()}`
                  : 'No entries match the selected filters'}
        </div>
      )}

      {/* Live label preview */}
      {pages.map(page => (
        <LabelPreviewSheet
          key={page.pageNumber}
          page={page}
          template={template}
          renderItem={item => <ArmbandLabelCell item={item} {...sharedCellProps} />}
        />
      ))}
    </div>
  );
};
