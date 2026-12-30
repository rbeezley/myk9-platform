import { renderHook } from '@testing-library/react';
import { toast } from 'sonner';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useReportPrintAction } from '../useReportPrintAction';

vi.mock('sonner', () => ({ toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

type Input = Parameters<typeof useReportPrintAction>[0];

const trial = (number: string, date: string) => ({
  id: `trial-${number}`,
  name: '',
  trial_number: number,
  date,
});

const containers = {
  name: 'Container Novice A',
  element: 'Container',
  level: 'Novice',
  section: 'A',
};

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
      trial: undefined,
      classData: undefined,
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

  it('names the file after the show, trial, class and size, so two trials never collide', () => {
    actions({ trial: trial('1', '2026-04-12'), classData: containers }).handleDownload();
    actions({ trial: trial('2', '2026-04-13'), classData: containers }).handleDownload();
    actions({ trial: trial('2', '2026-04-13'), layout: 'akc-half' }).handleDownload();

    expect(names).toEqual([
      'score-sheets-spring-trial-1-4-12-2026-container-novice-a.pdf',
      'score-sheets-spring-trial-2-4-13-2026-container-novice-a.pdf',
      'score-sheets-spring-trial-2-4-13-2026-akc-half.pdf',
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
