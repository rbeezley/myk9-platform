/**
 * MYK9-2750: the admin emails the requester from his own mail before approving.
 * Returns null when there is no usable address (the row model supplies the label
 * "No email on file" for a missing one), so the card shows plain text instead.
 */
export function buildRequesterMailto(email: string, clubName: string): string | null {
  const at = email.lastIndexOf('@');
  if (at < 1 || at === email.length - 1 || /\s/.test(email)) return null;
  // Encode each side so a literal %, ? or # in the local part is not read as URI syntax.
  const recipient = `${encodeURIComponent(email.slice(0, at))}@${encodeURIComponent(email.slice(at + 1))}`;
  const subject = encodeURIComponent(`Your myK9Show club request: ${clubName}`);
  return `mailto:${recipient}?subject=${subject}`;
}
