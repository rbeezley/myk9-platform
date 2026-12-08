/**
 * The support question bank (docs/support/question-bank.md), as data, so the Support Inbox tag
 * picker and the weekly digest (MYK9-2398) read one list. `questionBank.test.ts` fails when this
 * file drifts from the markdown, so edit the markdown and update this list to match.
 *
 * `targetArtifact` is the bank's "Target artifact" cell; '' means the bank has none written yet
 * (the deeper-question tables carry notes instead).
 */
export interface QuestionBankEntry {
  id: string;
  question: string;
  targetArtifact: string;
}

export const QUESTION_BANK: readonly QuestionBankEntry[] = [
  {
    id: 'S-01',
    question: 'How do I create a show?',
    targetArtifact: 'KB: `create-a-show.md`, Secretary Guide § Setup',
  },
  {
    id: 'S-02',
    question: 'How do I add classes to a trial?',
    targetArtifact: 'Secretary Guide § Setup (wizard step 3)',
  },
  {
    id: 'S-03',
    question: 'How do I approve an entry?',
    targetArtifact: 'KB: `approve-entries.md`, Secretary Guide § Entry Management',
  },
  {
    id: 'S-04',
    question: 'How do I add a mail-in entry?',
    targetArtifact: 'Secretary Guide § Entry Management',
  },
  {
    id: 'S-05',
    question: 'How do I record payment for a check I received?',
    targetArtifact: 'Secretary Guide § Entry Management',
  },
  {
    id: 'S-06',
    question: 'How do I print scoresheets before the show?',
    targetArtifact: 'KB: `print-scoresheets.md`, Secretary Guide § Reports',
  },
  {
    id: 'S-07',
    question: 'How do I handle a scratch on show day?',
    targetArtifact: 'KB: `handle-a-scratch.md`, Secretary Guide § Show Day',
  },
  {
    id: 'S-08',
    question: 'How do I handle a move-up?',
    targetArtifact: 'KB: `handle-move-up.md`, Secretary Guide § Show Day',
  },
  {
    id: 'S-09',
    question: 'How do I submit results to AKC?',
    targetArtifact: 'KB: `submit-akc-results.md`, Secretary Guide § Closeout',
  },
  {
    id: 'S-10',
    question: 'How do I release results so exhibitors can see them?',
    targetArtifact: 'Secretary Guide § Closeout → Results Control',
  },
  {
    id: 'S-11',
    question: 'How do I print result labels for the ribbons?',
    targetArtifact: 'Secretary Guide § Reports',
  },
  {
    id: 'S-12',
    question: "The entry count on the dashboard doesn't match the Entry Management page",
    targetArtifact: 'KB: `entry-count-mismatch.md` → macro',
  },
  {
    id: 'S-13',
    question: 'How do I add a late entry / walk-in on show day?',
    targetArtifact: 'Secretary Guide § Show Day',
  },
  {
    id: 'S-14',
    question: 'How do I send a message / announcement to all exhibitors?',
    targetArtifact: 'KB: `send-announcement.md`',
  },
  {
    id: 'E-01',
    question: 'How do I enter a show?',
    targetArtifact: 'KB: `enter-a-show.md`, Exhibitor Guide § Entry',
  },
  {
    id: 'E-02',
    question: "I paid but I can't see my entry anywhere",
    targetArtifact: 'KB: `entry-not-showing.md`, macro M-03',
  },
  {
    id: 'E-03',
    question: 'My entry says Pending — did it go through?',
    targetArtifact: 'KB: `entry-status.md`',
  },
  {
    id: 'E-04',
    question: 'How do I add a dog to my account?',
    targetArtifact: 'KB: `add-a-dog.md`',
  },
  { id: 'E-05', question: 'How do I check in on show day?', targetArtifact: 'KB: `check-in.md`' },
  { id: 'E-06', question: 'Where do I see my results?', targetArtifact: 'KB: `view-results.md`' },
  {
    id: 'E-07',
    question: "I can't log in / I forgot my password",
    targetArtifact: 'KB: `cant-sign-in.md`',
  },
  {
    id: 'E-08',
    question: 'The app says Offline — is something wrong?',
    targetArtifact: 'KB: `offline-mode.md`',
  },
  {
    id: 'E-09',
    question: 'Where do I see the run order?',
    targetArtifact: 'KB: `find-run-order.md`',
  },
  { id: 'E-10', question: 'How do I see what I paid?', targetArtifact: 'KB: `my-payments.md`' },
  {
    id: 'T-01',
    question: 'How do we set up to receive payments from our shows?',
    targetArtifact: '`docs/operations/stripe-treasurer-guide.md`, KB: `stripe-onboarding.md`',
  },
  {
    id: 'T-02',
    question: 'When will we get paid for the show?',
    targetArtifact: 'KB: `payout-timing.md`, `docs/operations/stripe-treasurer-guide.md`',
  },
  {
    id: 'T-03',
    question: 'Stripe is asking for my SSN / bank info — is this normal?',
    targetArtifact: 'Macro M-08, KB: `stripe-onboarding.md`',
  },
  { id: 'S-15', question: 'How do I put someone on the waitlist?', targetArtifact: '' },
  {
    id: 'S-16',
    question: 'How do I offer a waitlist spot when someone scratches?',
    targetArtifact: '',
  },
  { id: 'S-17', question: 'How do I reorder the run order?', targetArtifact: '' },
  { id: 'S-18', question: 'How do I assign rings to classes?', targetArtifact: '' },
  {
    id: 'S-19',
    question: 'How do I delete a show / trial / class I created by mistake?',
    targetArtifact: '',
  },
  { id: 'S-20', question: 'How do I close out the show and archive it?', targetArtifact: '' },
  { id: 'S-21', question: "The AKC XML won't generate / is missing dogs", targetArtifact: '' },
  { id: 'S-22', question: 'How do I generate the Judge Certification report?', targetArtifact: '' },
  {
    id: 'S-23',
    question: 'How do I add a judge or official after the show is created?',
    targetArtifact: '',
  },
  {
    id: 'S-24',
    question: 'How do I edit entry fees after publishing the show?',
    targetArtifact: '',
  },
  { id: 'S-25', question: 'Where do I see entries for just one class?', targetArtifact: '' },
  {
    id: 'S-26',
    question: "An exhibitor says they paid but I don't see a payment",
    targetArtifact: '',
  },
  {
    id: 'S-27',
    question: 'How do I mark a dog absent (no-show) without scratching?',
    targetArtifact: '',
  },
  { id: 'E-11', question: 'I entered the wrong class — can I change it?', targetArtifact: '' },
  { id: 'E-12', question: 'How do I enter more than one dog?', targetArtifact: '' },
  { id: 'E-13', question: 'My result says NQ — what does that mean?', targetArtifact: '' },
  { id: 'E-14', question: 'I got a Q — does it count toward my title?', targetArtifact: '' },
  { id: 'E-15', question: "Where do I see my dog's title progress?", targetArtifact: '' },
  {
    id: 'E-16',
    question: 'The show I want to enter says Closed — can I still get in?',
    targetArtifact: '',
  },
  { id: 'E-17', question: 'I need to withdraw my entry — how do I do that?', targetArtifact: '' },
  { id: 'E-18', question: 'I got a refund — where do I see it?', targetArtifact: '' },
  { id: 'E-19', question: "The app isn't loading / is very slow", targetArtifact: '' },
  { id: 'E-20', question: "I can't find the show I entered", targetArtifact: '' },
  {
    id: 'T-04',
    question: 'Stripe says our account is under review — what do we do?',
    targetArtifact: '',
  },
  { id: 'T-05', question: "We didn't receive our payout — where did it go?", targetArtifact: '' },
  {
    id: 'T-06',
    question: 'A club member needs to be removed from our account',
    targetArtifact: '',
  },
  { id: 'T-07', question: 'How do we update our bank account info in Stripe?', targetArtifact: '' },
  {
    id: 'T-08',
    question: 'Can we charge a different entry fee for our shows vs. others?',
    targetArtifact: '',
  },
  { id: 'T-09', question: 'What does the platform fee cover?', targetArtifact: '' },
  {
    id: 'T-10',
    question: 'We did a refund — how does that affect our payout?',
    targetArtifact: '',
  },
];

/** The tag a ticket gets when the bank has no entry for its question. */
export const NEW_QUESTION_TAG = 'new';

const BANK_BY_ID = new Map(QUESTION_BANK.map(entry => [entry.id, entry]));

export function findQuestionBankEntry(tag: string): QuestionBankEntry | undefined {
  return BANK_BY_ID.get(tag);
}

export function isValidQuestionTag(tag: string): boolean {
  return tag === NEW_QUESTION_TAG || BANK_BY_ID.has(tag);
}
