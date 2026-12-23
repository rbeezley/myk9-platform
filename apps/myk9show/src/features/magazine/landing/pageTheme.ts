/**
 * MYK9-3366: the public Magazine page's own look (Magazine D). The wizard receipt, email and
 * entry blank keep `../tokens` and `../fonts`; only the public page reads this.
 */

export const PAPER = '#f7f2e6';
/** The masthead color when neither the show nor the club has one. */
export const DEFAULT_CLUB_COLOR = '#17352c';

const FONT_LINK_ID = 'magazine-page-google-fonts';
const FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,500;0,9..144,600;1,9..144,500;1,9..144,600&family=Source+Sans+3:ital,wght@0,400;0,600;0,700;1,400&display=swap';

export function ensureMagazinePageFontsLoaded(): void {
  if (typeof document === 'undefined' || document.getElementById(FONT_LINK_ID)) return;
  const link = document.createElement('link');
  link.id = FONT_LINK_ID;
  link.rel = 'stylesheet';
  link.href = FONT_HREF;
  document.head.appendChild(link);
}
