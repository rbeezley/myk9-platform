// @vitest-environment node
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// MYK9-2602: every server-side web-push send goes through sendGuardedNotification, which
// refuses an endpoint outside the push-service allowlist. The sender index files start a
// server at import and cannot be loaded here, so this pins their wiring in source: none
// may call web-push's sendNotification directly, and each known sender must call the guard.
// Both edge-function trees are walked, because a sweep of one tree misses the other.

const ROOTS = [
  resolve(__dirname, '..'),
  resolve(__dirname, '../../../apps/myk9show/supabase/functions'),
];

const filesPerRoot = new Map<string, number>();

function sources(): [string, string][] {
  const out: [string, string][] = [];
  const walk = (root: string, dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = resolve(dir, entry);
      if (entry === 'node_modules') continue;
      if (statSync(full).isDirectory()) walk(root, full);
      else if (entry.endsWith('.ts') && !/\.test\.ts$/.test(entry)) {
        filesPerRoot.set(root, (filesPerRoot.get(root) ?? 0) + 1);
        out.push([full.slice(root.length + 1).replaceAll('\\', '/'), readFileSync(full, 'utf8')]);
      }
    }
  };
  for (const root of ROOTS) walk(root, root);
  return out;
}

const SENDERS = [
  'send-push-notification/index.ts',
  'send-targeted-message/index.ts',
  'push-trigger-chat-message/index.ts',
  'push-trigger-announcement/index.ts',
  'push-trigger-show-eve/index.ts',
  'push-trigger-waitlist/index.ts',
  'page-operator/index.ts',
  '_shared/pushFanout.ts',
];

describe('server-side push senders', () => {
  const all = sources();

  it('walks both trees (known-answer)', () => {
    const names = all.map(([name]) => name);
    expect(names).toContain('_shared/pushSend.ts');
    expect(ROOTS).toHaveLength(2);
    for (const root of ROOTS) {
      expect(filesPerRoot.get(root) ?? 0, `${root} contributed no files`).toBeGreaterThan(0);
    }
  });

  it.each(SENDERS)('%s sends through the allowlist guard', name => {
    const source = all.find(([n]) => n === name)?.[1];
    expect(source, `${name} not found`).toBeDefined();
    expect(source).toContain('sendGuardedNotification(');
  });

  it('no function calls web-push sendNotification except the guard itself', () => {
    const offenders = all
      .filter(([name]) => name !== '_shared/pushSend.ts')
      .filter(([, source]) => /\.sendNotification\(/.test(source))
      .map(([name]) => name);
    expect(offenders).toEqual([]);
  });

  it('no sender logs a raw endpoint URL', () => {
    const offenders = SENDERS.filter(name => {
      const source = all.find(([n]) => n === name)?.[1] ?? '';
      return /(console\.\w+|errors\.push)\([^)]*\$\{(?![^}]*endpointHostForLog)[^}]*endpoint[^}]*\}/.test(
        source
      );
    });
    expect(offenders).toEqual([]);
  });
});
