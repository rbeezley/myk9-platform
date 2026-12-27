/** Text helpers shared by the packet renderer and the quarter score sheet. */
import type { PacketPdfDocument } from './buildEmergencyTrialPacketPdf.ts';

export function fitTextToWidth(doc: PacketPdfDocument, value: string, width: number): string {
  if (doc.getTextWidth(value) <= width) return value;
  let fitted = value;
  while (fitted.length > 1 && doc.getTextWidth(`${fitted}...`) > width) {
    fitted = fitted.slice(0, -1);
  }
  return `${fitted}...`;
}
