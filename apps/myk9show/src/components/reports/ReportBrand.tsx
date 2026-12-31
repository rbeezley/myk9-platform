import React from 'react';

/** The paths of public/brand-mark.svg, the mark in the app header. */
const RING = 'M 21.42649 21.07066 A 11 11 0 1 0 17.82208 23.88673';
const DOG =
  'M 40.4 18.1 C 39.8 18.1 39.1 21.7 38.5 23.4 C 37.9 21.5 37 18.6 36.3 18.6 C 35.6 18.6 35.2 23.5 34.4 25.1 C 28.8 27.7 30.9 28.6 27.9 30.2 L 23.7 32.4 C 21.9 33.4 21.8 33.7 22.7 35 C 24.9 38.2 26.2 38.5 29.2 38 C 32.8 37.4 33.5 37.7 33.1 40 C 32.4 44.2 30.6 46.9 30.6 49.7 C 30.6 52.7 33.1 56.2 33.1 59.2 C 33.1 66.4 33.4 74.7 31.2 75.8 C 29.8 76.4 28.7 77.4 28.3 78.7 Q 28.1 79.3 28.9 79.3 L 33.5 79.3 Q 34.5 79.3 34.9 78.4 C 37.1 73.5 39.9 61.8 39.1 58.1 C 44 61.8 43.8 65.1 43.8 70 C 43.8 75.8 43.3 76.7 41.7 77.7 Q 39.9 78.7 39.5 80.3 Q 39.3 81 40.2 81 L 44.5 81 Q 45.5 81 46 80 C 47.8 76.7 48.3 72.5 49 69.6 Q 49.2 68.7 49.9 69.3 L 51.5 70.4 C 52.4 65.1 56.5 61.6 62 62.7 C 53.8 63.8 52.4 71.9 58.7 78.2 L 56.8 78.3 C 54.9 78.4 53.9 79.5 53.2 81.2 L 66.5 81.2 C 66.6 80.3 66.6 78.1 67 78.1 C 67.4 78.1 67.8 80.4 68.6 82 C 73.3 92.1 83.5 94.2 94.7 87 C 80.3 87 75.5 80.7 73 70.2 C 70.2 57.4 59 51 52.1 42.2 C 47.8 36.7 48.7 33.4 44.4 28.1 C 43.2 26.6 43.6 24.6 40.8 18.5 Q 40.6 18.1 40.4 18.1 Z';

/**
 * The myK9Show mark and name at the top of a printed report (MYK9-3830). The
 * mark is drawn inline so it prints with the network off.
 */
export const ReportBrand: React.FC<{ size?: 'header' | 'flyer' }> = ({ size = 'header' }) => (
  <div className={size === 'flyer' ? 'report-brand report-brand-flyer' : 'report-brand'}>
    <svg className="report-brand-mark" viewBox="0 0 28 28" aria-hidden="true" focusable="false">
      <path d={RING} fill="none" stroke="#c96442" strokeWidth="1.5" />
      <path d={DOG} fill="#c96442" transform="scale(.28)" />
    </svg>
    <span>myK9Show</span>
  </div>
);
