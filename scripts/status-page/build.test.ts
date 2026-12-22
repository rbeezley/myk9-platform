// @vitest-environment node
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { MAX_MESSAGE_LENGTH, nextStatus, writeSite } from './build';

const now = new Date('2027-03-06T14:14:00Z');
const root = resolve(__dirname, '../..');
const reply = (status: number, body?: unknown) =>
  vi.fn(async () => new Response(body ? JSON.stringify(body) : null, { status }));

describe('status page build', () => {
  it('posts a trimmed message with the time', async () => {
    await expect(nextStatus({ ACTION: 'post', MESSAGE: '  Slow lists  ' }, now)).resolves.toEqual({
      incident: { message: 'Slow lists', postedAt: '2027-03-06T14:14:00.000Z' },
    });
  });

  it('refuses an empty or over-long post', async () => {
    await expect(nextStatus({ ACTION: 'post', MESSAGE: ' ' }, now)).rejects.toThrow('required');
    const long = 'a'.repeat(MAX_MESSAGE_LENGTH + 1);
    await expect(nextStatus({ ACTION: 'post', MESSAGE: long }, now)).rejects.toThrow('characters');
    await expect(nextStatus({ ACTION: 'other' }, now)).rejects.toThrow('ACTION');
  });

  it('clears', async () => {
    await expect(nextStatus({ ACTION: 'clear' }, now)).resolves.toEqual({ incident: null });
  });

  it('keeps the posted incident on republish, and fails rather than erase it', async () => {
    const env = { ACTION: 'republish', LIVE_URL: 'https://example.test/s/' };
    const live = { incident: { message: 'Slow lists', postedAt: '2027-03-06T14:00:00Z' } };
    await expect(nextStatus(env, now, reply(200, live))).resolves.toEqual(live);
    await expect(nextStatus(env, now, reply(404))).rejects.toThrow('404');
    await expect(nextStatus(env, now, reply(500))).rejects.toThrow('500');
    await expect(nextStatus(env, now, reply(200, { nope: 1 }))).rejects.toThrow('shape');
  });

  it('keeps the workflow inputs out of the shell', () => {
    const workflow = readFileSync(resolve(root, '.github/workflows/publish-status.yml'), 'utf8');
    for (const line of workflow.split('\n').filter(l => l.includes('${{ inputs.'))) {
      expect(line).toMatch(/^\s+(ACTION|MESSAGE): \$\{\{ inputs\.(action|message) \}\}$/);
    }
  });

  it('builds a site whose script a browser can run', () => {
    const out = mkdtempSync(join(tmpdir(), 'status-site-'));
    writeSite(out, { incident: null });
    expect(() => new Function(readFileSync(join(out, 'status.js'), 'utf8'))).not.toThrow();
    expect(existsSync(join(out, 'status.ts'))).toBe(false);
    expect(readFileSync(join(out, 'status.json'), 'utf8')).toBe('{"incident":null}\n');
  });

  it('never renders the message as markup', () => {
    const script = readFileSync(resolve(root, 'status/status.ts'), 'utf8');
    expect(script).not.toMatch(/innerHTML|insertAdjacentHTML|document\.write/);
  });
});
