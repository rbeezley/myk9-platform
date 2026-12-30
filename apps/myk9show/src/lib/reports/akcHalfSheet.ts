import { isFormPdf } from '@/features/offline-readiness/formTemplateCache';
import type { ScoreSheetValues } from '@/features/organization-forms/akcScentWorkScoreSheet';
import { getOrganizationFormTemplateUrl } from '@/features/organization-forms/organizationFormTemplates';
// The same `lib` -> `pages` dependency `toScoresheetModel.ts` already carries.
import { buildClassReportProps } from '@/pages/secretary/ReportsPage/reportDataMapping';
import { toScoresheetModel } from './toScoresheetModel';
import type { ReportDataSet } from './types';

export const HALF_SHEET_NOT_SAVED =
  'The AKC half sheet form is not saved on this device. Connect to the internet and open it once, or use Save for show day before the show.';

/**
 * AKC's own score sheet, two dogs to a page (MYK9-3818). The dogs, their order and the class order
 * are the ones the full-width score sheet prints: both read `toScoresheetModel`.
 */
export async function renderAkcHalfSheet(
  dataset: ReportDataSet,
  sortOrder: string
): Promise<Uint8Array> {
  const form = await loadForm();
  return form.buildAKCScentWorkScoreSheetPdfBytes({
    classes: halfSheetClasses(form, dataset, sortOrder),
    templateBytes: await readTemplate(),
  });
}

/** The form drawer carries pdf-lib, so it loads only when a half sheet is asked for. */
const loadForm = () => import('@/features/organization-forms/akcScentWorkScoreSheet');

type Form = Awaited<ReturnType<typeof loadForm>>;
type Header = ReturnType<Form['buildAKCScentWorkScoreSheetHeader']>;

/** One list of half-sheet values per class that has a dog to run. */
export function halfSheetClasses(
  form: Form,
  dataset: ReportDataSet,
  sortOrder: string
): ScoreSheetValues[][] {
  const runners = new Map<string, ScoreSheetValues[]>();
  const headers = new Map<string, Header>();

  for (const page of toScoresheetModel(dataset, sortOrder).pages) {
    if (page.kind !== 'score-recording') continue;
    for (const entry of page.entries) {
      const classId = entry.classId ?? '';
      let header = headers.get(classId);
      if (!header) {
        header = form.buildAKCScentWorkScoreSheetHeader(classProps(dataset, classId, sortOrder));
        headers.set(classId, header);
        runners.set(classId, []);
      }
      runners.get(classId)!.push({
        ...header,
        armNumber: entry.armband ? String(entry.armband) : '',
        breed: entry.breed,
        callName: entry.callName,
      });
    }
  }

  return [...runners.values()];
}

function classProps(dataset: ReportDataSet, classId: string, sortOrder: string) {
  const source = dataset.pages.find(page => page.classData?.id === classId);
  const props =
    source?.classData &&
    buildClassReportProps({
      show: dataset.show,
      trials: [source.trial],
      classes: [source.classData],
      entries: [],
      scope: { kind: 'class', showId: dataset.show.id, trialId: source.trial.id, classId },
      sortOrder,
    });
  if (!props) throw new Error('A class on the score sheet could not be read.');
  return props;
}

async function readTemplate(): Promise<Uint8Array> {
  const response = await fetch(getOrganizationFormTemplateUrl('akc-scent-work-score-sheet')).catch(
    () => null
  );
  if (!response || !isFormPdf(response)) throw new Error(HALF_SHEET_NOT_SAVED);
  return new Uint8Array(await response.arrayBuffer());
}
