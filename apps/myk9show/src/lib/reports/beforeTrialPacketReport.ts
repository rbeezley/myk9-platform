import type { ReportDefinition } from './types';

/**
 * MYK9-3424: listed with the reports so it can be found there, but it is not a page of its own:
 * choosing it lists the trials, and each opens the Show Desk's packet panel.
 */
export const BEFORE_TRIAL_PACKET_REPORT_ID = 'before-trial-packet';

export const beforeTrialPacketReport: ReportDefinition = {
  id: BEFORE_TRIAL_PACKET_REPORT_ID,
  printsBeforeDownload: true,
  name: 'Before-trial packet',
  phase: 'before',
  scopes: ['trial'],
  sortOptions: [],
  defaultSort: 'run-order',
  component: () => null,
  enabled: true,
  rendersWithoutEntries: true,
};
