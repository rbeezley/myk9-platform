/** Stage 2 of the script. Words are the owner's; keep them in step with docs/operations/mock-show-test-sheet.md. */
import type { MockShowStage } from './types';

export const STAGE_2: MockShowStage = {
  title: 'Stage 2: Practice show day (tasks 8 to 11)',
  intro:
    'About two hours. You at the desk and your helper as the judge. Richard watches on Zoom while you share the laptop screen, and stays quiet. The real scoresheets from the past show are the scores.',
  tasks: [
    {
      number: 8,
      name: 'Score one class at Ringside on a phone',
      steps: [
        {
          id: '8.1',
          text: 'On the laptop, turn Wi-Fi off. Open the entry forms and the Show Desk. Then turn Wi-Fi back on. Zoom will drop while it is off, so tell Richard first.',
          shouldSee: "everything open without the internet, with owners' names showing.",
        },
        {
          id: '8.2',
          text: 'At the check-in desk, check in the dogs for your first class.',
          shouldSee: 'each dog marked as checked in.',
        },
        {
          id: '8.3',
          text: 'Mark one dog absent, and pull one dog as if it scratched at check-in.',
          shouldSee: 'both listed as not running.',
        },
        {
          id: '8.4',
          text: 'Add one late entry at the desk, paid in cash. Write down the fee it asks for.',
          shouldSee:
            'the dog join the class, at the day-of-show fee if entries have closed or it is show day.',
        },
        {
          id: '8.5',
          text: "Your helper opens Ringside on the phone and types in the judge's access code.",
          shouldSee: "that judge's classes and no one else's.",
        },
        {
          id: '8.6',
          text: 'Your helper scores the first half of the class from the real scoresheets: time, faults, qualified or not. Include one dog that did not qualify, with its reason.',
          shouldSee: 'each dog marked as scored on the phone, and the same on the laptop.',
        },
        {
          id: '8.7',
          text: 'Your helper switches the phone to airplane mode and scores two more dogs.',
          shouldSee: 'the scores kept on the phone and shown as not sent yet.',
        },
        {
          id: '8.8',
          text: 'Switch airplane mode off.',
          shouldSee: 'the scores send on their own and appear on the laptop.',
        },
        {
          id: '8.9',
          text: 'Score the rest of the class.',
          shouldSee: 'the class shown as finished on the phone and at the Show Desk.',
        },
      ],
    },
    {
      number: 9,
      name: 'Correct one score',
      steps: [
        {
          id: '9.1',
          text: 'Your helper reopens one saved score to correct it.',
          shouldSee: 'the sheet open with exactly what was saved.',
        },
        {
          id: '9.2',
          text: 'Change the time and save.',
          shouldSee: 'the new time in place of the old, and the placements change if they should.',
        },
      ],
    },
    {
      number: 10,
      name: 'Score one class on paper',
      steps: [
        {
          id: '10.1',
          text: 'Switch your second class to paper scoring.',
          shouldSee: 'Scores on paper chosen when you open the class again.',
        },
        {
          id: '10.2',
          text: 'Your helper copies the real scores onto the scoresheets you printed.',
        },
        {
          id: '10.3',
          text: 'You key those results in from the paper.',
          shouldSee: 'each dog scored and the class shown as finished.',
        },
      ],
    },
    {
      number: 11,
      name: 'Check the results',
      steps: [
        {
          id: '11.1',
          text: 'Compare first to fourth place in both classes with the placements Access gave you.',
          shouldSee:
            'the same dogs in the same places. If not, write down the class, the dog and both answers.',
        },
        {
          id: '11.2',
          text: 'Look at the absent, pulled and withdrawn dogs.',
          shouldSee: 'no score and no place for any of them.',
        },
        {
          id: '11.3',
          text: 'Release the results. Then, as the exhibitor on a phone, look up your dog.',
          shouldSee: "the dog's result and its place.",
        },
        {
          id: '11.4',
          text: 'Send the judge their record of the day.',
          shouldSee: 'it arrive at your own address, listing the classes that judge scored.',
        },
        {
          id: '11.5',
          text: 'Print the results for one class. Send Richard a photo.',
          shouldSee: 'a page you would be happy to post at a show.',
        },
      ],
    },
  ],
};
