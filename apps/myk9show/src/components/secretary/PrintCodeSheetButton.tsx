import { useState } from 'react';
import { Loader2, Printer } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuthContext } from '@/hooks/useAuthContext';
import { formatShowDateRange } from '@/lib/format/dates';
import { notifications } from '@/lib/notifications';
import { friendlyDbError } from '@/utils/friendlyDbError';
import { fetchShowAccessCodes } from './fetchShowAccessCodes';
import { buildShowCodeSheetHtml } from './printShowCodeSheet';

const FAILED = "Couldn't print the code sheet. Check your connection and try again.";

interface PrintCodeSheetButtonProps {
  showId: string;
  showName?: string | undefined;
  showDate?: string | undefined;
  showEndDate?: string | undefined;
}

/**
 * Prints every judge and staff code on one sheet (MYK9-3681). The codes are read again at the
 * tap, so a code replaced on another device is never printed, and only a reply holding the Admin
 * code (which the server sends to show managers alone) is printed.
 */
export function PrintCodeSheetButton({
  showId,
  showName,
  showDate,
  showEndDate,
}: PrintCodeSheetButtonProps) {
  const { firstName, lastName } = useAuthContext();
  const [working, setWorking] = useState(false);

  async function print() {
    // Opened inside the tap: a window opened after the read is blocked as a pop-up.
    const win = window.open('', '_blank', 'width=800,height=1000');
    if (!win) {
      notifications.error('Allow pop-ups for this site, then print again.');
      return;
    }
    setWorking(true);
    const fail = (message: string) => {
      win.close();
      notifications.error(message);
    };
    try {
      const { data, error } = await fetchShowAccessCodes(showId);
      if (error) return fail(friendlyDbError(error, FAILED));
      if (!data?.some(row => row.role === 'admin')) {
        return fail('Only the show secretary or a club admin can print the code sheet.');
      }
      win.document.write(
        buildShowCodeSheetHtml({
          showName: showName ?? 'Dog Show',
          showDates: formatShowDateRange(showDate, showEndDate) || (showDate ?? ''),
          rows: data,
          printedAt: new Date(),
          printedBy: [firstName, lastName].filter(Boolean).join(' '),
        })
      );
      win.document.close();
      win.focus();
      // Every code is on this page: close it once printed or cancelled, so none is left on a
      // shared computer. `afterprint` also fires on browsers where print() does not block.
      win.onafterprint = () => win.close();
      win.print();
    } catch (caught) {
      fail(friendlyDbError(caught, FAILED));
    } finally {
      setWorking(false);
    }
  }

  return (
    <Button className="w-full gap-2" onClick={print} disabled={working}>
      {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
      Print code sheet
    </Button>
  );
}
