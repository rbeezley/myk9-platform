// packages/secretary/src/results/__tests__/AKCScentWorkFormatter.test.ts

import { describe, it, expect } from 'vitest';
import { AKCScentWorkFormatter } from '../formatters/AKCScentWorkFormatter';
import { AKCUnmappableClassError, collectUnmappableAKCClasses } from '../formatters/akcClassCodes';
import type { AKCSubmissionData, AKCSubmissionEntry } from '../types';

// ---------------------------------------------------------------------------
// Test data builders
// ---------------------------------------------------------------------------

function makeShow(overrides: Partial<AKCSubmissionData['show']> = {}): AKCSubmissionData['show'] {
  return {
    id: 'show-1',
    name: 'Spring Scent Trial',
    clubName: 'Acme K9 Club',
    date: '2026-05-10',
    clubLicenseNumber: '12345',
    secretaryName: 'Jane Secretary',
    secretaryEmail: 'jane@example.com',
    ...overrides,
  };
}

function makeTrial(
  overrides: Partial<AKCSubmissionData['trials'][number]> = {}
): AKCSubmissionData['trials'][number] {
  return {
    id: 'trial-1',
    trialNumber: 1,
    date: '2026-05-10',
    judgeName: 'Bob Judge',
    organization: 'AKC',
    sportType: 'scent_work',
    eventNumber: '2026193001',
    ...overrides,
  };
}

function makeEntry(overrides: Partial<AKCSubmissionEntry> = {}): AKCSubmissionEntry {
  return {
    dogName: 'Fluffy',
    breed: 'Unknown',
    registrationNumber: 'HP12345601',
    handlerName: 'Alice Handler',
    className: 'Novice A - Container',
    element: 'Container',
    level: 'Novice',
    section: 'A',
    resultCode: 'Q',
    searchTimeSeconds: 14.5,
    totalFaults: 0,
    finalPlacement: 1,
    armbandNumber: 101,
    trialId: 'trial-1',
    classId: 'class-1',
    dogRegisteredName: 'Acme Fluffy The First',
    dogGender: 'B',
    ownerName: 'Alice Owner',
    ownerAddress: {
      street: '123 Main St',
      city: 'Columbus',
      state: 'OH',
      zip: '43215',
      country: 'US',
    },
    timeLimitSeconds: 120,
    // Real `public.entries` values — see akcEntryOutcome.ts for the full
    // CHECK-constraint vocabulary. A fixture that invents its own status
    // strings is how MYK9-323 stayed green while every qualifier shipped NQ.
    entryStatus: 'completed',
    checkInStatus: 'completed',
    resultStatus: 'qualified',
    ...overrides,
  };
}

