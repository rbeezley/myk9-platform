import { describe, expect, it } from 'vitest';
import {
  databaseCounterDeltas,
  parseConnectionActivity,
  parseDatabaseCounters,
  renderDatabaseActivity,
  CONNECTION_ACTIVITY_SQL,
} from './loadPlatformDatabase';

describe('connection activity', () => {
  it('reads connections, running statements and blocked statements', () => {
    expect(parseConnectionActivity('42|9|3\n')).toEqual({ connections: 42, active: 9, waiting: 3 });
  });

  it('still accepts a bare connection count', () => {
    expect(parseConnectionActivity('10')).toEqual({ connections: 10 });
  });

  it('leaves its own probe out of running and blocked statements', () => {
    expect(CONNECTION_ACTIVITY_SQL.match(/pid <> pg_backend_pid\(\)/g)).toHaveLength(2);
    expect(CONNECTION_ACTIVITY_SQL).toMatch(/SELECT count\(\*\),/);
  });

  it('refuses garbage', () => {
    expect(() => parseConnectionActivity('nope')).toThrow('invalid');
  });
});

describe('database counters', () => {
  const before = parseDatabaseCounters('10|0|1|2048|0');

  it('reports growth over the run', () => {
    expect(databaseCounterDeltas(before, parseDatabaseCounters('25|1|4|10240|0'))).toEqual({
      rollbacks: 15,
      deadlocks: 1,
      tempFiles: 3,
      tempBytes: 8192,
      conflicts: 0,
    });
  });

  it('gives no growth when a read is missing or the counters reset', () => {
    expect(databaseCounterDeltas(before, undefined)).toBeUndefined();
    expect(databaseCounterDeltas(before, parseDatabaseCounters('1|0|0|0|0'))).toBeUndefined();
  });

  it('refuses a malformed row', () => {
    expect(() => parseDatabaseCounters('1|2|3')).toThrow('invalid');
  });

  it('renders n/a for missing data and says what SQL cannot see', () => {
    const text = renderDatabaseActivity(undefined);
    expect(text).toContain('n/a');
    expect(text).toContain('Not measured here');
    expect(text).toContain('pooled connection');
  });
});
