import { EntryMomentText } from '@/features/_shared/landing/EntryMomentText';
import { RecordingFeeLine } from '@/features/_shared/landing/RecordingFeeLine';
import { ServiceFeeLineInline } from '@/features/_shared/landing/ServiceFeeLineInline';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import { HeritageSectionHead } from '../../components/HeritageSectionHead';
import { useRevealOnScroll } from '../../hooks/useRevealOnScroll';
import { formatDateInTimezone } from '../utils/dateFormat';
import type { HeritageFee } from '../types';
import type { LandingEntryWindow } from '@/features/_shared/landing/entryWindowLabels';

interface ParticularsSectionProps {
  licenseLanguage: string;
  entryOpenDate: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  confirmationDate: string | null;
  entryLimit: number | null;
  fees: HeritageFee[];
  timezone: string;
  /** `LandingData.recordingFee`; null when the published premium states none. */
  recordingFee?: string | null | undefined;
}

function DetailRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div
      className="flex items-baseline justify-between gap-4 border-b py-2"
      style={{ borderColor: 'var(--hl-gold)' }}
    >
      <dt
        className="shrink-0 text-sm"
        style={{ color: 'var(--hl-quill)', fontFamily: "'EB Garamond', Georgia, serif" }}
      >
        {label}
      </dt>
      {/* MYK9-3288: the leader keeps a short minimum and the value may wrap, right-aligned, so a
          long date stays on a 320px phone instead of pushing past its edge. */}
      <span
        className="h-px min-w-4 flex-1 border-b border-dotted"
        style={{ borderColor: 'var(--hl-gold)' }}
      />
      <dd
        className="min-w-0 text-right text-sm"
        style={{ color: 'var(--hl-ink)', fontFamily: "'EB Garamond', Georgia, serif" }}
      >
        {value}
      </dd>
    </div>
  );
}

export function ParticularsSection({
  licenseLanguage,
  entryOpenDate,
  entryCloseDate,
  entryWindow,
  confirmationDate,
  entryLimit,
  fees,
  timezone,
  recordingFee,
}: ParticularsSectionProps) {
  const { ref, revealed } = useRevealOnScroll<HTMLDivElement>();

  const rows: Array<{ label: string; value: React.ReactNode }> = [
    { label: 'Sanctioning', value: licenseLanguage },
    entryOpenDate
      ? {
          label: 'Opens',
          value: entryWindow?.open ? (
            <EntryMomentText moment={entryWindow.open} dayStyle="long" />
          ) : (
            formatDateInTimezone(entryOpenDate, timezone, 'long')
          ),
        }
      : null,
    entryCloseDate
      ? {
          label: 'Closes',
          value: entryWindow?.close ? (
            <EntryMomentText moment={entryWindow.close} dayStyle="long" />
          ) : (
            formatDateInTimezone(entryCloseDate, timezone, 'long')
          ),
        }
      : null,
    confirmationDate
      ? {
          label: 'Confirmations',
          value: formatDateInTimezone(confirmationDate, timezone, 'long'),
        }
      : null,
    { label: 'Entry limit', value: formatEntryLimit(entryLimit) },
  ].filter((r): r is NonNullable<typeof r> => r !== null);

  return (
    <section id="particulars" className="mx-auto max-w-3xl px-6 py-10">
      <div ref={ref} className={`hl-section-head flex flex-col gap-8 ${revealed ? 'in' : ''}`}>
        <HeritageSectionHead title="Trial particulars" />

        {rows.length > 0 && (
          <dl className="w-full">
            {rows.map(row => (
              <DetailRow key={row.label} label={row.label} value={row.value} />
            ))}
          </dl>
        )}

        {fees.length > 0 && (
          <div className="mt-4">
            <p
              className="mb-4 text-sm uppercase tracking-widest"
              style={{ color: 'var(--hl-ink)', fontFamily: "'EB Garamond', Georgia, serif" }}
            >
              Fees
            </p>
            <div className="flex flex-wrap gap-6">
              {fees.map(fee => (
                <div
                  key={fee.label}
                  className="flex flex-col items-center gap-1 border px-6 py-4"
                  style={{ borderColor: 'var(--hl-gold)' }}
                >
                  <span
                    className="text-2xl"
                    style={{
                      fontFamily: "'Cormorant Garamond', Georgia, serif",
                      color: 'var(--hl-ink)',
                    }}
                  >
                    {fee.amount}
                  </span>
                  <span
                    className="text-xs uppercase tracking-widest"
                    style={{
                      color: 'var(--hl-quill)',
                      fontFamily: "'EB Garamond', Georgia, serif",
                    }}
                  >
                    {fee.label}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
        <RecordingFeeLine statement={recordingFee} />
        <ServiceFeeLineInline />
      </div>
    </section>
  );
}
