/**
 * Entry reads cover the dog's owner and each entry's handler, not a co-owner
 * (`entries_select`), so a co-owner's empty read never means "not entered" (MYK9-3384).
 */
export const coOwnerEntriesNote = (dogName: string) =>
  `As a co-owner, you only see entries you handle. Ask ${dogName}'s owner what else is entered.`;
