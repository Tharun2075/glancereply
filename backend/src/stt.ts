// Speech to text via whisper.cpp's whisper-cli (BUILD-SPEC §13).
// Temp WAVs live in a fresh mkdtemp folder, deleted right after each run.
import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));

export const WHISPER_CLI = process.env.WHISPER_CLI ?? '/opt/homebrew/bin/whisper-cli';
/** Default: <repo>/../models/ggml-base.en.bin (never copied into the repo). */
export const WHISPER_MODEL = process.env.WHISPER_MODEL ?? resolve(here, '..', '..', '..', 'models', 'ggml-base.en.bin');

/** 44-byte WAV header: PCM, 1 ch, 16000 Hz, byte rate 32000, block align 2, 16 bit. */
export function wavHeader(dataBytes: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0, 'ascii');
  h.writeUInt32LE(36 + dataBytes, 4);
  h.write('WAVE', 8, 'ascii');
  h.write('fmt ', 12, 'ascii');
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(16000, 24);
  h.writeUInt32LE(32000, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36, 'ascii');
  h.writeUInt32LE(dataBytes, 40);
  return h;
}

/** Whisper labels non-speech as "(machine whirring)", "[BLANK_AUDIO]", "*music*": drop those. */
export function stripAnnotations(text: string): string {
  return text.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*/g, ' ');
}

/** Transcribes 16 kHz mono s16le PCM. */
export async function transcribe(pcm: Buffer): Promise<string> {
  if (pcm.length < 3200) throw new Error('audio_too_short');
  const dir = await mkdtemp(join(tmpdir(), 'glancereply-stt-'));
  try {
    const wav = join(dir, 'u.wav');
    await writeFile(wav, Buffer.concat([wavHeader(pcm.length), pcm]));
    const { stdout } = await run(WHISPER_CLI, ['-m', WHISPER_MODEL, '-f', wav, '-nt', '-np', '-l', 'en'], {
      timeout: 60000,
      maxBuffer: 1 << 20,
    });
    return stripAnnotations(stdout).replace(/\s+/g, ' ').trim();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
