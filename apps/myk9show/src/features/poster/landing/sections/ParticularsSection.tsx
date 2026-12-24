import { EntryMomentText } from '@/features/_shared/landing/EntryMomentText';
import { RecordingFeeLine } from '@/features/_shared/landing/RecordingFeeLine';
import { ServiceFeeLineInline } from '@/features/_shared/landing/ServiceFeeLineInline';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { type ReactNode } from 'react';
import { PosterSectionHead } from '../../components/PosterSectionHead';
import { useRevealOnScroll } from '@/features/_shared/hooks/useRevealOnScroll';
import { posterSpacing } from '../../tokens';
import { formatDateInTimezone } from '../utils/dateFormat';
import type { PosterFee } from '../types';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';
import {
  pagePalette as posterColors,
  POSTER_DISPLAY_TIGHT_FAMILY,
  POSTER_MONO_FAMILY,
} from '../pageTheme';

interface ParticularsSectionProps {
  licenseLanguage: string;
  entryOpenDate: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  confirmationDate: string | null;
  entryLimit: number | null;
  fees: PosterFee[];
  trialsCount: number;
  timezone: string;
  /** `LandingData.recordingFee`; null when the published premium states none. */
  recordingFee?: string | null | undefined;
}

interface Row {
  label: string;
  value: ReactNode;
  sub?: string;
  emphasizeRed?: boolean;
}

/**
 * The Poster particulars table — section №2. Big rows separated by hairlines,
 * with bracket borders top + bottom in ink. The "ENTRY LIMIT" and
 * "CLOSES" rows get red highlight chips (background:red, color:cream)
 * to mirror the design mock's emphasis treatment.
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
  const fmt = (iso: string | null) => (iso ? formatDateInTimezone(iso, timezone, 'short') : null);
  const fmtCloseUpper = entryCloseDate
    ? (entryWindow?.close?.day.toUpperCase() ??
      formatDateInTimezone(entryCloseDate, timezone, 'monthDayUpper'))
    : null;
  const fmtCloseTime = entryCloseDate
    ? (entryWindow?.close?.clockWithZone ?? formatDateInTimezone(entryCloseDate, timezone, 'time'))
    : null;

  const rows: Row[] = [
    { label: 'Sanctioning', value: licenseLanguage },
    {
      label: 'Format',
      value: trialsCount > 0 ? `${trialsCount} trials` : null,
    },
    {
      label: 'Entries open',
      value: entryWindow?.open ? <EntryMomentText moment={entryWindow.open} /> : fmt(entryOpenDate),
    },
    {
      label: 'Entries close',
      value: fmtCloseUpper ? (
        <span
          style={{ background: posterColors.red, color: posterColors.cream, padding: '2px 6px' }}
        >
          {fmtCloseUpper}
          {fmtCloseTime ? ` · ${fmtCloseTime.toUpperCase()}` : ''}
        </span>
      ) : null,
      emphasizeRed: true,
    },
    {
      label: 'Confirmation',
      value: fmt(confirmationDate),
      sub: 'Running orders & armband numbers emailed',
    },
    {
      label: 'Entry limit',
      value: (
        <span
          style={{ background: posterColors.red, color: posterColors.cream, padding: '2px 6px' }}
        >
          {formatEntryLimit(entryLimit).toUpperCase()}
        </span>
      ),
      emphasizeRed: true,
    },
    // MYK9-2041: the same pre-entry and day-of fees every other style prints.
    ...fees.map<Row>(fee => ({
      label: fee.label,
      value: fee.amount,
      ...(fee.sub ? { sub: fee.sub } : {}),
    })),
  ].filter(r => r.value);

  if (!rows.length) return null;

  return (
    <section
      id="particulars"
      className="po-section"
      style={{
        maxWidth: posterSpacing.contentMax,
        margin: '0 auto',
        padding: `${posterSpacing.sectionPaddingY}px ${posterSpacing.pageGutterX}px`,
        borderBottom: `2px solid ${posterColors.ink}`,
      }}
    >
      <PosterSectionHead number="02" label="Particulars">
        The <span style={{ color: posterColors.red }}>facts.</span>
      </PosterSectionHead>

      <div ref={ref} className={`po-reveal ${revealed ? 'in' : ''}`}>
        <div
          className="landing-table-scroll"
          role="region"
          aria-label="Show particulars table"
          tabIndex={0}
        >
          <table
            style={{
              width: '100%',
              borderCollapse: 'collapse',
              borderTop: `2px solid ${posterColors.ink}`,
            }}
          >
            <tbody>
              {rows.map((row, i) => (
                <tr
                  key={`${row.label}-${i}`}
                  style={{
                    borderBottom:
                      i === rows.length - 1
                        ? `2px solid ${posterColors.ink}`
                        : `1px solid ${posterColors.hair}`,
                  }}
                >
                  <th
                    style={{
                      textAlign: 'left',
                      fontFamily: POSTER_MONO_FAMILY,
                      fontWeight: 500,
                      fontSize: 11,
                      letterSpacing: '0.04em',
                      color: posterColors.mute,
                      padding: '22px 28px 22px 0',
                      width: 280,
                      verticalAlign: 'top',
                    }}
                  >
                    {row.label.toUpperCase()}
                  </th>
                  <td
                    style={{
                      padding: '22px 0',
                      fontFamily: POSTER_DISPLAY_TIGHT_FAMILY,
                      fontWeight: 800,
                      fontSize: 22,
                      letterSpacing: '-0.02em',
                      color: posterColors.ink,
                    }}
                  >
                    {row.value}
                    {row.sub && (
                      <span
                        style={{
                          display: 'block',
                          marginTop: 6,
                          fontFamily: POSTER_MONO_FAMILY,
                          fontWeight: 400,
                          fontSize: 12,
                          color: posterColors.mute,
                          letterSpacing: '0.02em',
                          lineHeight: 1.5,
                        }}
                      >
                        {row.sub}
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      <RecordingFeeLine statement={recordingFee} />
      <ServiceFeeLineInline />
    </section>
  );
}
