/**
 * MYK9-3487: the entry-blank downloads on the "entry submitted" screen, one per filed entry
 * group, with the reason shown for any blank that cannot be made.
 */
import { STYLED_ENTRY_BLANK_BY_STYLE } from '@/features/_shared/styledEntryBlankRegistry';
import type { ShowStyle } from '@/features/registries';
import type {
  RegistrationEntryBlankDownload,
  UnavailableRegistrationEntryBlank,
} from './entryBlankOptions';

interface ReceiptEntryBlanksProps {
  style: ShowStyle;
  downloads: readonly RegistrationEntryBlankDownload[];
  unavailable: readonly UnavailableRegistrationEntryBlank[];
}

export function ReceiptEntryBlanks({ style, downloads, unavailable }: ReceiptEntryBlanksProps) {
  const reasons = unavailable.length
    ? unavailable
    : downloads.length
      ? []
      : [{ key: 'none', reason: 'No entry blank can be made on this device for this entry.' }];

  return (
    <div className="space-y-3" aria-label="Entry blanks">
      {downloads.map(download => (
        <div key={download.key}>
          {STYLED_ENTRY_BLANK_BY_STYLE[style]({
            ...download.options,
            label: `Download ${download.label}`,
            filename: `${download.key}-entry-blank.pdf`,
            className: 'min-h-11 w-full',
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
