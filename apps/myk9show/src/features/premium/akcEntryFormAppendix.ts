import { PDFDocument, PDFName } from 'pdf-lib';
import type { GeneratedPremium } from '@/types/premium-types';
import {
  AKC_ENTRY_FORM_ROW_COUNT,
  addTrialKeyPages,
  akcEntryFormTrials,
  chunkTrialsForForm,
  fillAkcEntryFormForShow,
} from './akcEntryFormFill';
import { getOrganizationFormTemplateUrl } from '@/features/organization-forms/organizationFormTemplates';

/**
 * MYK9-2057: AKC Ch. 3 §15 wants "an official AKC entry form" in the premium. The official form is
 * the AKC Scent Work fillable PDF the Reports page fills per dog (`akc-scent-work-entry-form`), so
 * the premium ends with that same blank template. react-pdf cannot embed an existing PDF page, so
 * the join happens on the rendered bytes, after the style-specific layout, which is why every
 * style gets it. The published premium goes through `appendAkcEntryForm`.
 */

/**
 * AKC premiums only (`premium.org` is the registry id the premium was generated for), and only when
 * a trial is Scent Work: the template is the Scent Work form, so an AKC show of another sport
 * does not get it.
 */
export function premiumHasAkcEntryForm(premium: GeneratedPremium): boolean {
  return premium.org === 'AKC' && akcEntryFormTrials(premium).length > 0;
}

async function fetchAkcEntryFormTemplate(): Promise<Uint8Array> {
  const response = await fetch(getOrganizationFormTemplateUrl('akc-scent-work-entry-form'));
  if (!response.ok) throw new Error('Unable to load the AKC Scent Work entry form template.');
  return new Uint8Array(await response.arrayBuffer());
}

/**
 * The premium PDF with the blank official AKC entry form as its last page(s).
 *
 * The premium's pages are inserted in front of the template's, rather than the template's pages
 * copied onto the premium: `copyPages` brings widget annotations but not the document's AcroForm,
 * so the form would print but no longer fill. Building on the template keeps its field tree.
 */
export async function appendAkcEntryForm(
  premiumPdf: Blob,
  premium: GeneratedPremium,
  loadTemplate: () => Promise<Uint8Array> = fetchAkcEntryFormTemplate
): Promise<Blob> {
  const templateBytes = await loadTemplate();
  const [premiumDoc, formDoc] = await Promise.all([
    PDFDocument.load(await premiumPdf.arrayBuffer()),
    PDFDocument.load(templateBytes),
  ]);
  // One copy of the form carries six trials. The first stays fillable (it is the template itself);
  // a show with more trials gets a further copy per six, flattened so the copies' field names
  // cannot collide.
  const [firstChunk, ...moreChunks] = chunkTrialsForForm(akcEntryFormTrials(premium));
  const chunkTrials = akcEntryFormTrials(premium);
  let keyOverflowed = (await fillAkcEntryFormForShow(formDoc, premium, firstChunk ?? []))
    .keyOverflowed;
  for (const [index, chunk] of moreChunks.entries()) {
    const extra = await PDFDocument.load(templateBytes);
    const result = await fillAkcEntryFormForShow(
      extra,
      premium,
      chunk,
      (index + 1) * AKC_ENTRY_FORM_ROW_COUNT + 1
    );
    keyOverflowed = keyOverflowed || result.keyOverflowed;
    extra.getForm().flatten();
    const [page] = await formDoc.copyPages(extra, [0]);
    formDoc.addPage(page);
  }
  if (keyOverflowed) await addTrialKeyPages(formDoc, chunkTrials);
  const premiumPages = await formDoc.copyPages(premiumDoc, premiumDoc.getPageIndices());
  premiumPages.forEach((page, index) => formDoc.insertPage(index, page));
  // The template is a tagged PDF whose structure tree covers only its own page. Kept, it would
  // tell a screen reader the document is just the form; untagged, readers follow page order,
  // premium first. (The react-pdf premium itself is untagged.)
  formDoc.catalog.delete(PDFName.of('StructTreeRoot'));
  formDoc.catalog.delete(PDFName.of('MarkInfo'));
  const bytes = await formDoc.save();
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}
