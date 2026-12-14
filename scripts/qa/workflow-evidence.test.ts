import { describe, expect, it } from 'vitest';
import {
  evaluateReviewGate,
  overrideAccepted,
  parseGateComments,
  verifyWorkflowComments,
} from './review-gate';
import {
  evidenceArtifactName,
  verifyWorkflowEvidence,
  workflowRunOf,
  type WorkflowGh,
} from './workflow-evidence';

const REPO = 'o/r';
const HEAD = 'a'.repeat(40);
const RUN_ID = '4242';
const BODY = [
  `Review gate: codex reviewed bbbbbbbbb..${HEAD.slice(0, 9)} — no findings`,
  'log sha256: abc',
  '',
  'Workflow run: https://github.com/o/r/actions/runs/4242',
].join('\n');

function fakeGh(
  over: { run?: object; artifacts?: Array<{ name: string; expired?: boolean }> } = {}
): WorkflowGh {
  return args => {
    const url = args[1] ?? '';
    if (url.endsWith(`/actions/runs/${RUN_ID}`)) {
      return JSON.stringify({
        path: '.github/workflows/codex-review.yml',
        event: 'pull_request_target',
        repository: { full_name: REPO },
        ...over.run,
      });
    }
    if (url.includes(`/actions/runs/${RUN_ID}/artifacts`)) {
      return JSON.stringify({
        artifacts: over.artifacts ?? [{ name: evidenceArtifactName(BODY) }],
      });
    }
    throw new Error(`unexpected gh call ${args.join(' ')}`);
  };
}
const bot = (body = BODY) => ({ body, login: 'github-actions[bot]' });

describe('verifyWorkflowEvidence', () => {
  it('accepts a bot comment tied to a real review run with a matching artifact', () => {
    expect(verifyWorkflowEvidence(fakeGh(), REPO, bot())).toBe(true);
  });
  it('ignores trailing whitespace the shell strips', () => {
    expect(verifyWorkflowEvidence(fakeGh(), REPO, bot(`${BODY}\n\n`))).toBe(true);
  });
  it('rejects a human or another bot as author', () => {
    expect(verifyWorkflowEvidence(fakeGh(), REPO, { body: BODY, login: 'rbeezley' })).toBe(false);
    expect(verifyWorkflowEvidence(fakeGh(), REPO, { body: BODY, login: 'dependabot[bot]' })).toBe(
      false
    );
  });
  it('rejects a run of another workflow, another event, or another repo', () => {
    for (const run of [
      { path: '.github/workflows/ci.yml' },
      { path: '.github/workflows/codex-review.yml@refs/heads/feature' },
      { event: 'pull_request' },
      { event: 'workflow_dispatch' },
      { repository: { full_name: 'x/y' } },
    ]) {
      expect(verifyWorkflowEvidence(fakeGh({ run }), REPO, bot())).toBe(false);
    }
  });
  it('rejects a comment whose body was changed after the artifact was recorded', () => {
    expect(verifyWorkflowEvidence(fakeGh(), REPO, bot(`${BODY}\nedited`))).toBe(false);
  });
  it('rejects a missing or expired artifact', () => {
    expect(verifyWorkflowEvidence(fakeGh({ artifacts: [] }), REPO, bot())).toBe(false);
    expect(
      verifyWorkflowEvidence(
        fakeGh({ artifacts: [{ name: evidenceArtifactName(BODY), expired: true }] }),
        REPO,
        bot()
      )
    ).toBe(false);
  });
  it('rejects a run URL for a different repository', () => {
    const other = BODY.replace('github.com/o/r/', 'github.com/evil/repo/');
    expect(verifyWorkflowEvidence(fakeGh(), REPO, bot(other))).toBe(false);
  });
  it('throws on API errors so a withdrawal is never silently dropped', () => {
    const boom: WorkflowGh = () => {
      throw new Error('502');
    };
    expect(() => verifyWorkflowEvidence(boom, REPO, bot())).toThrow('502');
    const junk: WorkflowGh = () => 'not json';
    expect(() => verifyWorkflowEvidence(junk, REPO, bot())).toThrow();
  });
  it('rejects, without calling GitHub, bodies without a run line', () => {
    expect(verifyWorkflowEvidence(fakeGh(), REPO, bot(BODY.split('\n')[0] ?? ''))).toBe(false);
  });
  it('requires the evidence line first, like the gate does', () => {
    expect(verifyWorkflowEvidence(fakeGh(), REPO, bot(`hello\n${BODY}`))).toBe(false);
  });
});

