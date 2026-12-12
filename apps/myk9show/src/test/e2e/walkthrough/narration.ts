import { createHash } from 'node:crypto';
import { execFileSync, execSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const TTS_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'tts.py');

/** Speaks one line to a cached wav (the local Kokoro model, tts.py) and returns its length. */
export function narrate(text: string, workDir: string): { file: string; seconds: number } {
  const spoken = text.replace(/&/g, 'and');
  const dir = join(workDir, 'tts');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `${createHash('md5').update(spoken).digest('hex')}.wav`);
  if (!existsSync(file)) {
    execFileSync('python3', ['-I', TTS_SCRIPT, spoken, file], { stdio: 'inherit' });
  }
  const seconds = parseFloat(
    execSync(`ffprobe -v error -show_entries format=duration -of csv=p=0 "${file}"`).toString()
  );
  return { file, seconds };
}

export interface NarrationEvent {
  /** Seconds into the trimmed video the line starts. */
  startSeconds: number;
  file: string;
}

/** Lays each narrated line over the silent video at its start time. */
export function mixNarration(video: string, events: NarrationEvent[], out: string): void {
  const inputs = events.map(e => `-i "${e.file}"`).join(' ');
  const delays = events
    .map((e, i) => {
      const ms = Math.round(e.startSeconds * 1000);
      return `[${i + 1}:a]adelay=${ms}|${ms}[a${i}]`;
    })
    .join(';');
  // apad: the audio never ends the video early, so the planned holds on the last screen play out.
  const mix = `${events.map((_, i) => `[a${i}]`).join('')}amix=inputs=${events.length}:normalize=0,apad[aout]`;
  execSync(
    `ffmpeg -y -loglevel error -i "${video}" ${inputs} -filter_complex "${delays};${mix}" -map 0:v -map "[aout]" -c:v copy -c:a aac -b:a 160k -shortest "${out}"`
  );
}
