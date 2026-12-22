// Builds the public status site (MYK9-2401) into an output folder for GitHub Pages.
//
// Everything written here is public. The only free text is the operator's message.
//
//   ACTION=post MESSAGE="..." node --experimental-strip-types scripts/status-page/build.ts <out>
//   ACTION=clear node --experimental-strip-types scripts/status-page/build.ts <out>
//   ACTION=republish LIVE_URL=https://... node ... <out>   (page changed, keep what is posted)
import { cpSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAX_MESSAGE_LENGTH = 280;

export interface StatusFile {
  incident: { message: string; postedAt: string } | null;
}

export function parseStatusFile(value: unknown): StatusFile {
  const incident = (value as { incident?: unknown } | null)?.incident;
  if (incident === null) return { incident: null };
  const { message, postedAt } = (incident ?? {}) as { message?: unknown; postedAt?: unknown };
  if (typeof message !== 'string' || typeof postedAt !== 'string') {
    throw new Error('The live status file is not in the expected shape.');
  }
  return { incident: { message, postedAt } };
}

export async function nextStatus(
  env: Record<string, string | undefined>,
  now: Date,
  fetchImpl: typeof fetch = fetch
): Promise<StatusFile> {
  if (env.ACTION === 'clear') return { incident: null };
  if (env.ACTION === 'post') {
    const message = (env.MESSAGE ?? '').trim();
    if (!message) throw new Error('A message is required to post an incident.');
    if (message.length > MAX_MESSAGE_LENGTH) {
      throw new Error(`Keep the message to ${MAX_MESSAGE_LENGTH} characters or fewer.`);
    }
    return { incident: { message, postedAt: now.toISOString() } };
  }
  if (env.ACTION === 'republish') {
    const response = await fetchImpl(`${env.LIVE_URL}status.json?t=${now.getTime()}`);
    // Never published yet. Any other failure stops the run, so a posted incident is not erased.
    if (response.status === 404) return { incident: null };
    if (!response.ok) throw new Error(`Could not read the live status (${response.status}).`);
    return parseStatusFile(await response.json());
  }
  throw new Error('ACTION must be post, clear or republish.');
}

async function main(outDir: string): Promise<void> {
  const status = await nextStatus(process.env, new Date());
  const source = resolve(dirname(fileURLToPath(import.meta.url)), '../../status');
  mkdirSync(outDir, { recursive: true });
  cpSync(source, outDir, { recursive: true });
  writeFileSync(join(outDir, 'status.json'), `${JSON.stringify(status)}\n`);
  console.log(status.incident ? 'Publishing an incident.' : 'Publishing: no problems reported.');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const outDir = process.argv[2];
  if (!outDir) throw new Error('Usage: build.ts <output folder>');
  await main(outDir);
}
