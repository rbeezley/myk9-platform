import { CalendarDays } from 'lucide-react';
import { formatTrialLabel } from '@myk9/core';
import type { LandingTrial } from '@/features/_shared/landing/landingData';
import { formatDateInTimezone } from '../utils/dateFormat';
import { GuideSection } from './GuideSection';

interface ScheduleSectionProps {
  trials?: LandingTrial[];
  timezone?: string;
  hospitalityNotes: string | null;
  awardsDescription: string | null;
  houseRulesNotes: string | null;
}

/** The trials day by day, then what the club says about the day itself. */
export function ScheduleSection({
  trials = [],
  timezone = 'America/Chicago',
  hospitalityNotes,
  awardsDescription,
  houseRulesNotes,
}: ScheduleSectionProps) {
  const days = new Map<string, LandingTrial[]>();
  for (const trial of trials) {
    if (!trial.date) continue;
    const day = formatDateInTimezone(trial.date, timezone, 'long');
    days.set(day, [...(days.get(day) ?? []), trial]);
  }
  const notes = [
    { label: 'Hospitality', value: hospitalityNotes },
    { label: 'Awards', value: awardsDescription },
    { label: 'Show rules', value: houseRulesNotes },
  ].filter((note): note is { label: string; value: string } => Boolean(note.value));

  if (days.size === 0 && notes.length === 0) return null;

  return (
    <GuideSection id="schedule" title="Schedule" icon={CalendarDays}>
      {days.size > 0 && (
        <div className="fgl-days">
          {[...days.entries()].map(([day, list]) => (
            <div key={day}>
              <h3>{day}</h3>
              <ul className="fgl-rows">
                {list.map(trial => (
                  <li key={trial.id}>
                    {formatTrialLabel({ name: trial.name, trialNumber: trial.trialNumber })}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      )}
      {notes.map(note => (
        <div key={note.label}>
          <h3>{note.label}</h3>
          <p className="fgl-prose">{note.value}</p>
        </div>
      ))}
    </GuideSection>
  );
}
