import { appendFileSync, existsSync, readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { evaluateStepVerdict, STEP_CRITERIA } from '../src/test/load/loadStepVerdict';

/**
 * Judges one load-rehearsal run for the step series (MYK9-3026) and tells the
 * workflow whether to continue. Prints `passed=true|false` to GITHUB_OUTPUT.
 * Anything unreadable is a fail: a series must never climb on missing evidence.
 */
const directory = resolve(process.argv[2] ?? process.env.LOAD_TEST_EVIDENCE_DIR ?? '');
const sessions = process.env.LOAD_TEST_SESSIONS ?? '?';

function newestEvidenceFile(): string | undefined {
  if (!existsSync(directory)) return undefined;
  return readdirSync(directory)
    .filter(name => name.endsWith('.json'))
    .sort()
    .at(-1);
}

function emit(passed: boolean, lines: readonly string[]): void {
  const heading = `Step ${sessions} sessions: ${passed ? 'PASS' : 'FAIL'}`;
  // A failed step ends the series: the job goes red so a stopped series is never mistaken for a
  // finished one. The workflow's closing step still runs (always()).
  if (!passed) process.exitCode = 1;
  console.log([heading, ...lines.map(line => `- ${line}`)].join('\n'));
  if (process.env.GITHUB_OUTPUT) {
    appendFileSync(process.env.GITHUB_OUTPUT, `passed=${passed}\n`);
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(
      process.env.GITHUB_STEP_SUMMARY,
      `\n### ${heading}\n\nCriteria: errors under ${STEP_CRITERIA.errorRateMax * 100}%, API and scoring p95 under ${STEP_CRITERIA.apiP95MaxMs} ms, DB CPU peak under ${STEP_CRITERIA.peakCpuMaxPercent}%, no statement timeouts, at least ${STEP_CRITERIA.workflowCompletionMin * 100}% of workflows finish.\n\n${lines.map(line => `- ${line}`).join('\n')}\n`
    );
  }
}

const file = newestEvidenceFile();
if (!file) {
  emit(false, [`No evidence file found in ${directory}.`]);
} else {
  try {
    const evidence = JSON.parse(readFileSync(resolve(directory, file), 'utf8')) as {
      observation?: Parameters<typeof evaluateStepVerdict>[0];
      evaluation?: Parameters<typeof evaluateStepVerdict>[1];
    };
    if (!evidence.observation) {
      emit(false, ['Evidence has no observation.']);
    } else {
      const verdict = evaluateStepVerdict(evidence.observation, evidence.evaluation);
      emit(verdict.passed, verdict.passed ? ['Every criterion met.'] : [...verdict.failures]);
    }
  } catch (error) {
    emit(false, [`Evidence was unreadable: ${error instanceof Error ? error.message : 'error'}`]);
  }
}
