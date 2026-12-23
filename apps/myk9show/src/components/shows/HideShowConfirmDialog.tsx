import { ConfirmDialog } from '@/components/ui/alert-dialog/confirm-dialog';

interface HideShowConfirmDialogProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** Asked before a show with entries is hidden (MYK9-3434, owner decision 2026-12-23). */
export function HideShowConfirmDialog({ open, onCancel, onConfirm }: HideShowConfirmDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      onOpenChange={next => {
        if (!next) onCancel();
      }}
      title="Hide a show that has entries?"
      description="People already entered will still see its name, dates and classes, and can still pay what they owe. It leaves Find Shows, and nobody can enter it until you publish it again."
      confirmLabel="Hide show"
      onConfirm={onConfirm}
    />
  );
}
