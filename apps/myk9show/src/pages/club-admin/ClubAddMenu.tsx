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

const ITEM_CLASS = 'min-h-11 items-start px-3 py-2.5 text-sm';

/** What each choice grants, so the role is clear before the menu is used (MYK9-3004). */
const ITEM_HELP = {
  member: 'On the roster. No extra access.',
  admin: 'Manages the club, members and payments.',
  secretary: "Creates and runs the club's shows.",
  officer: 'A title in the premium list. No access.',
} as const;

const ItemText: React.FC<{
  label: string;
  helpId: string;
  help: string;
  extra?: React.ReactNode;
}> = ({ label, helpId, help, extra }) => (
  <span className="flex flex-col">
    <span>
      {label}
      {extra}
    </span>
    <span id={helpId} className="text-xs text-muted-foreground">
      {help}
    </span>
  </span>
);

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
    <DropdownMenuContent align="end" className="min-w-64">
      <DropdownMenuItem
        onClick={onAddMember}
        className={ITEM_CLASS}
        aria-label="Add member"
        aria-describedby="club-add-help-member"
      >
        <UserPlus className="mt-0.5 h-3.5 w-3.5" />
        <ItemText label="Add member" helpId="club-add-help-member" help={ITEM_HELP.member} />
      </DropdownMenuItem>
      <DropdownMenuItem
        onClick={onAddAdmin}
        disabled={adminOffline}
        className={ITEM_CLASS}
        aria-label="Add admin by email"
        aria-describedby={
          adminOffline ? 'club-add-help-admin club-add-note-admin' : 'club-add-help-admin'
        }
      >
        <ShieldCheck className="mt-0.5 h-3.5 w-3.5" />
        <ItemText
          label="Add admin by email"
          helpId="club-add-help-admin"
          help={ITEM_HELP.admin}
          extra={
            adminOffline && (
              <span id="club-add-note-admin" className="ml-1 text-xs text-muted-foreground">
                (offline)
              </span>
            )
          }
        />
      </DropdownMenuItem>
      <DropdownMenuItem
        onClick={onAppointSecretary}
        disabled={secretariesUnknown}
        className={ITEM_CLASS}
        aria-label="Appoint show secretary"
        aria-describedby={
          secretariesUnknown
            ? 'club-add-help-secretary club-add-note-secretary'
            : 'club-add-help-secretary'
        }
      >
        <KeyRound className="mt-0.5 h-3.5 w-3.5" />
        <ItemText
          label="Appoint show secretary"
          helpId="club-add-help-secretary"
          help={ITEM_HELP.secretary}
          extra={
            secretariesUnknown && (
              <span id="club-add-note-secretary" className="ml-1 text-xs text-muted-foreground">
                (list unavailable)
              </span>
            )
          }
        />
      </DropdownMenuItem>
      <DropdownMenuItem
        onClick={onAddOfficer}
        className={ITEM_CLASS}
        aria-label="Add officer by name"
        aria-describedby="club-add-help-officer"
      >
        <Shield className="mt-0.5 h-3.5 w-3.5" />
        <ItemText
          label="Add officer by name"
          helpId="club-add-help-officer"
          help={ITEM_HELP.officer}
        />
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);
