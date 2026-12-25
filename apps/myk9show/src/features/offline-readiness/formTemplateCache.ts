/** The blank registry forms on this device, shared with sw-custom.ts (MYK9-1356, MYK9-3534). */
export const FORM_TEMPLATE_CACHE = 'registry-form-pdfs';

/**
 * Only a real PDF may be kept or counted: a removed file comes back as the app's index.html with a
 * 200, which would otherwise read as a saved form.
 */
export function isFormPdf(response: Response): boolean {
  return response.ok && (response.headers.get('content-type') ?? '').includes('application/pdf');
}
