import { createElement } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { QRCodeSVG } from 'qrcode.react';

import { getJudgeJoinUrl } from '@/utils/passcodes';

/** One dark run in qrcode.react's path: `M<x> <y>h<width>v1H<x>z`, commas or spaces. */
const RUN = /M(\d+)[ ,](\d+)\s*h(\d+)v1H\d+z/g;

/**
 * MYK9-3705: the join link's QR modules for the PDF cover, read from the SVG the app's QR
 * component already draws, so no second QR encoder ships. joinQr.test.ts pins the path format;
 * anything unreadable gives null, and the cover prints without a QR code.
 */
export function buildJoinQr(code: string): boolean[][] | null {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() =>
    root.render(
      createElement(QRCodeSVG, { value: getJudgeJoinUrl(code), level: 'M', marginSize: 0 })
    )
  );
  const size = Number(host.querySelector('svg')?.getAttribute('viewBox')?.split(' ')[2]);
  const dark = host.querySelectorAll('path')[1]?.getAttribute('d') ?? '';
  root.unmount();

  const runs = [...dark.matchAll(RUN)];
  if (!Number.isInteger(size) || size < 21 || runs.length === 0) return null;
  const modules = Array.from({ length: size }, () => Array<boolean>(size).fill(false));
  for (const [, x, y, width] of runs) {
    modules[Number(y)]?.fill(true, Number(x), Number(x) + Number(width));
  }
  return modules;
}
