/**
 * The ringside sign-in link. `code` is a show's real exhibitor code, read from
 * get_show_access_codes (MYK9-3465): the server stores random codes, so one can never be
 * worked out from the show's id. With no code the link opens the empty sign-in form.
 */
export function getAtShowUrl(code?: string): string {
  const base = 'https://myk9show.com/at-show';
  return code ? `${base}?code=${encodeURIComponent(code)}` : base;
}
