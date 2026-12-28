import { jsPDF } from 'jspdf';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import qrcode from 'qrcode-generator';

import { getTrialTimezone } from '@/features/registries';
import { getReportById } from '@/lib/reports/reportRegistry';
import { getJudgeJoinUrl } from '@/utils/passcodes';

import { assembleJudgePacketPdf } from '../../../../../../../supabase/functions/_shared/trialPacket/renderer/judgePacketPdf.ts';
import type { CollatedTrialPacket, TrialPacketJudge } from './collateTrialPacket';
import { PACKET_REPORT_IDS } from './packetReports';

/** One class's sheets: the very output the single-class print builds for that class. */
export function buildClassSheetParts(
  judgeClass: TrialPacketJudge['classes'][number]
): Promise<Uint8Array[]> {
  return Promise.all(
    PACKET_REPORT_IDS.map(async reportId => {
      const report = getReportById(reportId);
      const bytes = await report?.buildPdf?.(judgeClass.dataSet, report.defaultSort ?? 'run-order');
      if (!bytes) throw new Error(`${reportId} cannot be built as a PDF`);
      return bytes;
    })
  );
}

/** The join link's QR modules for the cover sheet (MYK9-3705). */
export function buildJoinQr(code: string): boolean[][] {
  const qr = qrcode(0, 'M');
  qr.addData(getJudgeJoinUrl(code));
  qr.make();
  const size = qr.getModuleCount();
  return Array.from({ length: size }, (_, row) =>
    Array.from({ length: size }, (_, column) => qr.isDark(row, column))
  );
}

/** The cover sheet, then each class's sheets, as one PDF with the packet footer on every page. */
export async function buildJudgePacketPdf(
  packet: CollatedTrialPacket,
  judge: TrialPacketJudge,
  showName: string,
  printedAt: Date = new Date(),
  joinCode: string | null = null
): Promise<Uint8Array> {
  return assembleJudgePacketPdf({
    pdfLib: { PDFDocument, StandardFonts, rgb },
    JsPdf: jsPDF,
    packet,
    judge,
    showName,
    classParts: (await Promise.all(judge.classes.map(buildClassSheetParts))).flat(),
    printedAt,
    timeZone: getTrialTimezone(packet.trial),
    ...(joinCode ? { join: { code: joinCode, qr: buildJoinQr(joinCode) } } : {}),
  });
}
