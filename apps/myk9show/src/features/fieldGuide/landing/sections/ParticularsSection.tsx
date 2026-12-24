import type { ReactElement } from 'react';
import { EntryMomentText } from '@/features/_shared/landing/EntryMomentText';
import { Tag } from 'lucide-react';
import { RecordingFeeLine } from '@/features/_shared/landing/RecordingFeeLine';
import { ServiceFeeLineInline } from '@/features/_shared/landing/ServiceFeeLineInline';
import { formatEntryLimit } from '@/features/_shared/landing/entryLimit';
import type { LandingFee } from '@/features/_shared/landing/landingData';
import type {
  LandingEntryMomentLabels,
  LandingEntryWindow,
} from '@/features/_shared/landing/entryWindowLabels';
import { formatDateInTimezone } from '../utils/dateFormat';
import { GuideSection } from './GuideSection';

interface ParticularsSectionProps {
  licenseLanguage: string;
  entryOpenDate: string | null;
  entryCloseDate: string | null;
  entryWindow?: LandingEntryWindow | undefined;
  confirmationDate: string | null;
  entryLimit: number | null;
  fees: LandingFee[];
  trialsCount: number;
  timezone: string;
  /** `LandingData.recordingFee`; null when the published premium states none. */
  recordingFee?: string | null | undefined;
}

function momentValue(moment: LandingEntryMomentLabels | null | undefined) {
  return moment ? <EntryMomentText moment={moment} dayStyle="long" /> : null;
}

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
  const day = (iso: string | null) => (iso ? formatDateInTimezone(iso, timezone, 'long') : null);

  const rows = [
    { label: 'Sanctioning', value: licenseLanguage },
    {
      label: 'Format',
      value: trialsCount > 0 ? `${trialsCount} trial${trialsCount === 1 ? '' : 's'}` : null,
    },
    { label: 'Entry limit', value: formatEntryLimit(entryLimit) },
    { label: 'Entries open', value: momentValue(entryWindow?.open) ?? day(entryOpenDate) },
    { label: 'Entries close', value: momentValue(entryWindow?.close) ?? day(entryCloseDate) },
    { label: 'Confirmations', value: day(confirmationDate) },
    // MYK9-2041: the same pre-entry and day-of fees every other style prints.
    ...fees.map(fee => ({ label: fee.label, value: `${fee.amount} per dog, per class` })),
  ].filter((row): row is { label: string; value: string | ReactElement } => Boolean(row.value));

  return (
    <GuideSection id="entry-info" title="Entry information" icon={Tag}>
      <dl className="fgl-facts">
        {rows.map(row => (
          <div key={row.label}>
            <dt>{row.label}</dt>
            <dd>{row.value}</dd>
          </div>
        ))}
      </dl>
      <RecordingFeeLine statement={recordingFee} />
      <ServiceFeeLineInline />
    </GuideSection>
  );
}
