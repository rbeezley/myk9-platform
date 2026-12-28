export const ASCA_SCENT_DETECTION_GROSS_RECEIPTS_FIELDS = {
  clubName: 'Name of Affiliate Club.0',
  eventDates: 'Event Dates',
  eventLocation: 'Event Location',
  totalDues: 'Total Event Dues',
} as const;

/** The form has eight numbered trial slots. The generic names below were read off the template. */
export const ASCA_GROSS_RECEIPTS_TRIAL_SLOTS = Array.from({ length: 8 }, (_, i) => ({
  runs: `T${i + 1}`,
  dues: `Text7.${i % 4}.${i < 4 ? 1 : 3}`,
  date: `Text3.0.${i}`,
  time: `Text4.0.${i}`,
  judge: `Text5.0.${i}`,
  secondJudge: `Text6.0.${i}`,
  sanction: `Text8.0.${i}`,
}));

export const ASCA_SCENT_DETECTION_GROSS_RECEIPTS_REQUIRED_FIELDS = [
  ASCA_SCENT_DETECTION_GROSS_RECEIPTS_FIELDS.clubName,
  ASCA_SCENT_DETECTION_GROSS_RECEIPTS_FIELDS.eventDates,
] as const;
