// Stand-in for Deno-only `npm:` specifiers (web-push, jspdf, pdf-lib) so a test
// can import an edge function's index.ts to run its real auth envelope
// (MYK9-2954). Nothing here does work: a test that needs behaviour mocks the
// module it calls, and any use of these stubs fails loudly.
const refuse = (name: string) => () => {
  throw new Error(`${name} is not available in vitest: mock the caller in the test`);
};

export default { sendNotification: refuse('web-push'), setVapidDetails: () => undefined };
export const jsPDF = refuse('jspdf');
export const PDFDocument = { create: refuse('pdf-lib') };
export const StandardFonts = {};
export const rgb = refuse('pdf-lib rgb');
