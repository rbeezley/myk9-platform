import { ServiceFeeLineInline } from '@/features/_shared/landing/ServiceFeeLineInline';
import { withEntryTime } from '@/features/_shared/entryWindowMoment';
import type { EntryWindowDisplay } from '@/features/_shared/landing/entryWindowDisplay';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { useRevealOnScroll } from '@/features/_shared/hooks/useRevealOnScroll';
import { FieldGuideChip } from '../../components/FieldGuideChip';
import { FieldGuideSectionHead } from '../../components/FieldGuideSectionHead';
import {
  FieldGuideTable,
  FieldGuideTableLabelCell,
  FieldGuideTableRow,
  FieldGuideTableValueCell,
} from '../../components/FieldGuideTable';
import { fieldGuideSpacing } from '../../tokens';
import { formatDateInTimezone } from '../utils/dateFormat';
import type { FieldGuideFee } from '../types';

interface ParticularsSectionProps {
  licenseLanguage: string;
  entryOpenDate: string | null;
  entryCloseDate: string | null;
  entryWindow?: EntryWindowDisplay | undefined;
  confirmationDate: string | null;
  entryLimit: number | null;
  fees: FieldGuideFee[];
  trialsCount: number;
  timezone: string;
}

/**
 * §02 Trial particulars — the dense reference table that defines what
 * Field Guide is for. Mono-cap labels on the left, ink-data on the
 * right, alternating-row backgrounds for scan-ability.
 */
export function ParticularsSection({
  licenseLanguage,
  entryOpenDate,
  entryCloseDate,
  entryWindow,
  confirmationDate,
  entryLimit,
  fees,
  trialsCount,
  timezone,
}: ParticularsSectionProps) {
  const { ref, revealed } = useRevealOnScroll<HTMLDivElement>();

  const fmt = (iso: string | null, timeLabel?: string | null) =>
    iso ? withEntryTime(formatDateInTimezone(iso, timezone, 'iso'), timeLabel) : null;

  const rows: Array<{ label: string; value: React.ReactNode }> = [
    { label: 'SANCTIONING', value: licenseLanguage },
    {
      label: 'FORMAT',
      value: trialsCount > 0 ? `${trialsCount} trial${trialsCount === 1 ? '' : 's'}` : null,
    },
    {
      label: 'ENTRY LIMIT',
      value: (
        <FieldGuideChip variant="orange">
          {formatEntryLimit(entryLimit).toUpperCase()}
        </FieldGuideChip>
      ),
    },
    {
      label: 'OPEN — CLOSE',
      value:
        entryOpenDate || entryCloseDate
          ? `${fmt(entryOpenDate, entryWindow?.openTimeLabel) ?? '—'} → ${fmt(entryCloseDate, entryWindow?.closeTimeLabel) ?? '—'}`
          : null,
    },
    { label: 'CONFIRMATION', value: fmt(confirmationDate) },
    // MYK9-2041: the same pre-entry and day-of fees every other style prints.
    ...fees.map(fee => ({
      label: fee.label,
      value: fee.sub ? `${fee.amount} · ${fee.sub}` : fee.amount,
    })),
  ].filter(r => r.value);

  if (rows.length === 0) return null;

  return (
    <section
      id="§02"
      className="fg-section"
      style={{
        maxWidth: fieldGuideSpacing.contentMax,
        margin: '0 auto',
        padding: `${fieldGuideSpacing.sectionPaddingY}px ${fieldGuideSpacing.pageGutterX}px`,
      }}
    >
      <FieldGuideSectionHead folio="§02" title="Trial particulars" meta="REFERENCE DATA" />
      <div ref={ref} className={`fg-reveal ${revealed ? 'in' : ''}`}>
        <FieldGuideTable ariaLabel="Trial particulars">
          {rows.map((r, i) => (
            <FieldGuideTableRow key={`${r.label}-${i}`} alt={i % 2 === 1}>
              <FieldGuideTableLabelCell>{r.label}</FieldGuideTableLabelCell>
              <FieldGuideTableValueCell>{r.value}</FieldGuideTableValueCell>
            </FieldGuideTableRow>
          ))}
        </FieldGuideTable>
      </div>
      <ServiceFeeLineInline />
    </section>
  );
}
