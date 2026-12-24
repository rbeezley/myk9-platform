// The licensing lines every confirmation email style prints (MYK9-3488). Deno-free.

/** A trial the email lists runs in: its label, its day, and the number saved on it. */
export interface LicensedTrial {
  label: string;
  day: string;
  eventNumber: string | null | undefined;
}

/**
 * The registry's licence line, then the saved event numbers. One bare line when every trial has
 * the same number; else each numbered trial is named, with its day when two share a name. A
 * trial with no saved number gets no line.
 */
export function licensingLines(
  licenseLanguage: string,
  trials: readonly LicensedTrial[]
): string[] {
  const numbered = trials
    .map(trial => ({ ...trial, eventNumber: trial.eventNumber?.trim() ?? '' }))
    .filter(trial => trial.eventNumber);
  const first = numbered[0]?.eventNumber;
  if (!first) return [licenseLanguage];
  if (numbered.length === trials.length && numbered.every(trial => trial.eventNumber === first)) {
    return [licenseLanguage, `Event number ${first}`];
  }
  return [
    licenseLanguage,
    ...numbered.map(trial => {
      const shared = trials.filter(other => other.label === trial.label).length > 1;
      const name = shared && trial.day ? `${trial.label}, ${trial.day}` : trial.label;
      return `Event number for ${name}: ${trial.eventNumber}`;
    }),
  ];
}
