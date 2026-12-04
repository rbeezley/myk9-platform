/** MYK9-2750: the admin emails the requester from his own mail before approving. */
export function buildRequesterMailto(email: string, clubName: string): string {
  const subject = encodeURIComponent(`Your myK9Show club request: ${clubName}`);
  return `mailto:${email}?subject=${subject}`;
}
