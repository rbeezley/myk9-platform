/**
 * AKC Scent Work Live Scoresheet (Judge View)
 *
 * Touch-friendly in-ring scoresheet with stopwatch timer,
 * countdown bar, and large result chips.
 *
 * Uses useScoresheetScoring for state and useStopwatch for timer.
 */

import React, { useState } from 'react';
import { formatTrialLabel } from '@myk9/core';
import { Button, Card } from '@myk9/ui';
import { ScoresheetShell } from '../../ScoresheetShell';
import {
  ScoresheetTimerCard,
  timerPrimaryButtonClass,
  timerStartButtonClass,
} from '../../ScoresheetTimerCard';
import { ManualTimeField } from '../../ManualTimeField';
import { ScoreConfirmationDialog, timeRows } from '../../ScoreConfirmationDialog';
import { TimerResetButton } from '../../TimerResetButton';
import { RecordAreaTimeButton } from '../../RecordAreaTimeButton';
import { formatScoresheetSubtitle } from '../../../utils/scoresheetSubtitle';
import { useStopwatch } from '../../../hooks/useStopwatch';
import {
  TimerClock,
  TimerCountdownBar,
  TimerWarningBanner,
  TimerRemainingLine,
} from '../../CountdownTimerParts';
import { useScoresheetScoring } from '../../../hooks/useScoresheetScoring';
import { useScoresheetLeave } from '../../../hooks/useScoresheetLeave';
import { useTimedArea } from '../../../hooks/useTimedArea';
import { maxTimeForArea } from '../../../utils/buildResolvedClassRules';
import { registerScoresheet } from '../../../utils/getScoresheetComponent';
import { maxTimeLabel } from '../../../utils/maxTimeLabel';
import { ResultChoiceChips } from '../../ResultChoiceChips';
import { startingReasonFor } from '../../../utils/resultReasons';
import type { LiveScoresheetProps, QualifyingResult } from '../../../types/scoreData';
import { scoringSource, timerPersist } from '../../../utils/timerPersist';

/**
 * Header title lines: trial date, then the trial's label on its own line (MYK9-704;
 * no em dash), falling back to the sport name.
 */
function buildHeaderTitle(classInfo: LiveScoresheetProps['classInfo']): string[] {
  if (!classInfo.trialDate) return ['AKC Scent Work'];
  const formatted = new Date(classInfo.trialDate + 'T00:00:00').toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
  const { trialName, trialNumber } = classInfo;
  return trialName || trialNumber
    ? [formatted, formatTrialLabel({ name: trialName, trialNumber })]
    : [formatted];
}

