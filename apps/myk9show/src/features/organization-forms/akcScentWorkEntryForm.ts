import type { EntryFormDog, EntryFormTrial } from '@/lib/reports/entryFormTypes';
import { buildClassGrid, isActiveGridEntry } from '@/lib/reports/entryFormUtils';
import type { PdfFormFillValues } from './pdfForm';
import { fillPdfForm } from './pdfForm';
import { AKC_SCENT_WORK_ENTRY_FORM_FIELDS } from './akcScentWorkEntryFormFields';
import { PDFDocument } from 'pdf-lib';
import {
  deriveJuniorStatus,
  getJuniorHandlerNumber,
} from '@/features/registries/juniorHandlerPolicy';

export type EntryGridLevel = 'Novice' | 'Advanced' | 'Excellent' | 'Master';
export type EntryGridElement =
  'Container' | 'Interior' | 'Exterior' | 'Buried' | 'Handler Discrimination';

export type EntryGridRow = Record<EntryGridElement, Record<EntryGridLevel, string>> & {
  Detective: string;
};

export const ENTRY_GRID_ROWS: readonly EntryGridRow[] = [
  {
    Container: {
      Novice: 'Novice A  B',
      Advanced: 'Advanced',
      Excellent: 'Excellent',
      Master: 'Master',
    },
    Interior: {
      Novice: 'Novice A  B_2',
      Advanced: 'Advanced_2',
      Excellent: 'Excellent_2',
      Master: 'Master_2',
    },
    Exterior: {
      Novice: 'Novice A  B_3',
      Advanced: 'Advanced_3',
      Excellent: 'Excellent_3',
      Master: 'Master_3',
    },
    Buried: {
      Novice: 'Novice A  B_4',
      Advanced: 'Advanced_4',
      Excellent: 'Excellent_4',
      Master: 'Master_4',
    },
    'Handler Discrimination': {
      Novice: 'Novice A  B_5',
      Advanced: 'Advanced_5',
      Excellent: 'Excellent_5',
      Master: 'Master_5',
    },
    Detective: 'Detect iveNovice A  B Advanced Excellent Master',
  },
  {
    Container: {
      Novice: 'Novice A  B_6',
      Advanced: 'Advanced_6',
      Excellent: 'Excellent_6',
      Master: 'Master_6',
    },
    Interior: {
      Novice: 'Novice A  B_7',
      Advanced: 'Advanced_7',
      Excellent: 'Excellent_7',
      Master: 'Master_7',
    },
    Exterior: {
      Novice: 'Novice A  B_8',
      Advanced: 'Advanced_8',
      Excellent: 'Excellent_8',
      Master: 'Master_8',
    },
    Buried: {
      Novice: 'Novice A  B_9',
      Advanced: 'Advanced_9',
      Excellent: 'Excellent_9',
      Master: 'Master_9',
    },
    'Handler Discrimination': {
      Novice: 'Novice A  B_10',
      Advanced: 'Advanced_10',
      Excellent: 'Excellent_10',
      Master: 'Master_10',
    },
    Detective: 'Detect iveNovice A  B Advanced Excellent Master_2',
  },
  {
    Container: {
      Novice: 'Novice A  B_11',
      Advanced: 'Advanced_11',
      Excellent: 'Excellent_11',
      Master: 'Master_11',
    },
    Interior: {
      Novice: 'Novice A  B_12',
      Advanced: 'Advanced_12',
      Excellent: 'Excellent_12',
      Master: 'Master_12',
    },
    Exterior: {
      Novice: 'Novice A  B_13',
      Advanced: 'Advanced_13',
      Excellent: 'Excellent_13',
      Master: 'Master_13',
    },
    Buried: {
      Novice: 'Novice A  B_14',
      Advanced: 'Advanced_14',
      Excellent: 'Excellent_14',
      Master: 'Master_14',
    },
    'Handler Discrimination': {
      Novice: 'Novice A  B_15',
      Advanced: 'Advanced_15',
      Excellent: 'Excellent_15',
      Master: 'Master_15',
    },
    Detective: 'Detect iveNovice A  B Advanced Excellent Master_3',
  },
  {
    Container: {
      Novice: 'Novice A  B_16',
      Advanced: 'Advanced_16',
      Excellent: 'Excellent_16',
      Master: 'Master_16',
    },
    Interior: {
      Novice: 'Novice A  B_17',
      Advanced: 'Advanced_17',
      Excellent: 'Excellent_17',
      Master: 'Master_17',
    },
    Exterior: {
      Novice: 'Novice A  B_18',
      Advanced: 'Advanced_18',
      Excellent: 'Excellent_18',
      Master: 'Master_18',
    },
    Buried: {
      Novice: 'Novice A  B_19',
      Advanced: 'Advanced_19',
      Excellent: 'Excellent_19',
      Master: 'Master_19',
    },
    'Handler Discrimination': {
      Novice: 'Novice A  B_20',
      Advanced: 'Advanced_20',
      Excellent: 'Excellent_20',
      Master: 'Master_20',
    },
    Detective: 'Detect iveNovice A  B Advanced Excellent Master_4',
  },
  {
    Container: {
      Novice: 'Novice A  B_21',
      Advanced: 'Advanced_21',
      Excellent: 'Excellent_21',
      Master: 'Master_21',
    },
    Interior: {
      Novice: 'Novice A  B_22',
      Advanced: 'Advanced_22',
      Excellent: 'Excellent_22',
      Master: 'Master_22',
    },
    Exterior: {
      Novice: 'Novice A  B_23',
      Advanced: 'Advanced_23',
      Excellent: 'Excellent_23',
      Master: 'Master_23',
    },
    Buried: {
      Novice: 'Novice A  B_24',
      Advanced: 'Advanced_24',
      Excellent: 'Excellent_24',
      Master: 'Master_24',
    },
    'Handler Discrimination': {
      Novice: 'Novice A  B_25',
      Advanced: 'Advanced_25',
      Excellent: 'Excellent_25',
      Master: 'Master_25',
    },
    Detective: 'Detect iveNovice A  B Advanced Excellent Master_5',
  },
  {
    Container: {
      Novice: 'Novice A  B_28',
      Advanced: 'Advanced_28',
      Excellent: 'Excellent_28',
      Master: 'Master_28',
    },
    Interior: {
      Novice: 'Novice A  B_29',
      Advanced: 'Advanced_29',
      Excellent: 'Excellent_29',
      Master: 'Master_29',
    },
    Exterior: {
      Novice: 'Novice A  B_30',
      Advanced: 'Advanced_30',
      Excellent: 'Excellent_30',
      Master: 'Master_30',
    },
    Buried: {
      Novice: 'Novice A  B_26',
      Advanced: 'Advanced_26',
      Excellent: 'Excellent_26',
      Master: 'Master_26',
    },
    'Handler Discrimination': {
      Novice: 'Novice A  B_27',
      Advanced: 'Advanced_27',
      Excellent: 'Excellent_27',
      Master: 'Master_27',
    },
    Detective: 'Detect iveNovice A  B Advanced Excellent Master_6',
  },
] as const;

