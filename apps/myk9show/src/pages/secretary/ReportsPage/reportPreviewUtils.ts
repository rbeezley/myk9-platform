import type React from 'react';
import { REPORT_EMPTY_ATTR } from './reportPreviewFrame';

/** Why a print request did or did not reach the browser dialog. */
export type PrintIframeResult = 'printed' | 'not-ready' | 'empty' | 'no-frame';

/**
 * Triggers the browser print dialog for the contents of the given iframe.
 * `'no-frame'`: the preview shows a notice or an
 * error where the page would be. `'not-ready'`: the preview has not rendered yet. `'empty'`: it rendered and
 * has nothing to print (every form skipped, MYK9-2738). The caller gives calm,
 * honest feedback instead of a silent no-op on tapping Print.
 */
export function printIframe(
  iframeRef: React.RefObject<HTMLIFrameElement | null>
): PrintIframeResult {
  const iframe = iframeRef.current;
  if (!iframe) return 'no-frame';
  // MYK9-2721: whitespace is not content (a selection whose every form was skipped renders none).
  // The PDF-backed reports (check-in sheet, scoresheet) point the iframe at a
  // `blob:` object URL instead of writing markup into `contentDocument` — the
  // browser's native PDF viewer owns that document, so `body.innerHTML` is
  // not a meaningful "has content" signal for it.
  const hasPdfContent = iframe.src?.startsWith('blob:') ?? false;
  const hasMarkupContent = Boolean(iframe.contentDocument?.body?.innerHTML?.trim());
  // ReportPreview marks a built-but-empty write: the renderer wraps even empty
  // markup in a document shell, so its body can be blank.
  if (!hasPdfContent && iframe.getAttribute(REPORT_EMPTY_ATTR) === 'true') return 'empty';
  if (!hasPdfContent && !hasMarkupContent) return 'not-ready';
  iframe.contentWindow?.print();
  return 'printed';
}

/**
 * Saves the PDF the preview frame is showing, so the download is the pages the preview and Print
 * have (MYK9-3818). Same verdicts as `printIframe`; `'printed'` means the file was handed over.
 */
export function downloadIframePdf(
  iframeRef: React.RefObject<HTMLIFrameElement | null>,
  filename: string
): PrintIframeResult {
  if (!iframeRef.current) return 'no-frame';
  const src = iframeRef.current.src;
  if (!src.startsWith('blob:')) return 'not-ready';
  const link = document.createElement('a');
  link.href = src;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  return 'printed';
}

/** A print() call that takes this long blocked on the dialog, so its return means it closed. */
const BLOCKING_PRINT_MS = 250;

/**
 * Opens the browser print dialog for the iframe and resolves `true` once it has CLOSED, or
 * `false` right away when there is nothing to print yet.
 *
 * `afterprint` on an iframe is unreliable outside Chrome, so the dialog counts as closed on
 * whichever comes first: `afterprint` (on the frame or the window), `print()` returning after it
 * blocked on the dialog (Chrome and Safari), or the window regaining focus. Resolving is
 * idempotent, so a caller records once. None of these tells printed from cancelled, so a caller
 * that records "printed" must keep that record visible and one click to undo.
 */
export async function printIframeAndWait(
  iframeRef: React.RefObject<HTMLIFrameElement | null>
): Promise<boolean> {
  const frameWindow = iframeRef.current?.contentWindow;
  if (!frameWindow) return false;
  return new Promise<boolean>(resolve => {
    let settled = false;
    const finish = (printed: boolean) => {
      if (settled) return;
      settled = true;
      frameWindow.removeEventListener('afterprint', onClosed);
      window.removeEventListener('afterprint', onClosed);
      window.removeEventListener('focus', onClosed);
      resolve(printed);
    };
    const onClosed = () => finish(true);
    frameWindow.addEventListener('afterprint', onClosed);
    window.addEventListener('afterprint', onClosed);
    window.addEventListener('focus', onClosed);
    const startedAt = performance.now();
    if (printIframe(iframeRef) !== 'printed') {
      finish(false);
      return;
    }
    if (performance.now() - startedAt >= BLOCKING_PRINT_MS) finish(true);
  });
}
