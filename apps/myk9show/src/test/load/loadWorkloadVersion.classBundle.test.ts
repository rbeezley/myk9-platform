import { afterEach, describe, expect, it } from 'vitest';
import {
  LOAD_WORKLOAD_VERSION,
  classBundleFromEnv,
  loadWorkloadVersion,
} from './loadWorkloadVersion';

/** MYK9-3244: a run with the class bundle on records a different workload version. */
describe('workload version with the class bundle', () => {
  const before = process.env.VITE_CLASS_BUNDLE;
  afterEach(() => {
    if (before === undefined) delete process.env.VITE_CLASS_BUNDLE;
    else process.env.VITE_CLASS_BUNDLE = before;
  });

  it('marks a class-bundle run and leaves the default unchanged', () => {
    expect(loadWorkloadVersion(false)).toBe(LOAD_WORKLOAD_VERSION);
    expect(loadWorkloadVersion(true)).toBe(`${LOAD_WORKLOAD_VERSION}+class-bundle`);
  });

  it('reads the setting the rehearsal passes', () => {
    process.env.VITE_CLASS_BUNDLE = 'true';
    expect(classBundleFromEnv()).toBe(true);
    process.env.VITE_CLASS_BUNDLE = 'false';
    expect(classBundleFromEnv()).toBe(false);
  });
});
