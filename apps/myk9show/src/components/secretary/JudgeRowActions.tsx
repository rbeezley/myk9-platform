import { useState } from 'react';
import { QrCode } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { getJudgeJoinUrl } from '@/utils/passcodes';

import { JudgeNewCodeButton } from './JudgeNewCodeButton';

interface JudgeRowActionsProps {
  showId: string;
  showName?: string | undefined;
  personId: string;
  judgeName: string;
  code: string;
  onReplaced: () => void;
  onError: (message: string) => void;
}

/** One judge's row actions: show their QR code to a phone (MYK9-3705), or replace their code. */
export function JudgeRowActions({ showName, judgeName, code, ...newCode }: JudgeRowActionsProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="outline"
        size="touch"
        className="gap-1.5 text-xs"
        aria-label={`Show QR code for ${judgeName}`}
        onClick={() => setOpen(true)}
      >
        <QrCode className="h-3 w-3" />
        Show QR code
      </Button>
      <JudgeNewCodeButton {...newCode} judgeName={judgeName} />
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-sm text-center">
          <DialogHeader>
            <DialogTitle>Judge {judgeName}</DialogTitle>
            <DialogDescription>
              {showName ? `${showName}. ` : ''}Point your camera here.
            </DialogDescription>
          </DialogHeader>
          {/* White quiet zone in either theme, or phones will not read it. */}
          <div className="mx-auto rounded-md bg-white p-4">
            <QRCodeSVG
              value={getJudgeJoinUrl(code)}
              size={224}
              role="img"
              aria-label={`QR code that joins as ${judgeName}`}
            />
          </div>
          <code className="font-mono text-2xl tracking-widest">{code}</code>
          <p className="text-sm text-muted-foreground">
            Lets whoever scans it score {judgeName}&apos;s classes.
          </p>
          <DialogFooter>
            <Button type="button" size="touch" onClick={() => setOpen(false)}>
              Done
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