export const AKCScentWorkLiveScoresheet: React.FC<LiveScoresheetProps> = ({
  entry,
  classInfo,
  rules,
  onSubmit,
  onBack,
  backLabel,
  onDirtyChange,
  headerActions,
  onRunStart,
  onWarningChime,
  onVoiceAnnouncement,
  enableVoiceAnnouncements,
}) => {
  const [showConfirmation, setShowConfirmation] = useState(false);

  const scoring = useScoresheetScoring({
    rules,
    ...scoringSource(entry),
    // MYK9-1767: no found/correct control on this sheet, so record no finds.
    recordFinds: false,
    qualifiedRules: {},
    nqReasonRequired: true,
  });

  // Each area runs against its own max time (MYK9-1098).
  const area = useTimedArea(scoring.areas.map(a => a.time));
  const areaMaxSeconds = maxTimeForArea(rules, area.timedArea);
  const maxTimeStr = `${Math.floor(areaMaxSeconds / 60)}:${String(areaMaxSeconds % 60).padStart(2, '0')}`;

  const stopwatch = useStopwatch({
    ...timerPersist(entry),
    maxTime: maxTimeStr,
    level: classInfo.level,
    thirtySecondWarning: rules.thirtySecondWarning,
    enableVoiceAnnouncements,
    onWarningChime,
    onVoiceAnnouncement,
    onTimeExpired: formattedTime => {
      scoring.handleAreaUpdate(area.timedAreaRef.current, 'time', formattedTime);
      scoring.applyMaxTimeNQ();
    },
  });

  const handleStartTimer = () => {
    onRunStart?.();
    area.pinOnStart(stopwatch.time);
    stopwatch.start();
  };

  const handleResetTimer = () => {
    area.release();
    stopwatch.reset();
  };

  // Multi-area: the judge records the clock into the area it timed, and the
  // clock resets for the next area.
  const handleRecordArea = () => {
    scoring.handleAreaUpdate(area.timedArea, 'time', stopwatch.formatTime(stopwatch.time));
    handleResetTimer();
  };

  const handleStopTimer = () => {
    const elapsedMs = stopwatch.pause();
    if (scoring.areas.length === 1) {
      scoring.handleAreaUpdate(0, 'time', stopwatch.formatTime(elapsedMs));
    }
  };

  const handleResultSelect = (value: QualifyingResult) => {
    // A tap on the result already chosen keeps its reason, whether the judge or
    // the timer set it (MYK9-1011, MYK9-2008).
    if (value === scoring.qualifying) return;
    scoring.setQualifying(value);
    scoring.setNonQualifyingReason(startingReasonFor('AKC_SCENT_WORK', value));
  };

  const handleSubmitClick = () => {
    if (!scoring.qualifying) return;
    setShowConfirmation(true);
  };

  const handleConfirmSubmit = async () => {
    await scoring.handleSubmit(onSubmit);
    setShowConfirmation(false);
  };

  // Timer visuals
  const warningMessage = stopwatch.getWarningMessage();

  const headerTitle = buildHeaderTitle(classInfo);

  const { upButton } = useScoresheetLeave({
    scoring,
    stopwatch,
    onBack,
    backLabel,
    onDirtyChange,
  });

  return (
    <>
      <ScoresheetShell
        header={{
          upButton,
          armband: entry.armband,
          section: entry.section,
          dogName: entry.dogName,
          breed: entry.breed,
          handlerName: entry.handlerName,
          titleLines: headerTitle,
          subtitle: formatScoresheetSubtitle(classInfo),
          headerActions,
        }}
        actions={{
          onCancel: onBack,
          onSave: handleSubmitClick,
          saveDisabled:
            scoring.isSubmitting ||
            !scoring.qualifying ||
            scoring.disqualifyReasonMissing ||
            scoring.nqReasonMissing ||
            scoring.hasUnresolvedTime ||
            scoring.qualifiedBlocked,
          isSubmitting: scoring.isSubmitting,
        }}
      >
        {/* Timer: neutral surface; the green Start button carries the colour. */}
        <ScoresheetTimerCard
          recovery={stopwatch.recovery}
          clock={<TimerClock stopwatch={stopwatch} />}
          centered
          limit={
            <TimerRemainingLine
              stopwatch={stopwatch}
              maxTimeSeconds={areaMaxSeconds}
              remainingText={() => stopwatch.getRemainingTime()}
            />
          }
          progress={<TimerCountdownBar stopwatch={stopwatch} />}
        >
          {stopwatch.isRunning ? (
            <Button
              variant="destructive"
              className={timerPrimaryButtonClass}
              onClick={handleStopTimer}
              data-testid="timer-stop"
            >
              Stop
            </Button>
          ) : (
            <Button
              className={timerStartButtonClass}
              onClick={handleStartTimer}
              data-testid={stopwatch.time > 0 ? undefined : 'timer-start'}
            >
              {stopwatch.time > 0 ? 'Resume' : 'Start'}
            </Button>
          )}
          <TimerResetButton
            visible={!stopwatch.isRunning && stopwatch.time > 0}
            onReset={handleResetTimer}
          />
          <RecordAreaTimeButton
            areaNames={scoring.areas.map(a => a.areaName)}
            timedArea={area.timedArea}
            isRunning={stopwatch.isRunning}
            elapsedMs={stopwatch.time}
            formatTime={stopwatch.formatTime}
            onRecord={handleRecordArea}
          />
        </ScoresheetTimerCard>

        <TimerWarningBanner message={warningMessage} />

        {/* Typed time, one row per area: the manual path stays one tap away. */}
        {scoring.areas.map((searchArea, index) => (
          <ManualTimeField
            key={index}
            label={scoring.areas.length > 1 ? searchArea.areaName : undefined}
            value={searchArea.time}
            onChange={value => scoring.handleAreaUpdate(index, 'time', value)}
            ariaLabel={`${searchArea.areaName} time`}
            maxLabel={maxTimeLabel(maxTimeForArea(rules, index))}
            problem={scoring.qualifiedTimeProblems[index]}
            onUseMax={scoring.setToMaxTime(index)}
          />
        ))}

        {/* Result chips, faults and any NQ, Excused or DQ reason */}
        <Card className="p-3">
          <ResultChoiceChips
            selectedResult={
              scoring.qualifying === 'Q' ||
              scoring.qualifying === 'NQ' ||
              scoring.qualifying === 'ABS' ||
              scoring.qualifying === 'EX' ||
              scoring.qualifying === 'DQ'
                ? scoring.qualifying
                : null
            }
            onResultChange={handleResultSelect}
            faultCount={scoring.faultCount}
            onFaultCountChange={scoring.setFaultCount}
            nqReason={scoring.nonQualifyingReason}
            onNQReasonChange={scoring.setNonQualifyingReason}
            excusedReason={scoring.nonQualifyingReason}
            onExcusedReasonChange={scoring.setNonQualifyingReason}
            disqualifyReason={scoring.nonQualifyingReason}
            onDisqualifyReasonChange={scoring.setNonQualifyingReason}
            sportType="AKC_SCENT_WORK"
          />
        </Card>
      </ScoresheetShell>

      {showConfirmation && (
        // INTENT: the Score Confirmation is the read-back the judge copies onto the
        // paper scoresheet. Do not remove it, skip it or auto-dismiss it (MYK9-1501).
        <ScoreConfirmationDialog
          subtitle={formatScoresheetSubtitle(classInfo)}
          armband={entry.armband}
          dogName={entry.dogName}
          handlerName={entry.handlerName}
          result={scoring.qualifying}
          rows={[
            ...timeRows(scoring.readBackAreas, scoring.totalWithCarried()),
            ...(scoring.faultCount > 0
              ? [{ label: 'Faults', value: scoring.faultCount, className: 'text-red-500' }]
              : []),
          ]}
          reason={scoring.nonQualifyingReason}
          isSubmitting={scoring.isSubmitting}
          onCancel={() => setShowConfirmation(false)}
          onConfirm={handleConfirmSubmit}
        />
      )}
    </>
  );
};

registerScoresheet('AKC_SCENT_WORK', 'live', AKCScentWorkLiveScoresheet);
