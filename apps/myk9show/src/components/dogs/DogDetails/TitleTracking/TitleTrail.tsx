import React, { useState } from 'react';
import { Check } from 'lucide-react';
import type { QualifyingLeg, TitleProgressResult } from '@/services/titleEngine';
import { formatDateMMDDYYYY } from '@/utils/dateFormat';
import { formatSecondsAsMSSCC } from '@/lib/format/searchTime';
import ProgressRing from './ProgressRing';
import { currentStep, remainingLine, stepState, type TitleTrack } from './titleTrails';

interface TitleTrailProps {
  heading: string;
  track: TitleTrack;
}

const TitleTrail: React.FC<TitleTrailProps> = ({ heading, track }) => {
  const current = currentStep(track.steps);
  const working = current && current.earnedLegs > 0 ? current : undefined;
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = track.steps.find(step => step.titleId === chosen) ?? working;

  return (
    <div>
      <h4 className="text-base font-semibold">{heading}</h4>
      {working && working.requiredLegs > working.earnedLegs && (
        <p className="mt-1 font-semibold text-primary">{remainingLine(working)}</p>
      )}

      <ol className="dog-trail">
        {track.steps.map(step => {
          const state = stepState(step, current);
          return (
            <li key={step.titleId} className="dog-trail-step">
              <button
                type="button"
                className="dog-trail-button"
                aria-pressed={selected === step}
                aria-label={`${step.fullName}: ${state}`}
                onClick={() => setChosen(step.titleId)}
              >
                {step.isEarned ? (
                  <span className="dog-trail-dot dog-trail-earned">
                    <Check className="h-5 w-5" aria-hidden="true" />
                  </span>
                ) : step === current ? (
                  <ProgressRing have={step.earnedLegs} need={step.requiredLegs} size="small" />
                ) : (
                  <span className="dog-trail-dot dog-trail-later" />
                )}
                <span className="font-semibold">{step.abbreviation}</span>
                <span className="text-sm text-muted-foreground">{state}</span>
              </button>
            </li>
          );
        })}
      </ol>

      {selected && <TitleRuns title={selected} />}
    </div>
  );
};

function TitleRuns({ title }: { title: TitleProgressResult }) {
  return (
    <div className="mt-2 rounded-xl border bg-card p-4">
      <p className="font-semibold">
        {title.isEarned
          ? `Runs counted for ${title.abbreviation}`
          : `Qualifying runs toward ${title.abbreviation}`}
      </p>
      {title.legs.length === 0 ? (
        <p className="mt-2 text-sm text-muted-foreground">None recorded yet.</p>
      ) : (
        <ul>
          {title.legs.map(leg => (
            <RunRow key={leg.id} leg={leg} />
          ))}
        </ul>
      )}
    </div>
  );
}

function RunRow({ leg }: { leg: QualifyingLeg }) {
  const detail = [
    leg.trial_date && formatDateMMDDYYYY(leg.trial_date),
    leg.source === 'platform' ? 'Run in myK9' : 'Added by hand',
    leg.location,
    leg.judge,
    leg.notes,
  ].filter(Boolean);

  return (
    <li className="mt-2 flex items-start gap-3 border-t pt-2">
      <div className="min-w-0 flex-1">
        <p className="break-words font-medium">{leg.show_name}</p>
        <p className="break-words text-sm text-muted-foreground">{detail.join(', ')}</p>
      </div>
      {leg.search_time_seconds != null && (
        <span className="font-mono text-sm">{formatSecondsAsMSSCC(leg.search_time_seconds)}</span>
      )}
    </li>
  );
}

export default TitleTrail;