const GRID_ELEMENTS: readonly EntryGridElement[] = [
  'Container',
  'Interior',
  'Exterior',
  'Buried',
  'Handler Discrimination',
] as const;

const GRID_LEVELS: readonly EntryGridLevel[] = ['Novice', 'Advanced', 'Excellent', 'Master'];

/**
 * MYK9-570: the AKC Junior Handler number to print, or null.
 *
 * Printed ONLY when the handler is actually a junior under the AKC rule (less
 * than 18 on the day of the trial): a number outlives the status, so a person
 * who competed as a junior at 16 still holds one at 30, and printing it on an
 * adult's entry form would claim junior eligibility the regulations do not give.
 *
 * Which trial day? An entry form covers every trial the dog is entered in, and
 * the field is single, so one day has to be chosen. The EARLIEST entered trial
 * date is used, and that is the MOST PERMISSIVE choice, not the strictest: the
 * handler is youngest then. The consequence is explicit — a handler whose 18th
 * birthday falls mid-weekend gets their junior number printed on the form for
 * every day of that weekend, including the days they are 18.
 *
 * It is chosen anyway because the alternative is worse for the person the rule
 * protects: this form is produced per DOG, not per trial day, so the strict
 * reading would drop the number from the days they really were a junior too. If
 * the form is ever generated per trial day, pass that day's date instead and
 * delete this paragraph. A secretary who needs the other answer edits the PDF.
 */
function resolveAkcJuniorHandlerNumber(dog: EntryFormDog, trials: EntryFormTrial[]): string | null {
  const number = getJuniorHandlerNumber(dog.handlerJuniorHandlerNumbers, 'AKC');
  if (!number) return null;

  const enteredTrialIds = new Set(
    dog.entries.filter(isActiveGridEntry).map(entry => entry.trialId)
  );
  const earliestTrialDate = trials
    .filter(trial => enteredTrialIds.has(trial.id) && trial.date)
    .map(trial => trial.date)
    .sort()[0];
  if (!earliestTrialDate) return null;

  const status = deriveJuniorStatus({
    dateOfBirth: dog.handlerDateOfBirth,
    trialDate: earliestTrialDate,
    registryId: 'AKC',
  });
  return status.kind === 'junior' ? number : null;
}

