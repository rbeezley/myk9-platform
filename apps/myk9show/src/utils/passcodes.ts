/**
 * The ringside sign-in link. `code` is a show's real exhibitor code, read from
 * get_show_access_codes (MYK9-3465): the server stores random codes, so one can never be
 * worked out from the show's id. With no code the link opens the empty sign-in form.
 */
export function getAtShowUrl(code?: string): string {
  const base = 'https://myk9show.com/at-show';
  return code ? `${base}?code=${encodeURIComponent(code)}` : base;
}

/**
 * The link a judge's QR code carries (MYK9-3705). The code is after `#`, so no server or log
 * receives it; boot/scannedJoinCode.ts reads it and removes it from the address bar.
 */
export function getJudgeJoinUrl(code: string): string {
  return `https://myk9show.com/at-show#code=${encodeURIComponent(code)}`;
}