function makeData(overrides: Partial<AKCSubmissionData> = {}): AKCSubmissionData {
  return {
    show: makeShow(),
    trials: [makeTrial()],
    entries: [],
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('AKCScentWorkFormatter', () => {
  it('has organization AKC', () => {
    expect(AKCScentWorkFormatter.organization).toBe('AKC');
  });

  it('has sportType scent_work', () => {
    expect(AKCScentWorkFormatter.sportType).toBe('scent_work');
  });

  it('shows the AKC regulations results address (MYK9-2095)', () => {
    expect(AKCScentWorkFormatter.submissionEmail).toBe('eresults@akc.org');
  });

  describe('sender element', () => {
    it('starts with XML declaration', () => {
      const xml = AKCScentWorkFormatter.formatXml(makeData());
      expect(xml.startsWith('<?xml version="1.0"?>')).toBe(true);
    });

    it('has correct xmlns and schemaVersion', () => {
      const xml = AKCScentWorkFormatter.formatXml(makeData());
      expect(xml).toContain('xmlns="http://www.akc.org"');
      expect(xml).toContain('schemaVersion="1.0"');
    });

    it('includes secretary name in sender name attribute', () => {
      const xml = AKCScentWorkFormatter.formatXml(makeData());
      expect(xml).toContain('name="Jane Secretary"');
    });

    it('includes secretary email in responseEmail attribute', () => {
      const xml = AKCScentWorkFormatter.formatXml(makeData());
      expect(xml).toContain('responseEmail="jane@example.com"');
    });

    it('escapes ampersands in secretary name', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({ show: makeShow({ secretaryName: 'Jane & Bob' }) })
      );
      expect(xml).toContain('name="Jane &amp; Bob"');
      expect(xml).not.toContain('name="Jane & Bob"');
    });
  });

  describe('event element', () => {
    it('produces one event per trial', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          trials: [
            makeTrial({ id: 'trial-1', eventNumber: '2026193001', date: '2026-05-10' }),
            makeTrial({ id: 'trial-2', eventNumber: '2026193002', date: '2026-05-11' }),
          ],
        })
      );
      expect((xml.match(/<event /g) ?? []).length).toBe(2);
      expect(xml).toContain('akceventid="2026193001"');
      expect(xml).toContain('akceventid="2026193002"');
    });

    it('includes club name in event', () => {
      const xml = AKCScentWorkFormatter.formatXml(makeData());
      expect(xml).toContain('clubName="Acme K9 Club"');
    });

    it('includes event date', () => {
      const xml = AKCScentWorkFormatter.formatXml(makeData());
      expect(xml).toContain('eventDate="2026-05-10"');
    });
  });

  describe('class element', () => {
    it('groups entries from the same class into one class element', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({ classId: 'class-1', armbandNumber: 101 }),
            makeEntry({ classId: 'class-1', armbandNumber: 102, finalPlacement: 2 }),
          ],
        })
      );
      expect((xml.match(/<class /g) ?? []).length).toBe(1);
    });

    it('creates separate class elements for different classes', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({ classId: 'class-1' }),
            makeEntry({
              classId: 'class-2',
              element: 'Interior',
              level: 'Novice',
              section: 'A',
              trialId: 'trial-1',
            }),
          ],
        })
      );
      expect((xml.match(/<class /g) ?? []).length).toBe(2);
    });

    it('sets compGroup to SCWK', () => {
      const xml = AKCScentWorkFormatter.formatXml(makeData({ entries: [makeEntry()] }));
      expect(xml).toContain('compGroup="SCWK"');
    });

    it('sets breedCode to ALLB on class', () => {
      const xml = AKCScentWorkFormatter.formatXml(makeData({ entries: [makeEntry()] }));
      expect(xml).toContain('breedCode="ALLB"');
    });

    it('sets gender to C (combined) on class', () => {
      const xml = AKCScentWorkFormatter.formatXml(makeData({ entries: [makeEntry()] }));
      expect(xml).toContain('gender="C"');
    });

    it('formats courseTime as seconds.0 from timeLimitSeconds', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({ entries: [makeEntry({ timeLimitSeconds: 120 })] })
      );
      expect(xml).toContain('courseTime="120.0"');
    });

    it('computes numEntries excluding withdrawals', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({ classId: 'class-1', armbandNumber: 101, entryStatus: 'completed' }),
            makeEntry({ classId: 'class-1', armbandNumber: 102, entryStatus: 'completed' }),
            makeEntry({ classId: 'class-1', armbandNumber: 103, entryStatus: 'withdrawn' }),
          ],
        })
      );
      expect(xml).toContain('numEntries="2"');
      expect(xml).toContain('numWithdrawals="1"');
    });

    it('computes numStarters excluding absent entries', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({ classId: 'class-1', armbandNumber: 101, checkInStatus: 'completed' }),
            makeEntry({
              classId: 'class-1',
              armbandNumber: 102,
              resultStatus: 'absent',
              finalPlacement: null,
            }),
          ],
        })
      );
      expect(xml).toContain('numEntries="2"');
      expect(xml).toContain('numStarters="1"');
    });

    it('computes numQualifying from qualified results, placed or not', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              classId: 'class-1',
              armbandNumber: 101,
              finalPlacement: 1,
              resultStatus: 'qualified',
            }),
            makeEntry({
              classId: 'class-1',
              armbandNumber: 102,
              finalPlacement: null,
              resultStatus: 'qualified',
            }),
            makeEntry({
              classId: 'class-1',
              armbandNumber: 103,
              finalPlacement: null,
              resultStatus: 'nq',
            }),
          ],
        })
      );
      expect(xml).toContain('numQualifying="2"');
    });
  });

  describe('primaryClass mapping', () => {
    // (element, level, section, expected). MYK9-547: the Detective row carries
    // the real shape — a standalone ELEMENT with an empty level, which is what
    // `sport_class_rules` stores and what the adapter coalesces NULL into.
    // Keyed on `level` alone it fell through to the old 'SWNOVA' fallback.
    const cases: Array<[string, string, string, string]> = [
      ['Container', 'Novice', 'A', 'SWNOVA'],
      ['Container', 'Novice', 'B', 'SWNOVB'],
      ['Container', 'Advanced', '', 'SWADV'],
      ['Container', 'Excellent', '', 'SWEXC'],
      ['Container', 'Master', '', 'SWMAST'],
      ['Detective', '', '', 'SWDC'],
    ];

    for (const [element, level, section, expected] of cases) {
      it(`maps ${element} ${level} ${section} to ${expected}`.replace(/\s+/g, ' '), () => {
        const xml = AKCScentWorkFormatter.formatXml(
          makeData({
            entries: [makeEntry({ element, level, section: section || null })],
          })
        );
        expect(xml).toContain(`primaryClass="${expected}"`);
      });
    }

    it('never reports a Detective run as Novice A', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({ element: 'Detective', level: '', section: null, className: 'Detective' }),
          ],
        })
      );
      expect(xml).not.toContain('primaryClass="SWNOVA"');
    });
  });

  describe('fail-closed class mapping (MYK9-547)', () => {
    // The old mapper ended in `return 'SWNOVA'`, so anything it did not
    // recognise shipped to AKC as Scent Work Novice A. Nothing may map by
    // accident now: an unknown class produces no file at all.
    const unmappable: Array<[string, Partial<AKCSubmissionEntry>]> = [
      ['an unknown element', { element: 'Vehicle', level: 'Novice', section: 'A' }],
      ['an unknown level', { element: 'Container', level: 'Championship', section: null }],
      ['Novice with no A/B section', { element: 'Container', level: 'Novice', section: null }],
      ['Detective carrying a level', { element: 'Detective', level: 'Master', section: null }],
      ['Detective carrying a section', { element: 'Detective', level: '', section: 'A' }],
      ['a class with no element at all', { element: '', level: '', section: null }],
    ];

    for (const [label, overrides] of unmappable) {
      it(`refuses to build a file for ${label}`, () => {
        expect(() =>
          AKCScentWorkFormatter.formatXml(makeData({ entries: [makeEntry(overrides)] }))
        ).toThrow(AKCUnmappableClassError);
      });
    }

    it('names the offending class in the error', () => {
      expect(() =>
        AKCScentWorkFormatter.formatXml(
          makeData({
            entries: [
              makeEntry({ element: 'Vehicle', level: 'Novice', className: 'Vehicle Novice A' }),
            ],
          })
        )
      ).toThrow(/Vehicle Novice A/);
    });

    it('collects the unmappable class names for the secretary, de-duplicated by class', () => {
      const entries = [
        makeEntry({
          element: 'Vehicle',
          level: 'Novice',
          section: 'A',
          className: 'Vehicle Novice A',
        }),
        makeEntry({
          element: 'Vehicle',
          level: 'Novice',
          section: 'A',
          className: 'Vehicle Novice A',
        }),
        makeEntry({ element: 'Detective', level: '', section: null, className: 'Detective' }),
        makeEntry({
          element: 'Container',
          level: 'Master',
          section: null,
          className: 'Container Master',
        }),
      ];
      expect(collectUnmappableAKCClasses(entries)).toEqual([
        {
          classId: 'class-1',
          className: 'Vehicle Novice A',
          element: 'Vehicle',
          level: 'Novice',
          section: 'A',
        },
      ]);
    });

    it('keeps two distinct classes that happen to hold identical values', () => {
      // The show wizard writes the literal 'Unknown' into element and level, so
      // several classes can carry byte-identical triples. The secretary has to
      // fix each one; collapsing them on the triple would hide all but the first.
      const broken = { element: 'Unknown', level: 'Unknown', section: null, className: 'Unknown' };
      const result = collectUnmappableAKCClasses([
        makeEntry({ ...broken, classId: 'class-1', armbandNumber: 101 }),
        makeEntry({ ...broken, classId: 'class-1', armbandNumber: 102 }),
        makeEntry({ ...broken, classId: 'class-2', armbandNumber: 103 }),
      ]);
      expect(result).toHaveLength(2);
      expect(result.map(c => c.classId)).toEqual(['class-1', 'class-2']);
    });

    it('reports no unmappable classes for a Detective entry', () => {
      expect(
        collectUnmappableAKCClasses([makeEntry({ element: 'Detective', level: '', section: null })])
      ).toEqual([]);
    });
  });

  describe('secondaryClass mapping', () => {
    const cases: Array<[string, string]> = [
      ['Container', 'CONTAINR'],
      ['Interior', 'INTERIOR'],
      ['Exterior', 'EXTERIOR'],
      ['Buried', 'BURIED'],
      ['Handler Discrimination', 'HANDDISC'],
    ];

    for (const [element, expected] of cases) {
      it(`maps ${element} to ${expected}`, () => {
        const xml = AKCScentWorkFormatter.formatXml(
          makeData({ entries: [makeEntry({ element })] })
        );
        expect(xml).toContain(`secondaryClass="${expected}"`);
      });
    }

    it('omits secondaryClass for Detective', () => {
      // MYK9-547 — `level: ''` is the real shape: Detective is a standalone
      // element and `sport_class_rules.level` is NULL for it.
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [makeEntry({ level: '', element: 'Detective', section: null })],
        })
      );
      expect(xml).not.toContain('secondaryClass=');
      expect(xml).toContain('primaryClass="SWDC"');
    });
  });

  describe('results element', () => {
    it('includes AKC registration number', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({ entries: [makeEntry({ registrationNumber: 'HP66613103' })] })
      );
      expect(xml).toContain('akcDogRegnum="HP66613103"');
    });

    it('exports empty string for missing AKC reg number (not null/undefined)', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({ entries: [makeEntry({ registrationNumber: null })] })
      );
      expect(xml).toContain('akcDogRegnum=""');
      expect(xml).not.toContain('akcDogRegnum="null"');
      expect(xml).not.toContain('akcDogRegnum="undefined"');
    });

    it('uses dogRegisteredName for dogName attribute', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              dogName: 'CallName',
              dogRegisteredName: 'Acme Fluffy The First',
            }),
          ],
        })
      );
      expect(xml).toContain('dogName="Acme Fluffy The First"');
    });

    it('falls back to dogName when dogRegisteredName is null', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [makeEntry({ dogName: 'CallName', dogRegisteredName: null })],
        })
      );
      expect(xml).toContain('dogName="CallName"');
    });

    it('includes armband number as catalogNumber', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({ entries: [makeEntry({ armbandNumber: 145 })] })
      );
      expect(xml).toContain('catalogNumber="145"');
    });

    // MYK9-977 — a missing armband used to be written as catalogNumber="0".
    it('never writes catalogNumber 0 for an entry with no armband', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({ armbandNumber: null, entryStatus: 'withdrawn' }),
            makeEntry({ armbandNumber: 101 }),
          ],
        })
      );
      expect(xml).not.toContain('catalogNumber="0"');
      expect(xml).not.toContain('catalogNumber=""');
      expect(xml.match(/catalogNumber="/g)).toHaveLength(1);
      expect(xml).toContain('catalogNumber="101"');
    });

    it('includes search time as courseTime', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({ entries: [makeEntry({ searchTimeSeconds: 17.5 })] })
      );
      expect(xml).toContain('courseTime="17.5"');
    });
  });

  describe('actionCode / resultCode mapping', () => {
    it('maps withdrawn → WHLD / EXO', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              entryStatus: 'withdrawn',
              checkInStatus: null,
              resultStatus: 'pending',
              finalPlacement: null,
            }),
          ],
        })
      );
      expect(xml).toContain('actionCode="WHLD"');
      expect(xml).toContain('<resultCode>EXO</resultCode>');
    });

    it('maps result_status absent → ABSN / A', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              entryStatus: 'absent',
              checkInStatus: 'no-status',
              resultStatus: 'absent',
              finalPlacement: null,
            }),
          ],
        })
      );
      expect(xml).toContain('actionCode="ABSN"');
      expect(xml).toContain('<resultCode>A</resultCode>');
    });

    it('maps a gate-pulled dog (check_in_status "pulled") → ABSN / A', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              entryStatus: 'confirmed',
              checkInStatus: 'pulled',
              resultStatus: 'pending',
              finalPlacement: null,
            }),
          ],
        })
      );
      expect(xml).toContain('actionCode="ABSN"');
      expect(xml).toContain('<resultCode>A</resultCode>');
    });

    it('maps excused → EXCU / EXO', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              entryStatus: 'completed',
              checkInStatus: 'completed',
              resultStatus: 'excused',
              finalPlacement: null,
            }),
          ],
        })
      );
      expect(xml).toContain('actionCode="EXCU"');
      expect(xml).toContain('<resultCode>EXO</resultCode>');
    });

    // MYK9-1011: a DQ gets its own pair, never the excused one. DISQ is the
    // action code mySWT submitted to AKC (docs/mySWT/mod_XML.bas).
    it('maps disqualified → DISQ / DQ, apart from excused', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              entryStatus: 'completed',
              checkInStatus: 'completed',
              resultStatus: 'disqualified',
              finalPlacement: null,
            }),
          ],
        })
      );
      expect(xml).toContain('actionCode="DISQ"');
      expect(xml).toContain('<resultCode>DQ</resultCode>');
      expect(xml).not.toContain('actionCode="EXCU"');
      expect(xml).not.toContain('<resultCode>EXO</resultCode>');
      // Still a starter that did not qualify in the class header.
      expect(xml).toContain('numStarters="1"');
      expect(xml).toContain('numQualifying="0"');
    });

    it('maps placement 1 → PLAC / 1', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              entryStatus: 'completed',
              checkInStatus: 'completed',
              resultStatus: 'qualified',
              finalPlacement: 1,
            }),
          ],
        })
      );
      expect(xml).toContain('actionCode="PLAC"');
      expect(xml).toContain('<resultCode>1</resultCode>');
    });

    it('maps placement 4 → PLAC / 4', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              entryStatus: 'completed',
              checkInStatus: 'completed',
              resultStatus: 'qualified',
              finalPlacement: 4,
            }),
          ],
        })
      );
      expect(xml).toContain('actionCode="PLAC"');
      expect(xml).toContain('<resultCode>4</resultCode>');
    });

    it('maps qualified with no placement → CNT / Q', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              entryStatus: 'completed',
              checkInStatus: 'completed',
              resultStatus: 'qualified',
              finalPlacement: null,
            }),
          ],
        })
      );
      expect(xml).toContain('actionCode="CNT"');
      expect(xml).toContain('<resultCode>Q</resultCode>');
    });

    it('maps explicit NQ → CNT / NQ', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              entryStatus: 'completed',
              checkInStatus: 'completed',
              resultStatus: 'nq',
              finalPlacement: null,
            }),
          ],
        })
      );
      expect(xml).toContain('actionCode="CNT"');
      expect(xml).toContain('<resultCode>NQ</resultCode>');
    });

    it('maps an unscored entry (result_status "pending") → CNT / NQ', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              entryStatus: 'completed',
              checkInStatus: 'completed',
              resultStatus: 'pending',
              finalPlacement: null,
            }),
          ],
        })
      );
      expect(xml).toContain('actionCode="CNT"');
      expect(xml).toContain('<resultCode>NQ</resultCode>');
    });
  });

  // MYK9-323 — the whole-file shape of the bug: a class where every dog
  // qualified and only one was placed used to emit three NQs.
  it('reports a fully qualifying class without a single NQ', () => {
    const xml = AKCScentWorkFormatter.formatXml(
      makeData({
        entries: [
          makeEntry({
            classId: 'class-1',
            armbandNumber: 101,
            resultStatus: 'qualified',
            finalPlacement: 1,
          }),
          makeEntry({
            classId: 'class-1',
            armbandNumber: 102,
            resultStatus: 'qualified',
            finalPlacement: null,
          }),
          makeEntry({
            classId: 'class-1',
            armbandNumber: 103,
            resultStatus: 'qualified',
            finalPlacement: null,
          }),
          makeEntry({
            classId: 'class-1',
            armbandNumber: 104,
            resultStatus: 'qualified',
            finalPlacement: null,
          }),
        ],
      })
    );
    expect(xml).not.toContain('<resultCode>NQ</resultCode>');
    expect(xml.match(/<resultCode>Q<\/resultCode>/g)).toHaveLength(3);
    expect(xml).toContain('<resultCode>1</resultCode>');
    expect(xml).toContain('numQualifying="4"');
    expect(xml).toContain('numStarters="4"');
  });

  describe('owner address', () => {
    it('uses USState and USPostalCode for US addresses', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              ownerAddress: {
                street: '123 Main St',
                city: 'Columbus',
                state: 'OH',
                zip: '43215',
                country: 'US',
              },
            }),
          ],
        })
      );
      expect(xml).toContain('<USState>OH</USState>');
      expect(xml).toContain('<USPostalCode>43215</USPostalCode>');
      expect(xml).not.toContain('ForeignState');
    });

    it('uses ForeignState and ForeignPostalCode for Canadian addresses', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              ownerAddress: {
                street: '456 Maple Ave',
                city: 'Ottawa',
                state: 'ON',
                zip: 'K1A0A6',
                country: 'CA',
              },
            }),
          ],
        })
      );
      expect(xml).toContain('<ForeignState>ON</ForeignState>');
      expect(xml).toContain('<ForeignPostalCode>K1A0A6</ForeignPostalCode>');
      expect(xml).not.toContain('USState');
    });

    it('strips hyphens from US zip codes', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({
          entries: [
            makeEntry({
              ownerAddress: {
                street: '1 Park Ave',
                city: 'New York',
                state: 'NY',
                zip: '10001-1234',
                country: 'US',
              },
            }),
          ],
        })
      );
      expect(xml).toContain('<USPostalCode>100011234</USPostalCode>');
    });

    it('omits ownerAddress element when ownerAddress is null', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({ entries: [makeEntry({ ownerAddress: null })] })
      );
      expect(xml).not.toContain('<ownerAddress>');
    });
  });

  describe('gender', () => {
    it('uses D for male dogs', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({ entries: [makeEntry({ dogGender: 'D' })] })
      );
      expect(xml).toContain('gender="D"');
    });

    it('uses B for female dogs', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({ entries: [makeEntry({ dogGender: 'B' })] })
      );
      expect(xml).toContain('gender="B"');
    });

    it('defaults to B when dogGender is null', () => {
      const xml = AKCScentWorkFormatter.formatXml(
        makeData({ entries: [makeEntry({ dogGender: null })] })
      );
      expect(xml).toContain('gender="B"');
    });
  });

  describe('multi-trial show', () => {
    it('only includes entries from each trial in the correct event', () => {
      const xml = AKCScentWorkFormatter.formatXml({
        show: makeShow(),
        trials: [
          makeTrial({ id: 'trial-1', eventNumber: 'EV001', date: '2026-05-10' }),
          makeTrial({ id: 'trial-2', eventNumber: 'EV002', date: '2026-05-11' }),
        ],
        entries: [
          makeEntry({ trialId: 'trial-1', armbandNumber: 101 }),
          makeEntry({ trialId: 'trial-2', armbandNumber: 201 }),
        ],
      });
      // Both events present
      expect(xml).toContain('akceventid="EV001"');
      expect(xml).toContain('akceventid="EV002"');
    });
  });
});
