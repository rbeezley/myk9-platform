import { describe, expect, it } from 'vitest';
import { render } from '@/test/utils/testUtils';
import { ResultsReport } from '../print-templates';
import type { PrintClassInfo, PrintReportEntry } from '../print-types';

const classInfo = (resultsFinal: boolean): PrintClassInfo => ({
  className: 'Container Novice A',
  element: null,
  level: null,
  section: null,
  judgeName: 'J',
  trialDate: '2026-07-03',
  trialName: 'Trial 1',
  trialNumber: '1',
  showName: 'Spring Trial',
  timeLimitSeconds: null,
  areaCount: null,
  resultsFinal,
});

const entry = (overrides: Partial<PrintReportEntry>): PrintReportEntry => ({
  id: 'e1',
  armband: 1,
  runOrder: 1,
  callName: 'Ditto',
  breed: 'Mutt',
  handlerName: 'Pat',
  isScored: true,
  resultText: 'Q',
  placement: 1,
  searchTimeSeconds: 61.23,
  faultCount: 0,
  ...overrides,
});

const timeCells = (container: HTMLElement) =>
  Array.from(container.querySelectorAll('td.time-cell')).map(td => td.textContent);

describe('pipeline ResultsReport', () => {
  it('reads Preliminary Results until the class is posted and initialled', () => {
    const { container } = render(<ResultsReport classInfo={classInfo(false)} entries={[]} />);
    expect(container.textContent).toContain('Preliminary Results');
  });

  it('reads Results once the class is posted and initialled', () => {
    const { container } = render(<ResultsReport classInfo={classInfo(true)} entries={[]} />);
    expect(container.textContent).not.toContain('Preliminary');
    expect(container.textContent).toContain('Results');
  });

  it('prints a saved time and blanks a 0 or missing time', () => {
    const { container } = render(
      <ResultsReport
        classInfo={classInfo(true)}
        entries={[
          entry({ id: 'q', placement: 1, searchTimeSeconds: 61.23 }),
          entry({ id: 'nq0', resultText: 'NQ', placement: 9999, searchTimeSeconds: 0 }),
          entry({ id: 'abs', resultText: 'Absent', placement: 9998, searchTimeSeconds: null }),
        ]}
      />
    );
    expect(timeCells(container)).toEqual(['01:01.23', '', '']);
  });
});
