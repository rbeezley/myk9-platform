import type { RefObject } from 'react';
import { toast } from 'sonner';

import type { PaperworkDescriptor } from '@/features/show-map/cockpit/paperworkPrintState';
import { recordPaperworkPrinted } from '@/features/show-map/cockpit/paperworkPrintActions';
import { formatClassLabel } from '@/lib/utils';

import { blockedPrintMessage, type PrintReadiness } from './reportReadinessCopy';
import { downloadIframePdf, printIframe } from './reportPreviewUtils';
import { formatTrialOptionLabel } from './trialOptionLabel';

interface ReportPrintActionInput {
  reportType: string;
  judgeBlock: string | null | undefined;
  printReadiness: PrintReadiness;
  judgeDayNotFoundMessage: string | null | undefined;
  iframeRef: RefObject<HTMLIFrameElement | null>;
  paperworkDescriptor: PaperworkDescriptor | null;
  printStatusKnown: boolean;
  printStatusUnavailable: boolean;
  printState: unknown;
  user: Parameters<typeof recordPaperworkPrinted>[0]['user'] | null | undefined;
  /** What Download PDF names its file after. */
  showName: string | null | undefined;
  /** The picked trial and class; absent for All Trials and All Classes. */
  trial: Parameters<typeof formatTrialOptionLabel>[0] | undefined;
  classData: { name: string; element: string; level: string; section: string } | undefined;
  layout: string;
}

const STILL_BUILDING = 'Still building the preview. It will be ready in a moment.';

const NO_SHEET = 'There is no sheet yet. The preview below says why.';

/** The name Download PDF saves the previewed sheet under. */
function sheetPdfFilename({ showName, trial, classData, layout }: ReportPrintActionInput): string {
  const parts = [
    'score-sheets',
    showName,
    trial && formatTrialOptionLabel(trial),
    classData &&
      formatClassLabel(classData.element, classData.level, classData.name, classData.section),
    layout === 'full' ? '' : layout,
  ];
  const slug = parts
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${slug}.pdf`;
}

/**
 * The Reports page's Print button (moved out of the page, MYK9-3251, unchanged). Every guard runs
 * before the browser's print dialog, and a print is offered for recording, never assumed.
 */
export function useReportPrintAction(input: ReportPrintActionInput) {
  const confirmPrinted = async (descriptor: PaperworkDescriptor) => {
    if (!input.user || !input.printStatusKnown || !input.printState) {
      toast.error('Print status is unavailable. Restart the app before recording it printed.');
      return;
    }
    try {
      await recordPaperworkPrinted({
        descriptor,
        user: input.user,
        message: 'Marked as printed.',
        undoReason: 'Undid print confirmation',
        undoFailureMessage: 'Could not undo that. The packet is still marked printed.',
      });
    } catch {
      toast.error('Could not save that. Nothing was recorded, so try marking it printed again.');
    }
  };

  // What stops paper from leaving the app, by Print or by Download.
  const blocked = (): boolean => {
    // MYK9-1854: an official AKC form never prints while a class has no judge.
    if (input.judgeBlock) {
      toast(input.judgeBlock);
      return true;
    }
    // Check the DATA before the iframe. A paused query renders an empty report
    // whose iframe body is non-empty, so printIframe() happily returns true and
    // the secretary gets a roster with no dogs on it.
    //
    // Armband labels are exempt (see blockedPrintMessage).
    const blockedMessage = blockedPrintMessage(input.reportType, input.printReadiness);
    if (blockedMessage) {
      toast(blockedMessage);
      return true;
    }
    // A linked judge day that is not in this show would print an empty catalog (MYK9-1036).
    if (input.judgeDayNotFoundMessage) {
      toast(input.judgeDayNotFoundMessage);
      return true;
    }
    return false;
  };

  const handleDownload = () => {
    if (blocked()) return;
    const result = downloadIframePdf(input.iframeRef, sheetPdfFilename(input));
    if (result !== 'printed') {
      toast(result === 'no-frame' ? NO_SHEET : STILL_BUILDING);
      return;
    }
    toast.success('PDF downloaded');
  };

  const handlePrint = () => {
    if (blocked()) return;
    const printResult = printIframe(input.iframeRef);
    if (printResult === 'empty') {
      toast('There are no eligible entries to print for this selection.');
      return;
    }
    if (printResult === 'no-frame') {
      toast(NO_SHEET);
      return;
    }
    if (printResult === 'not-ready') {
      toast(STILL_BUILDING);
      return;
    }
    // Offered, not demanded. window.print() reports nothing back -- not whether
    // a printer was chosen, not whether the secretary pressed Escape -- so a
    // modal raised here asks "Did the Check-in Sheet print correctly?" about
    // paper that may not exist, which is the confirmation-dialog-for-a-routine-
    // action that docs/INTENT.md names as a secretary anti-pattern. A toast
    // makes the same record available and costs nothing to ignore.
    //
    // The packet panel's "Mark printed" button still opens the dialog, and
    // should: there the secretary asked for it.
    if (input.paperworkDescriptor) {
      const descriptor = input.paperworkDescriptor;
      if (!input.printStatusKnown || !input.printState) {
        toast(
          input.printStatusUnavailable
            ? 'Print dialog opened. Restart the app before recording it printed because print status is unavailable.'
            : 'Print dialog opened. Wait for print status to finish loading before recording it printed.'
        );
        return;
      }
      // "Print dialog opened", not "Sent to your printer" -- the comment above
      // says window.print() reports nothing back, so claiming it printed would
      // assert the very thing that is unknowable.
      toast('Print dialog opened.', {
        action: {
          label: 'Mark printed',
          onClick: () => void confirmPrinted(descriptor),
        },
      });
    }
  };

  return { handlePrint, handleDownload };
}
