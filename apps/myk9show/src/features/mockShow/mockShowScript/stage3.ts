/** Stage 3 of the script. Words are the owner's; keep them in step with docs/operations/mock-show-test-sheet.md. */
import type { MockShowStage } from './types';

export const STAGE_3: MockShowStage = {
  title: 'Stage 3: Finish the show and talk (task 12)',
  intro: 'You close the show, then half an hour with Richard on Zoom.',
  tasks: [
    {
      number: 12,
      name: 'Finish the show',
      steps: [
        {
          id: '12.1',
          text: 'Find the list of what is left to finish the show, and work through each line.',
          shouldSee: 'nothing left open.',
        },
        {
          id: '12.2',
          text: 'Count the money yourself: checks, cash, card and refunds. Then open the Reports tab and print the Financial Report.',
          shouldSee:
            'the same totals in its Payment Method Breakdown. Card payments are listed as Online. In a practice show held before its dates, the close page shows $0 for money taken during the show. That is expected.',
        },
        {
          id: '12.3',
          text: 'Print the reports you would keep or post after a show.',
          shouldSee:
            'everything you would normally print from Access. Write down anything missing.',
        },
        {
          id: '12.4',
          text: 'Get the file or report your registry needs. Download it or print it. Do not send it.',
          shouldSee: 'the right trials and the right number of dogs.',
        },
        {
          id: '12.5',
          text: 'Close the show.',
          shouldSee: 'the show marked as closed.',
        },
        {
          id: '12.6',
          text: 'Answer the three questions below, then go through them with Richard.',
        },
      ],
    },
  ],
};
