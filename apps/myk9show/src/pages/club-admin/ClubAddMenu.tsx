/**
 * The header "Add" menu of the Club Members list (MYK9-2364). It holds the ways to bring in a
 * person who is not yet on the roster, each opening the dialog that already did it: add a member,
 * add an admin by email, appoint a show secretary, add an officer by name (the only way to list
 * someone with no account).
 */
import React from 'react';
import { ChevronDown, KeyRound, Plus, Shield, ShieldCheck, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';

const ITEM_CLASS = 'min-h-11 px-3 py-2.5 text-sm';

interface ClubAddMenuProps {
  onAddMember: () => void;
  onAddAdmin: () => void;
  onAppointSecretary: () => void;
  onAddOfficer: () => void;
  /** Who is an admin can only be changed online (the admin list is online-only). */
  adminOffline: boolean;
  /** The secretary list did not load: appointing could re-grant someone already appointed. */
  secretariesUnknown: boolean;
}

export const ClubAddMenu: React.FC<ClubAddMenuProps> = ({
  onAddMember,
  onAddAdmin,
  onAppointSecretary,
  onAddOfficer,
  adminOffline,
  secretariesUnknown,
}) => (
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button>
        <Plus className="h-4 w-4 mr-2" />
        Add
        <ChevronDown className="h-4 w-4 ml-2" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-56">
      <DropdownMenuItem onClick={onAddMember} className={ITEM_CLASS}>
        <UserPlus className="h-3.5 w-3.5" />
        Add member
      </DropdownMenuItem>
      <DropdownMenuItem onClick={onAddAdmin} disabled={adminOffline} className={ITEM_CLASS}>
        <ShieldCheck className="h-3.5 w-3.5" />
        Add admin by email
        {adminOffline && <span className="ml-1 text-xs text-muted-foreground">(offline)</span>}
      </DropdownMenuItem>
      <DropdownMenuItem
        onClick={onAppointSecretary}
        disabled={secretariesUnknown}
        className={ITEM_CLASS}
      >
        <KeyRound className="h-3.5 w-3.5" />
        Appoint show secretary
        {secretariesUnknown && (
          <span className="ml-1 text-xs text-muted-foreground">(list unavailable)</span>
        )}
      </DropdownMenuItem>
      <DropdownMenuItem onClick={onAddOfficer} className={ITEM_CLASS}>
        <Shield className="h-3.5 w-3.5" />
        Add officer by name
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);