export function buildAKCScentWorkEntryFormValues(input: {
  dog: EntryFormDog;
  trials: EntryFormTrial[];
}): PdfFormFillValues {
  const { dog, trials } = input;
  const text: NonNullable<PdfFormFillValues['text']> = {};
  const checkboxes: NonNullable<PdfFormFillValues['checkboxes']> = {};

  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.akcRegisteredName, registeredName(dog));
  addText(
    text,
    AKC_SCENT_WORK_ENTRY_FORM_FIELDS.akcRegistrationNumber,
    dog.registration?.registrationNumber
  );
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.callName, dog.callName);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.dateOfBirth, formatDate(dog.dateOfBirth));
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.gender, dog.sex);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.breed, dog.breed);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.variety, dog.registration?.variety);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.breeder, dog.breeder);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.sire, dog.sire);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.dam, dog.dam);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.ownerName, personName(dog.owner));
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.ownerAddress, dog.owner.streetAddress);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.city, dog.owner.city);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.state, dog.owner.state);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.zip, dog.owner.zipCode);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.telephone, dog.owner.phone);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.email, dog.owner.email);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.phoneSignature, dog.owner.phone);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.emailSignature, dog.owner.email);
  addText(text, AKC_SCENT_WORK_ENTRY_FORM_FIELDS.handlerName, dog.handler);
  addText(
    text,
    AKC_SCENT_WORK_ENTRY_FORM_FIELDS.juniorHandlerNumber,
    resolveAkcJuniorHandlerNumber(dog, trials)
  );

  const isForeignRegistration =
    dog.registration?.organization?.toLowerCase().includes('foreign') ?? false;
  checkboxes[AKC_SCENT_WORK_ENTRY_FORM_FIELDS.akcCheckbox] =
    Boolean(dog.registration) && !isForeignRegistration;
  checkboxes[AKC_SCENT_WORK_ENTRY_FORM_FIELDS.foreignCheckbox] = isForeignRegistration;

  addGridValues({ checkboxes, dog, text, trials });

  return { checkboxes, text };
}

export function buildAKCScentWorkEntryFormFilename(dog: EntryFormDog): string {
  const dogToken = sanitizeFilenameToken(registeredName(dog) || dog.callName) || 'dog';
  const armbandToken = dog.armband != null ? `-${dog.armband}` : '';
  return `akc-entry-form-${dogToken}${armbandToken}.pdf`;
}

export function buildAKCScentWorkEntryFormPacketFilename(
  showName: string | null | undefined
): string {
  const showToken = sanitizeFilenameToken(showName ?? '') || 'show';
  return `akc-entry-form-packet-${showToken}.pdf`;
}

export async function buildAKCScentWorkEntryFormPacketPdfBytes(input: {
  dogs: EntryFormDog[];
  trials: EntryFormTrial[];
  templateBytes: Uint8Array;
}): Promise<Uint8Array> {
  const outputPdf = await PDFDocument.create();

  for (const dog of sortDogsForPacket(input.dogs)) {
    const filledBytes = await fillPdfForm(
      input.templateBytes,
      buildAKCScentWorkEntryFormValues({ dog, trials: input.trials }),
      { flatten: true }
    );
    const filledPdf = await PDFDocument.load(filledBytes);
    const copiedPages = await outputPdf.copyPages(filledPdf, filledPdf.getPageIndices());
    for (const page of copiedPages) {
      outputPdf.addPage(page);
    }
  }

  return outputPdf.save();
}

function addGridValues(input: {
  checkboxes: NonNullable<PdfFormFillValues['checkboxes']>;
  dog: EntryFormDog;
  text: NonNullable<PdfFormFillValues['text']>;
  trials: EntryFormTrial[];
}): void {
  const { checkboxes, dog, text, trials } = input;
  const trialRows = trials.slice(0, ENTRY_GRID_ROWS.length);
  const grid = buildClassGrid(dog.entries, trialRows);

  trialRows.forEach((trial, index) => {
    const rowFields = ENTRY_GRID_ROWS[index];
    if (!rowFields) return;
    const elementMap = grid.get(trial.id);

    for (const element of GRID_ELEMENTS) {
      const cell = elementMap?.get(element);
      for (const level of GRID_LEVELS) {
        checkboxes[rowFields[element][level]] = cell?.checkedLevels.has(level) ?? false;
      }
    }

    const detectiveCell = elementMap?.get('Detective');
    if (detectiveCell && detectiveCell.checkedLevels.size > 0) {
      text[rowFields.Detective] = 'X';
    }
  });
}

function addText(
  text: NonNullable<PdfFormFillValues['text']>,
  field: string,
  value: string | null | undefined
): void {
  const trimmed = value?.trim();
  if (trimmed) text[field] = trimmed;
}

function registeredName(dog: EntryFormDog): string {
  return dog.registration?.registeredName?.trim() || dog.callName;
}

function sortDogsForPacket(dogs: EntryFormDog[]): EntryFormDog[] {
  return [...dogs].sort((a, b) => {
    const armbandA = a.armband ?? Number.MAX_SAFE_INTEGER;
    const armbandB = b.armband ?? Number.MAX_SAFE_INTEGER;
    if (armbandA !== armbandB) return armbandA - armbandB;
    return registeredName(a).localeCompare(registeredName(b));
  });
}

function personName(person: { firstName: string | null; lastName: string | null }): string {
  return [person.firstName, person.lastName].filter(Boolean).join(' ').trim();
}

function formatDate(value: string | null | undefined): string | undefined {
  const date = value?.slice(0, 10);
  const match = date?.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return value ?? undefined;
  return `${match[2]}/${match[3]}/${match[1]}`;
}

function sanitizeFilenameToken(value: string): string {
  return value
    .trim()
    .replace(/[^A-Za-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
