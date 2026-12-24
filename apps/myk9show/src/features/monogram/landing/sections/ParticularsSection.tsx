import { EntryMomentText } from '@/features/_shared/landing/EntryMomentText';
import { RecordingFeeLine } from '@/features/_shared/landing/RecordingFeeLine';
import { ServiceFeeLineInline } from '@/features/_shared/landing/ServiceFeeLineInline';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { MonogramSectionHead } from '../../components/MonogramSectionHead';
import { useRevealOnScroll } from '@/features/_shared/hooks/useRevealOnScroll';
import { MONOGRAM_BODY_FAMILY, MONOGRAM_DISPLAY_FAMILY } from '../../fonts';
import { monogramColors } from '../../tokens';
import { formatDateInTimezone } from '../utils/dateFormat';
import type { MonogramFee } from '../types';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';

interface ParticularsSectionProps {
  licenseLanguage: string;
  entryOpenDate: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  confirmationDate: string | null;
  entryLimit: number | null;
  fees: MonogramFee[];
  trialsCount: number;
  timezone: string;
  /** `LandingData.recordingFee`; null when the published premium states none. */
  recordingFee?: string | null | undefined;
}

interface ParticularRow {
  label: string;
  value: React.ReactNode;
}

/**
 * Particulars — folio ii. A 2-column definition-list grid covering the dry
 * facts an entrant needs at a glance: license number, sport, dates, fees.
 *
 * Rows are filtered to non-empty values so the layout breathes when a trial
 * is under-configured. Falls back gracefully when fees / dates are missing
 * rather than rendering empty cells.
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
  recordingFee,
}: ParticularsSectionProps) {
  const { ref, revealed } = useRevealOnScroll<HTMLDivElement>();

  const formatParticularDate = (iso: string | null) =>
    iso ? formatDateInTimezone(iso, timezone, 'short') : null;

  const rows: ParticularRow[] = [
    { label: 'License', value: licenseLanguage },
    {
      label: 'Trials',
      value:
        trialsCount > 0 ? (
          <>
            {trialsCount}
            <span style={ITALIC_BRONZE}> {trialsCount === 1 ? 'trial' : 'trials'}</span>
          </>
        ) : null,
    },
    {
      label: 'Entries open',
      value: entryWindow?.open ? (
        <EntryMomentText moment={entryWindow.open} />
      ) : (
        formatParticularDate(entryOpenDate)
      ),
    },
    {
      label: 'Entries close',
      value: entryWindow?.close ? (
        <EntryMomentText moment={entryWindow.close} />
      ) : (
        formatParticularDate(entryCloseDate)
      ),
    },
    {
      label: 'Confirmation',
      value: confirmationDate ? (
        <>
          {formatParticularDate(confirmationDate)}
          <span style={ITALIC_BRONZE}> · emailed to all entrants</span>
        </>
      ) : null,
    },
    {
      label: 'Entry limit',
      value: formatEntryLimit(entryLimit),
    },
    ...fees.map(fee => ({
      label: fee.label,
      value: fee.amount,
    })),
  ].filter(r => r.value);

  if (rows.length === 0) return null;

  return (
    <section className="mg-section" id="particulars">
      <MonogramSectionHead
        eyebrow="Trial particulars"
        title={
          <>
            All the{' '}
            <span style={{ fontStyle: 'italic', color: monogramColors.bronze }}>
              facts &amp; figures
            </span>
          </>
        }
      />

      <div
        ref={ref}
        className={`mg-particulars ${revealed ? 'in' : ''}`}
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(2, 1fr)',
          gap: 0,
          borderTop: `1px solid ${monogramColors.ink}`,
        }}
      >
        {rows.map((row, i) => (
          // Row grid, padding and inner rule live in monogram.css so the phone layout can stack
          // the label over its value (MYK9-3288); inline values would shadow the media query.
          <div key={`${row.label}-${i}`} className="mg-particulars__row">
            <span
              style={{
                fontFamily: MONOGRAM_BODY_FAMILY,
                fontSize: 15,
                fontWeight: 700,
                color: monogramColors.bronze,
              }}
            >
              {row.label}
            </span>
            <span
              style={{
                fontFamily: MONOGRAM_DISPLAY_FAMILY,
                fontSize: 22,
                color: monogramColors.ink,
                letterSpacing: '-0.01em',
              }}
            >
              {row.value}
            </span>
          </div>
        ))}
      </div>
      <RecordingFeeLine statement={recordingFee} />
      <ServiceFeeLineInline />
    </section>
  );
}

const ITALIC_BRONZE: React.CSSProperties = {
  fontStyle: 'italic',
  color: monogramColors.bronze,
};
