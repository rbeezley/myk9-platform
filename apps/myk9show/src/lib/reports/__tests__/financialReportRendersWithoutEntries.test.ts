import { describe, expect, it } from 'vitest';
import { getReportById } from '../reportRegistry';

// Codex 4869 r1 (MYK9-2710): the money is read per entry form, so a show whose last paid entry
// was deleted still has collections and refunds to print. ReportPreview's "No entries found"
// gate must not hide them.
describe('Financial Report preview with no live entries', () => {
  it('renders without entries', () => {
    expect(getReportById('financial-report')?.rendersWithoutEntries).toBe(true);
  });
});
