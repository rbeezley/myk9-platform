import { plural } from './usePacketFrame';

/**
 * S22 (MYK9-3190): the count beside the print button is for what that button prints, and the other
 * part is named separately, so "3 reports" never silently includes the registry forms.
 */
export function printLine(part: 'reports' | 'forms', reports: number, forms: number): string {
  const printing =
    part === 'reports'
      ? `Print ${plural(reports, 'report', 'reports')}`
      : `Print ${plural(forms, 'registry form', 'registry forms')}`;
  const other = part === 'reports' ? forms : reports;
  if (other === 0) return printing;
  const otherText =
    part === 'reports'
      ? `${plural(forms, 'registry form', 'registry forms')} available separately`
      : `${plural(reports, 'report', 'reports')} available separately`;
  return `${printing}. ${otherText}`;
}
