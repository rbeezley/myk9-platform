/**
 * MYK9-3369: the Magazine "entry submitted" screen's look (Magazine D). The wizard mounts outside
 * the public page's layout, so it carries its own colors and font link.
 */
export const GREEN = '#17352c';
export const RUST = '#b23a1e';
export const RUST_DEEP = '#8f2c14';
export const GOLD = '#9a7b45';
export const PAPER = '#f7f3e6';
export const PANEL = '#fdfaf0';
export const INK = '#1d211e';

export const DISPLAY = "'Fraunces', Georgia, serif";
export const BODY = "'Source Sans 3', system-ui, sans-serif";

const FONT_LINK_ID = 'magazine-receipt-google-fonts';
const FONT_HREF =
  'https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght@0,9..144,600;1,9..144,500;1,9..144,600&family=Source+Sans+3:wght@400;700&display=swap';

export function ensureReceiptFontsLoaded(): void {
  if (typeof document === 'undefined' || document.getElementById(FONT_LINK_ID)) return;
  const link = document.createElement('link');
  link.id = FONT_LINK_ID;
  link.rel = 'stylesheet';
  link.href = FONT_HREF;
  document.head.appendChild(link);
}
