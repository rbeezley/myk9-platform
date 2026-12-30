import React from 'react';

/** A search result for someone who already holds the role being added: shown, never selectable. */
export const CurrentHolderRow: React.FC<{
  name: string | null | undefined;
  email: string | null | undefined;
  note: string;
}> = ({ name, email, note }) => (
  <button
    type="button"
    disabled
    className="w-full text-left px-3 py-2 text-sm min-h-11 text-muted-foreground cursor-default"
  >
    <span className="font-medium">{name}</span>
    {email && <span className="ml-2 break-all">{email}</span>}
    <span className="block">{note}</span>
  </button>
);