describe('workflowRunOf', () => {
  it('reads the run line', () => {
    expect(workflowRunOf(BODY)).toEqual({ repo: 'o/r', runId: RUN_ID });
  });
  it('ignores a look-alike URL', () => {
    expect(workflowRunOf('Workflow run: https://evil.example/o/r/actions/runs/1')).toBeUndefined();
  });
});

describe('gate trust for workflow-verified comments', () => {
  const base = { createdAt: '2026-12-14T00:00:00Z', authorAssociation: 'NONE' };
  it('counts a verified bot codex comment but an unverified one never counts', () => {
    expect(parseGateComments([{ ...base, body: BODY, workflowVerified: true }])).toHaveLength(1);
    expect(parseGateComments([{ ...base, body: BODY }])).toHaveLength(0);
  });
  it('limits a workflow-verified comment to the codex reviewer', () => {
    for (const reviewer of ['owner', 'none', 'adversarial', 'fallback', 'agy', 'claude']) {
      const body = BODY.replace('codex reviewed', `${reviewer} reviewed`);
      expect(parseGateComments([{ ...base, body, workflowVerified: true }])).toHaveLength(0);
    }
  });
  it('never lets a verified bot satisfy the owner override', () => {
    const [evidence] = parseGateComments([{ ...base, body: BODY, workflowVerified: true }]);
    expect(evidence?.authorAssociation).toBe('NONE');
    if (evidence) expect(overrideAccepted({ ...evidence, reviewer: 'owner' })).toBe(false);
  });
  it('turns the gate green on a verified clean codex round for the pinned head', () => {
    const result = evaluateReviewGate({
      headSha: HEAD,
      changedFiles: ['scripts/qa/review-gate.ts'],
      labels: [],
      comments: [{ ...base, body: BODY, workflowVerified: true }],
    });
    expect(result.state).toBe('success');
    const unverified = evaluateReviewGate({
      headSha: HEAD,
      changedFiles: ['scripts/qa/review-gate.ts'],
      labels: [],
      comments: [{ ...base, body: BODY }],
    });
    expect(unverified.state).toBe('failure');
  });
});

describe('verifyWorkflowComments: replay protection', () => {
  const rest = (over: Record<string, unknown> = {}) => ({
    body: BODY,
    created_at: '2026-12-14T10:00:00Z',
    updated_at: '2026-12-14T10:00:00Z',
    author_association: 'NONE',
    user: { login: 'github-actions[bot]' },
    ...over,
  });
  const gh = fakeGh();
  it('verifies the first unedited comment and ignores a reposted copy', () => {
    const out = verifyWorkflowComments(gh, REPO, [
      rest(),
      rest({ created_at: '2026-12-14T11:00:00Z', updated_at: '2026-12-14T11:00:00Z' }),
    ]);
    expect(out.map(c => c.workflowVerified)).toEqual([true, false]);
  });
  it('ignores a bot comment that was edited', () => {
    const out = verifyWorkflowComments(gh, REPO, [rest({ updated_at: '2026-12-14T12:00:00Z' })]);
    expect(out[0]?.workflowVerified).toBe(false);
  });
  it('never calls GitHub for human comments', () => {
    const boom = () => {
      throw new Error('should not be called');
    };
    const out = verifyWorkflowComments(boom, REPO, [rest({ user: { login: 'rbeezley' } })]);
    expect(out[0]?.workflowVerified).toBe(false);
  });
});
