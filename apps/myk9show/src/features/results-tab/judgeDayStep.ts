import type { JudgeRecord } from '@/features/show-map/cockpit/trialPacket/judgeRecord';

/**
 * Where one judge's day stands (MYK9-2693 D5): still judging, ready to print for initials, printed
 * and waiting for the initials to be recorded, or initialled. "Printed" is this page's memory of a
 * finished packet print, so after a reload a printed day reads ready to print again.
 */
export type JudgeDayStep = 'so-far' | 'for-initials' | 'record' | 'initialled';

export function judgeDayStep(record: JudgeRecord, printed: boolean): JudgeDayStep {
  if (record.ready) return 'initialled';
  if (!record.review.done) return 'so-far';
  return printed ? 'record' : 'for-initials';
}
