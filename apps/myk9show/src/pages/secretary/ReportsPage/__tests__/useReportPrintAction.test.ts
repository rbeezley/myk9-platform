import { renderHook } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useReportPrintAction } from '../useReportPrintAction';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

type Input = Parameters<typeof useReportPrintAction>[0];

function sheetFrame(): HTMLIFrameElement {
  const iframe = document.createElement('iframe');
  iframe.src = 'blob:http://localhost/sheet';
  return iframe;
}

const actions = (overrides: Partial<Input>) =>
  renderHook(() =>
    useReportPrintAction({
      reportType: 'scoresheet',
      judgeBlock: null,
      printReadiness: { state: 'ready' } as Input['printReadiness'],
      judgeDayNotFoundMessage: null,
      iframeRef: { current: sheetFrame() },
      paperworkDescriptor: null,
      printStatusKnown: true,
      printStatusUnavailable: false,
      printState: null,
      user: null,
      showName: 'Spring Trial',
      trialId: 'all',
      classId: 'all',
      layout: 'full',
      ...overrides,
    })
  ).result.current;

describe('useReportPrintAction Download PDF (MYK9-3818)', () => {
  const names: string[] = [];

  beforeEach(() => {
    names.length = 0;
    vi.mocked(toast).mockClear();
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement
    ) {
      names.push(this.download);
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  // Two same-day trials can share a name and a number, so only the id can tell them apart.
  it('names the file after the show, the size and the picked trial or class', () => {
    actions({}).handleDownload();
    actions({ trialId: '1111aaaa-0000' }).handleDownload();
    actions({ trialId: '2222bbbb-0000' }).handleDownload();
    actions({ trialId: '2222bbbb-0000', classId: '3333cccc-0000' }).handleDownload();
    actions({ trialId: '2222bbbb-0000', layout: 'akc-half' }).handleDownload();

    expect(names).toEqual([
      'score-sheets-spring-trial.pdf',
      'score-sheets-spring-trial-1111aaaa.pdf',
      'score-sheets-spring-trial-2222bbbb.pdf',
      'score-sheets-spring-trial-3333cccc.pdf',
      'score-sheets-spring-trial-akc-half-2222bbbb.pdf',
    ]);
  });

  // With no frame the preview is showing why it has no sheet: it is not on its way.
  it.each(['handleDownload', 'handlePrint'] as const)(
    'does not promise a sheet that failed to build: %s',
    action => {
      actions({ iframeRef: { current: null } })[action]();

      expect(toast).toHaveBeenCalledWith('There is no sheet yet. The preview below says why.');
      expect(names).toEqual([]);
    }
  );
});
