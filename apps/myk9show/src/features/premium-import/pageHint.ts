/** Where to look in the PDF; nothing when the reading gave no page. */
export const pageHint = (page: number) => (page > 0 ? ` Check page ${page} of your PDF.` : '');
