import type { ClassInfo } from '../../classInfo';

/** Two days, four trials: Pat judges Container, Lynn and Pat share Interior. */
export function scheduleFixture(): ClassInfo[] {
  return ['2026-12-26', '2026-12-27'].flatMap((trialDate, day) =>
    [0, 1].flatMap(trial =>
      ['Interior', 'Container'].flatMap(element =>
        ['Master', 'Novice'].map(level => {
          const shared = element === 'Interior' && level === 'Novice';
          return {
            id: `d${day}t${trial}-${element}-${level}`,
            name: `${element} ${level}`,
            element,
            level,
            section: '',
            judgeName: shared ? 'Lynn Abbott' : 'Pat Donovan',
            trialId: `d${day}t${trial}`,
            time: `${element === 'Container' ? 8 : 9}:${level === 'Novice' ? '00' : '40'} AM`,
            ring: element === 'Container' ? '1' : level === 'Novice' ? '2' : null,
            status: 'Scheduled',
            entryCount: 4,
            userHasEntry: element === 'Container' && level === 'Novice' && day === 0,
            trialDate,
            trialTimezone: 'America/Chicago',
            trialNumber: `Trial ${trial + 1}`,
          } satisfies ClassInfo;
        })
      )
    )
  );
}
