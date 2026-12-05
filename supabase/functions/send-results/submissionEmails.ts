// Server-side map: organization:sportType → submission email.
// The client cannot override this, which prevents email redirection abuse.
// The on-screen address comes from the AKC formatter in @myk9/secretary;
// apps/myk9show/src/pages/secretary/ResultsSubmissionPage/submissionEmail.parity.test.ts
// pins the two together (MYK9-2095).
export const SUBMISSION_EMAILS: Readonly<Record<string, string>> = {
  // AKC Scent Work regulations: "Regular Trial results can be sent via email to: eresults@akc.org".
  'AKC:scent_work': 'eresults@akc.org',
};
