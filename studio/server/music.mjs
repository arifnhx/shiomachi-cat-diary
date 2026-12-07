import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STUDIO_ROOT = path.resolve(__dirname, '..');
export const ACESTEP_PYTHON = path.join(STUDIO_ROOT, '.venv-acestep', 'Scripts', 'python.exe');
const ACESTEP_WORKER = path.join(__dirname, 'acestep_worker.py');

export function isAceStepInstalled() {
  return fs.existsSync(ACESTEP_PYTHON) && fs.existsSync(ACESTEP_WORKER);
}

/**
 * Generate music locally on NVIDIA GPU using ACE-Step 1.5 Turbo via diffusers.
 */
export async function generateAceStepMusic({
  prompt,
  lyrics = '[inst]',
  duration = 30,
  bpm = 96,
  steps = 8,
  model = 'ACE-Music/acestep-v15-xl-turbo-diffusers',
  outDir
}) {
  if (!isAceStepInstalled()) {
    throw new Error('Local ACE-Step environment is not installed yet.');
  }

  const stamp = Date.now();
  const wavPath = path.join(outDir, `tmp_acestep_${stamp}.wav`);
  const mp3Name = `bgm_acestep_${Math.round(duration)}s_${stamp}.mp3`;
  const mp3Path = path.join(outDir, mp3Name);

  try {
    await execFileAsync(
      ACESTEP_PYTHON,
      [
        ACESTEP_WORKER,
        '--prompt', prompt,
        '--lyrics', lyrics || '[inst]',
        '--duration', String(Math.max(10, Math.min(240, Number(duration) || 30))),
        '--bpm', String(Math.max(60, Math.min(180, Number(bpm) || 96))),
        '--steps', String(Math.max(4, Math.min(50, Number(steps) || 8))),
        '--model', model,
        '--out', wavPath
      ],
      { maxBuffer: 10 * 1024 * 1024, timeout: 10 * 60 * 1000 }
    );

    if (!fs.existsSync(wavPath)) {
      throw new Error('ACE-Step worker finished without creating audio output.');
    }

    await execFileAsync('ffmpeg', [
      '-y',
      '-i', wavPath,
      '-c:a', 'libmp3lame',
      '-b:a', '192k',
      mp3Path
    ]);
  } finally {
    if (fs.existsSync(wavPath)) {
      try { fs.unlinkSync(wavPath); } catch {}
    }
  }

  return { fileName: mp3Name, outPath: mp3Path, provider: 'ace-step-local' };
}

/**
 * Generate music using Google Lyria 3.5 / Lyria 3 Clip via Gemini Interactions REST API.
 */
