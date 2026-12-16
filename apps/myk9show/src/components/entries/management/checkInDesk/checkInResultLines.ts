import { countLabel } from '@/utils/pluralize';

/** What is left after a check-in, in the secretary's words (MYK9-2963). */
function checkInLeft(dogsStillWaiting: number): string {
  return dogsStillWaiting === 0
    ? 'No other dogs are ready to check in.'
    : `${countLabel(dogsStillWaiting, 'dog')} still waiting.`;
}

/**
 * The button label on one dog's card: how many of today's runs the tap checks in. The dog's name
 * is already the card's heading, so it stays out of the visible label and is in the accessible one.
 */
export function checkInDogLabel(runs: number): string {
  return `Check in ${countLabel(runs, 'run')} today`;
}

/** The accessible name: the visible label first, then which dog (WCAG label-in-name). */
export function checkInDogAriaLabel(dogName: string, runs: number): string {
  return `${checkInDogLabel(runs)}, ${dogName}`;
}

/** After one dog is checked in: "Rex checked in for 3 runs today. 2 dogs still waiting." */
export function checkedInDogLine(dogName: string, runs: number, dogsStillWaiting: number): string {
  return `${dogName} checked in for ${countLabel(runs, 'run')} today. ${checkInLeft(dogsStillWaiting)}`;
}

/** After "Check in all": "4 dogs checked in for 9 runs today. Everyone listed is checked in." */
export function checkedInAllLine(dogs: number, runs: number, dogsStillWaiting: number): string {
  return `${countLabel(dogs, 'dog')} checked in for ${countLabel(runs, 'run')} today. ${checkInLeft(dogsStillWaiting)}`;
}

/** The entry form's "Check in all" button. */
export function checkInAllRunsLabel(runs: number): string {
  return runs === 1 ? 'Check in 1 run today' : `Check in all ${runs} runs today`;
}

/** After the entry form's "Check in all": what changed, and that nothing is left on this form. */
export function formCheckedInLine(exhibitorName: string, runs: number): string {
  return `${countLabel(runs, 'run')} checked in for ${exhibitorName}. No other runs are ready to check in.`;
}
