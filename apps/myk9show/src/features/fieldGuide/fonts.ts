/**
 * Field Guide typography: National Park (headings) over Public Sans, the public show page's faces.
 * Loaded the first time a Field Guide surface mounts, not in `index.html`; the app's CSP already
 * permits Google Fonts.
 */
const FIELD_GUIDE_PARK_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=National+Park:wght@500;700;800&family=Public+Sans:wght@400;600;700&display=swap';

export const FIELD_GUIDE_HEAD_FAMILY = "'National Park', 'Zilla Slab', serif";
export const FIELD_GUIDE_BODY_FAMILY = "'Public Sans', system-ui, sans-serif";

const PARK_FONT_LINK_ID = 'field-guide-park-fonts';

export function ensureFieldGuideParkFontsLoaded(): void {
  if (typeof document === 'undefined' || document.getElementById(PARK_FONT_LINK_ID)) return;
  const link = document.createElement('link');
  link.id = PARK_FONT_LINK_ID;
  link.rel = 'stylesheet';
  link.href = FIELD_GUIDE_PARK_FONTS_HREF;
  document.head.appendChild(link);
}