export async function generateLyriaMusic({
  prompt,
  model = 'lyria-3-clip-preview',
  apiKey,
  outDir
}) {
  const key = (apiKey || process.env.GEMINI_API_KEY || '').trim();
  if (!key) {
    throw new Error('GEMINI_API_KEY is required for Lyria AI music generation.');
  }

  const res = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Api-Revision': '2026-05-20',
      'x-goog-api-key': key
    },
    body: JSON.stringify({
      model,
      input: prompt
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Lyria API error (${res.status}): ${errText.slice(0, 350)}`);
  }

  const data = await res.json();

  // Extract base64 audio from output_audio or steps[].content[]
  let audioB64 = data?.output_audio?.data || null;
  let mimeType = data?.output_audio?.mime_type || 'audio/mpeg';

  if (!audioB64 && Array.isArray(data?.outputs)) {
    for (const out of data.outputs) {
      if (out?.type === 'audio' && out?.data) {
        audioB64 = out.data;
        mimeType = out.mime_type || mimeType;
        break;
      }
    }
  }
  if (!audioB64 && Array.isArray(data?.steps)) {
    for (const step of data.steps) {
      for (const item of step?.content || []) {
        if (item?.type === 'audio' && item?.data) {
          audioB64 = item.data;
          mimeType = item.mime_type || mimeType;
          break;
        }
      }
    }
  }

  if (!audioB64) {
    throw new Error('Lyria response did not contain audio data.');
  }

  const ext = mimeType.includes('wav') ? '.wav' : '.mp3';
  const fileName = `bgm_lyria_${Date.now()}${ext}`;
  const outPath = path.join(outDir, fileName);
  fs.writeFileSync(outPath, Buffer.from(audioB64, 'base64'));
  return { fileName, outPath, provider: model };
}

/**
 * Offline procedural cozy BGM synthesizer (zero API key, instant stereo 48kHz MP3).
 * Creates warm plucked acoustic guitar / coastal Rhodes chord progressions + optional gentle waves.
 */
export async function generateOfflineBgm({
  mood = 'coastal_guitar',
  duration = 30,
  outDir
}) {
  const sampleRate = 48000;
  const durSec = Math.max(10, Math.min(240, Number(duration) || 30));
  const totalSamples = Math.floor(sampleRate * durSec);
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  // Warm Japanese slice-of-life chord progressions (frequencies in Hz)
  const progressions = {
    coastal_guitar: [
      [261.63, 329.63, 392.0, 493.88], // Cmaj7
      [220.0, 261.63, 329.63, 392.0],  // Am7
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [196.0, 246.94, 293.66, 392.0]   // G6
    ],
    playful_stroll: [
      [293.66, 369.99, 440.0, 554.37], // Dmaj7
      [246.94, 293.66, 369.99, 440.0], // Bm7
      [196.0, 246.94, 293.66, 369.99], // Gmaj7
      [220.0, 277.18, 329.63, 440.0]   // A
    ],
    sunset_piano: [
      [174.61, 220.0, 261.63, 329.63], // Fmaj7
      [164.81, 196.0, 246.94, 293.66], // Em7
      [146.83, 174.61, 220.0, 261.63], // Dm7
      [130.81, 164.81, 196.0, 246.94]  // Cmaj7
    ]
  };

  const chords = progressions[mood] || progressions.coastal_guitar;
  const beatDur = mood === 'playful_stroll' ? 0.52 : mood === 'sunset_piano' ? 0.85 : 0.68;
  const barDur = beatDur * 4;

  // Render arpeggiated warm notes
  let t = 0;
  let barIdx = 0;
  while (t < durSec - 0.2) {
    const chord = chords[barIdx % chords.length];
    const pattern = mood === 'playful_stroll' ? [0, 2, 1, 3, 2, 3, 1, 2] : [0, 1, 2, 3, 2, 1, 3, 2];
    const stepDur = barDur / pattern.length;

    for (let s = 0; s < pattern.length; s++) {
      const noteStart = t + s * stepDur;
      if (noteStart >= durSec) break;
      const freq = chord[pattern[s]];
      const noteLen = mood === 'sunset_piano' ? 2.6 : 1.8;
      const startSample = Math.floor(noteStart * sampleRate);
      const endSample = Math.min(totalSamples, Math.floor((noteStart + noteLen) * sampleRate));
      const pan = s % 2 === 0 ? 0.42 : 0.58;

      for (let i = startSample; i < endSample; i++) {
        const dt = (i - startSample) / sampleRate;
        const attack = Math.min(1, dt / 0.018);
        const decay = Math.exp(-dt * (mood === 'sunset_piano' ? 1.5 : 2.3));
        const env = attack * decay * 0.22;
        // Warm fundamental + soft 2nd & 3rd harmonics (nylon guitar / Rhodes timbre)
        const sig =
          Math.sin(2 * Math.PI * freq * dt) * 0.72 +
          Math.sin(2 * Math.PI * freq * 2 * dt) * 0.20 * Math.exp(-dt * 4) +
          Math.sin(2 * Math.PI * freq * 3 * dt) * 0.08 * Math.exp(-dt * 7);
        left[i] += sig * env * (1 - pan);
        right[i] += sig * env * pan;
      }
    }
    t += barDur;
    barIdx++;
  }

  // Add subtle warm ocean breeze shimmer if coastal_guitar or sunset_piano
  if (mood !== 'playful_stroll') {
    let lpL = 0;
    let lpR = 0;
    for (let i = 0; i < totalSamples; i++) {
      const sec = i / sampleRate;
      const swell = 0.012 * (0.5 + 0.5 * Math.sin(2 * Math.PI * 0.11 * sec));
      const nL = (Math.random() * 2 - 1) * swell;
      const nR = (Math.random() * 2 - 1) * swell;
      lpL = lpL * 0.96 + nL * 0.04;
      lpR = lpR * 0.96 + nR * 0.04;
      left[i] += lpL;
      right[i] += lpR;
    }
  }

  // Soft fade in/out
  const fadeSamples = Math.min(totalSamples, Math.floor(sampleRate * 1.2));
  for (let i = 0; i < fadeSamples; i++) {
    const gIn = i / fadeSamples;
    left[i] *= gIn;
    right[i] *= gIn;
    const j = totalSamples - 1 - i;
    left[j] *= gIn;
    right[j] *= gIn;
  }

  // Write 16-bit PCM WAV then transcode to clean MP3
  const wavPath = path.join(outDir, `tmp_bgm_${Date.now()}.wav`);
  const mp3Name = `bgm_${mood}_${durSec}s_${Date.now()}.mp3`;
  const mp3Path = path.join(outDir, mp3Name);

  const dataBytes = totalSamples * 4;
  const buf = Buffer.alloc(44 + dataBytes);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataBytes, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(2, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 4, 28);
  buf.writeUInt16LE(4, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataBytes, 40);

  let offset = 44;
  for (let i = 0; i < totalSamples; i++) {
    const sL = Math.max(-0.98, Math.min(0.98, left[i]));
    const sR = Math.max(-0.98, Math.min(0.98, right[i]));
    buf.writeInt16LE(Math.round(sL * 32767), offset);
    buf.writeInt16LE(Math.round(sR * 32767), offset + 2);
    offset += 4;
  }
  fs.writeFileSync(wavPath, buf);

  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-i', wavPath,
      '-af', 'aecho=0.8:0.88:45:0.25,lowpass=f=7500',
      '-c:a', 'libmp3lame',
      '-b:a', '192k',
      mp3Path
    ]);
  } finally {
    if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath);
  }

  return { fileName: mp3Name, outPath: mp3Path, provider: 'offline-synth' };
}
