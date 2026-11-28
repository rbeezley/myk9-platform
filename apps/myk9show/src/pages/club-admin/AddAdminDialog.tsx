/**
 * The "Add admin by email" form of the Club Members list's header Add menu (MYK9-2364). It only
 * collects the address: the list then asks the same confirm the row menu's "Make admin" asks before
 * the same RPC runs, because adding an admin grants real access and may email a stranger.
 */
import React, { useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog';
import { FormField } from '@/components/common/FormField';

interface AddAdminDialogProps {
  open: boolean;
  onClose: () => void;
  /** The trimmed address; the caller asks for confirmation. */
  onSubmit: (email: string) => void;
  /** The address to start from, so a retry after a refused add does not retype it. */
  initialEmail: string;
}

export const AddAdminDialog: React.FC<AddAdminDialogProps> = ({
  open,
  onClose,
  onSubmit,
  initialEmail,
}) => {
  const [email, setEmail] = useState(initialEmail);
  const trimmed = email.trim();

  return (
    <Dialog open={open} onOpenChange={next => !next && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <div className="flex items-center gap-3 pb-2">
          <div className="p-2 bg-primary/10 rounded-lg">
            <ShieldCheck className="h-4 w-4 text-primary" />
          </div>
          <DialogTitle className="text-lg font-semibold text-foreground">
            Add admin by email
          </DialogTitle>
        </div>
        <DialogDescription>
          Club admins can edit the club, manage members, appoint secretaries and open Payments. Add
          someone by the email on their myK9 account and they become an admin at once.
        </DialogDescription>
        <form
          className="space-y-4 pt-2"
          onSubmit={event => {
            event.preventDefault();
            if (trimmed) onSubmit(trimmed);
          }}
        >
          <FormField label="Email" fieldId="club-admin-email">
            <Input
              id="club-admin-email"
              type="email"
              autoComplete="off"
              placeholder="name@example.com"
              value={email}
              onChange={e => setEmail(e.target.value)}
              className="border-border"
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={onClose} className="border-border">
              Cancel
            </Button>
            <Button type="submit" disabled={!trimmed}>
              Add admin
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
};
