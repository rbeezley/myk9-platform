// packages/secretary/src/results/formatters/AKCScentWorkFormatter.ts

import type { ResultFormatter, SubmissionData, AKCSubmissionData } from '../types';
import {
  akcResultCodesForOutcome,
  classifyAKCEntryOutcome,
  selectSubmittableAKCEntries,
  tallyAKCClass,
} from './akcEntryOutcome';
import { AKCUnmappableClassError, describeAKCClass, mapAKCClassCodes } from './akcClassCodes';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const CANADIAN_PROVINCES = new Set(['ON', 'AB', 'QC', 'NS', 'NB', 'MB', 'BC', 'PE', 'SK', 'NL']);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Escape the five predefined XML entities. */
function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function groupBy<T>(items: T[], keyFn: (item: T) => string): Map<string, T[]> {
  const map = new Map<string, T[]>();
  for (const item of items) {
    const key = keyFn(item);
    const arr = map.get(key) ?? [];
    arr.push(item);
    map.set(key, arr);
  }
  return map;
}

// ---------------------------------------------------------------------------
// XML generation
// ---------------------------------------------------------------------------

function generateAKCXml(data: AKCSubmissionData): string {
  const lines: string[] = [];

  lines.push('<?xml version="1.0"?>');
  lines.push(
    `<sender xmlns="http://www.akc.org" schemaVersion="1.0"` +
      ` xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"` +
      ` xsi:schemaLocation="http://www.akc.org electres.xsd"` +
      ` name="${esc(data.show.secretaryName ?? '')}"` +
      ` responseEmail="${esc(data.show.secretaryEmail ?? '')}">`
  );

  const entriesByTrial = groupBy(data.entries, e => e.trialId);

  for (const trial of data.trials) {
    lines.push(
      `  <event akceventid="${esc(trial.eventNumber ?? '')}"` +
        ` clubName="${esc(data.show.clubName ?? '')}"` +
        ` eventDate="${esc(trial.date ?? '')}">`
    );

    // Rows that never competed in this class — still a draft, never paid for,
    // declined, or moved to another class — belong in no AKC file, so they are
    // dropped before anything is emitted or counted.
    const trialEntries = selectSubmittableAKCEntries(entriesByTrial.get(trial.id) ?? []);
    const byClass = groupBy(trialEntries, e => e.classId);

    for (const [, classEntries] of byClass) {
      if (classEntries.length === 0) continue;
      const first = classEntries[0]!;
      // Fail-closed (MYK9-547). The page pre-flights with
      // `collectUnmappableAKCClasses` and blocks before getting here; if an
      // unknown class reaches the formatter anyway, no file is produced. The
      // old code returned 'SWNOVA' for anything it did not recognise, which is
      // how every Detective run was reported as Scent Work Novice A.
      const codes = mapAKCClassCodes(first.element, first.level, first.section);
      if (!codes) throw new AKCUnmappableClassError(describeAKCClass(first));
      const { primaryClass, secondaryClass } = codes;
      const courseTime = first.timeLimitSeconds != null ? `${first.timeLimitSeconds}.0` : '0.0';

      const { numEntries, numStarters, numQualifying, numWithdrawals } =
        tallyAKCClass(classEntries);

      const secondaryAttr = secondaryClass ? ` secondaryClass="${secondaryClass}"` : '';
      lines.push(
        `    <class compGroup="SCWK"` +
          ` primaryClass="${primaryClass}"${secondaryAttr}` +
          ` breedCode="ALLB" gender="C"` +
          ` courseTime="${courseTime}"` +
          ` numEntries="${numEntries}"` +
          ` numStarters="${numStarters}"` +
          ` numQualifying="${numQualifying}"` +
          ` numWithdrawals="${numWithdrawals}">`
      );

      for (const entry of classEntries) {
        const { actionCode, resultCode } = akcResultCodesForOutcome(
          classifyAKCEntryOutcome(entry),
          entry.finalPlacement
        );
        const searchTime = entry.searchTimeSeconds != null ? String(entry.searchTimeSeconds) : '0';
        const gender = entry.dogGender ?? 'B';
        const dogName = esc(entry.dogRegisteredName ?? entry.dogName);
        const akcNum = esc(entry.registrationNumber ?? '');

        lines.push(
          `      <results akcDogRegnum="${akcNum}"` +
            ` gender="${gender}"` +
            ` dogName="${dogName}"` +
            ` breedCode="ALLB"` +
            (entry.armbandNumber != null ? ` catalogNumber="${entry.armbandNumber}"` : '') +
            ` courseTime="${searchTime}"` +
            ` actionCode="${actionCode}">`
        );
        lines.push(`        <resultCode>${esc(resultCode)}</resultCode>`);
        lines.push(`        <ownerName>${esc(entry.ownerName ?? '')}</ownerName>`);

        if (entry.ownerAddress) {
          const isCanadian = CANADIAN_PROVINCES.has(entry.ownerAddress.state ?? '');
          const stateTag = isCanadian ? 'ForeignState' : 'USState';
          const zipTag = isCanadian ? 'ForeignPostalCode' : 'USPostalCode';
          const zip = (entry.ownerAddress.zip ?? '').replace(/-/g, '');
          lines.push(`        <ownerAddress>`);
          lines.push(
            `          <addressLine>${esc(entry.ownerAddress.street ?? '')}</addressLine>`
          );
          lines.push(`          <city>${esc(entry.ownerAddress.city ?? '')}</city>`);
          lines.push(`          <${stateTag}>${esc(entry.ownerAddress.state ?? '')}</${stateTag}>`);
          lines.push(`          <${zipTag}>${esc(zip)}</${zipTag}>`);
          lines.push(`        </ownerAddress>`);
        }

        lines.push(`      </results>`);
      }

      lines.push(`    </class>`);
    }

    lines.push(`  </event>`);
  }

  lines.push(`</sender>`);
  return lines.join('\n');
}

// ---------------------------------------------------------------------------
// Formatter
// ---------------------------------------------------------------------------

export const AKCScentWorkFormatter: ResultFormatter = {
  organization: 'AKC',
  sportType: 'scent_work',
  // Must match send-results' server map; submissionEmail.parity.test.ts pins them (MYK9-2095).
  submissionEmail: 'eresults@akc.org',
  formatXml(data: SubmissionData): string {
    return generateAKCXml(data as unknown as AKCSubmissionData);
  },
};
