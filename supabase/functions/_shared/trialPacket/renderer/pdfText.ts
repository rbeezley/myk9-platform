/** Text helpers shared by the packet renderer and the quarter score sheet. */
import type { PacketPdfDocument } from './buildEmergencyTrialPacketPdf.ts';

/**
 * The largest size from `maxPt` down to `minPt` at which `value` fits `width`. Uses the font
 * already set, and leaves the returned size set.
 */
export function fitFontSize(
  doc: PacketPdfDocument,
  value: string,
  width: number,
  maxPt: number,
  minPt: number
): number {
  let pt = maxPt;
  for (; pt > minPt; pt -= 1) {
    doc.setFontSize(pt);
    if (doc.getTextWidth(value) <= width) return pt;
  }
  doc.setFontSize(minPt);
  return minPt;
}

export function fitTextToWidth(doc: PacketPdfDocument, value: string, width: number): string {
  if (doc.getTextWidth(value) <= width) return value;
  let fitted = value;
  while (fitted.length > 1 && doc.getTextWidth(`${fitted}...`) > width) {
    fitted = fitted.slice(0, -1);
  }
  return `${fitted}...`;
}
