/**
 * MYK9-3487: the entry-blank downloads on the "entry submitted" screen, one per filed entry
 * group, with the reason shown for any blank that cannot be made.
 */
import { STYLED_ENTRY_BLANK_BY_STYLE } from '@/features/_shared/styledEntryBlankRegistry';
import type { ShowStyle } from '@/features/registries';
import { useOnlineStatus } from '@/lib/networkUtils';
import type {
  RegistrationEntryBlankDownload,
  UnavailableRegistrationEntryBlank,
} from './entryBlankOptions';

interface ReceiptEntryBlanksProps {
  style: ShowStyle;
  downloads: readonly RegistrationEntryBlankDownload[];
  unavailable: readonly UnavailableRegistrationEntryBlank[];
}

/** "Juni entry blank (Sam Lee)" saves as juni-entry-blank-sam-lee.pdf. */
const fileSlug = (label: string) =>
  label
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '') || 'entry-blank';

export function ReceiptEntryBlanks({ style, downloads, unavailable }: ReceiptEntryBlanksProps) {
  const online = useOnlineStatus();
  const reasons = unavailable.length
    ? unavailable
    : downloads.length
      ? []
      : [{ key: 'none', reason: 'No entry blank can be made on this device for this entry.' }];

  return (
    // The receipts are fixed light paper in both themes, so these lines bring their own
    // themed surface; otherwise dark-mode text lands on cream.
    <div
      className="space-y-3 rounded-md bg-card p-2 text-card-foreground"
      aria-label="Entry blanks"
    >
      {!online && downloads.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          You’re offline. If a form doesn’t download, try again when you’re connected.
        </p>
      ) : null}
      {downloads.map((download, index) => (
        <div key={download.key}>
          {STYLED_ENTRY_BLANK_BY_STYLE[style]({
            ...download.options,
            label: `Download ${download.label}`,
            filename: `${fileSlug(download.label)}${
              downloads.findIndex(other => other.label === download.label) < index
                ? `-${index + 1}`
                : ''
            }.pdf`,
            className: 'h-auto min-h-11 w-full whitespace-normal py-2',
          })}
        </div>
      ))}
      {reasons.map(item => (
        <p
          key={item.key}
          role="note"
          className="rounded-md border border-border bg-muted p-3 text-sm text-foreground"
        >
          {item.reason}
        </p>
      ))}
    </div>
  );
}
