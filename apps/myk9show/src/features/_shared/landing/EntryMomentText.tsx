import type { LandingEntryMomentLabels } from './entryWindowLabels';

const NO_BREAK: React.CSSProperties = { whiteSpace: 'nowrap' };

/**
 * "Dec 5, 2026 at 8:00 AM CST" (or "Friday, December 5, 2026 at 8:00 AM CST" with `dayStyle`
 * long) for a particulars row (MYK9-3288). The time names the show's zone, as the signed-in quick
 * facts do, and stays on one line, so a narrow phone never splits "11:59 PM" from its zone.
 */
export function EntryMomentText({
  moment,
  dayStyle = 'short',
}: {
  moment: LandingEntryMomentLabels;
  dayStyle?: 'short' | 'long';
}) {
  return (
    <>
      <span>{dayStyle === 'long' ? moment.longDay : moment.shortDay} at</span>{' '}
      <span style={NO_BREAK}>{moment.clockWithZone}</span>
    </>
  );
}
