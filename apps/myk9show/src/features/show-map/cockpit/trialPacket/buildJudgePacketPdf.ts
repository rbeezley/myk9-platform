import { jsPDF } from 'jspdf';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

import { getTrialTimezone } from '@/features/registries';
import { getReportById } from '@/lib/reports/reportRegistry';

import { assembleJudgePacketPdf } from '../../../../../../../supabase/functions/_shared/trialPacket/renderer/judgePacketPdf.ts';
import type { CollatedTrialPacket, TrialPacketJudge } from './collateTrialPacket';
import { buildJoinQr } from './joinQr';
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

/** The cover sheet, then each class's sheets, as one PDF with the packet footer on every page. */
export async function buildJudgePacketPdf(
  packet: CollatedTrialPacket,
  judge: TrialPacketJudge,
  showName: string,
  printedAt: Date = new Date(),
  joinCode: string | null = null
): Promise<Uint8Array> {
  const qr = joinCode ? buildJoinQr(joinCode) : null;
  return assembleJudgePacketPdf({
    pdfLib: { PDFDocument, StandardFonts, rgb },
    JsPdf: jsPDF,
    packet,
    judge,
    showName,
    classParts: (await Promise.all(judge.classes.map(buildClassSheetParts))).flat(),
    printedAt,
    timeZone: getTrialTimezone(packet.trial),
    ...(joinCode && qr ? { join: { code: joinCode, qr } } : {}),
  });
}
