import { execFile, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { EXPORTS_DIR, THUMBNAILS_DIR } from './store.mjs';

const execFileAsync = promisify(execFile);

export async function probeMedia(filePath) {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-print_format', 'json',
      '-show_format',
      '-show_streams',
      filePath
    ]);
    const parsed = JSON.parse(stdout);
    const vStream = (parsed.streams || []).find((s) => s.codec_type === 'video');
    const aStream = (parsed.streams || []).find((s) => s.codec_type === 'audio');
    const duration = parseFloat(parsed.format?.duration || vStream?.duration || aStream?.duration || '0') || 0;
    let fps = 30;
    if (vStream?.r_frame_rate && vStream.r_frame_rate.includes('/')) {
      const [n, d] = vStream.r_frame_rate.split('/').map(Number);
      if (d > 0) fps = Math.round((n / d) * 100) / 100;
    }
    return {
      duration: Math.max(0.1, Math.round(duration * 100) / 100),
      width: vStream?.width || 0,
      height: vStream?.height || 0,
      fps,
      hasVideo: Boolean(vStream),
      hasAudio: Boolean(aStream),
      size: parseInt(parsed.format?.size || '0', 10) || fs.statSync(filePath).size
    };
  } catch (err) {
    return {
      duration: 5,
      width: 1280,
      height: 720,
      fps: 30,
      hasVideo: true,
      hasAudio: false,
      size: fs.existsSync(filePath) ? fs.statSync(filePath).size : 0,
      probeError: String(err.message || err)
    };
  }
}

export async function generateThumbnail(filePath, id) {
  const outPath = path.join(THUMBNAILS_DIR, `${id}.jpg`);
  if (fs.existsSync(outPath)) return `/thumbnails/${id}.jpg`;
  try {
    await execFileAsync('ffmpeg', [
      '-y',
      '-ss', '0.5',
      '-i', filePath,
      '-vframes', '1',
      '-vf', 'scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2:color=#111318',
      '-q:v', '4',
      outPath
    ]);
    return `/thumbnails/${id}.jpg`;
  } catch {
    try {
      await execFileAsync('ffmpeg', [
        '-y',
        '-i', filePath,
        '-vframes', '1',
        '-vf', 'scale=320:180:force_original_aspect_ratio=decrease,pad=320:180:(ow-iw)/2:(oh-ih)/2:color=#111318',
        '-q:v', '4',
        outPath
      ]);
      return `/thumbnails/${id}.jpg`;
    } catch {
      return null;
    }
  }
}

function escapeDrawtext(text) {
  return String(text || '')
    .replace(/\\/g, '\\\\')
    .replace(/:/g, '\\:')
    .replace(/'/g, "\\'")
    .replace(/%/g, '\\%')
    .replace(/\r?\n/g, ' ');
}

function escapeFilterPath(p) {
  return p.replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
}

function findWindowsFont() {
  const candidates = [
    'C:/Windows/Fonts/meiryo.ttc',
    'C:/Windows/Fonts/msgothic.ttc',
    'C:/Windows/Fonts/segoeui.ttf',
    'C:/Windows/Fonts/arial.ttf'
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return 'C:/Windows/Fonts/arial.ttf';
}

function formatAssTime(sec) {
  const s = Math.max(0, sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rem = s % 60;
  const whole = Math.floor(rem);
  const cs = Math.floor((rem - whole) * 100);
  return `${h}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

function hexToAssColor(hex, alpha = 1) {
  const clean = (hex || '#FFFFFF').replace('#', '');
  const r = clean.slice(0, 2) || 'FF';
  const g = clean.slice(2, 4) || 'FF';
  const b = clean.slice(4, 6) || 'FF';
  const aByte = Math.round((1 - Math.max(0, Math.min(1, alpha))) * 255)
    .toString(16)
    .padStart(2, '0')
    .toUpperCase();
  return `&H${aByte}${b}${g}${r}`.toUpperCase();
}

export async function detectSpeechSegments(filePath, duration = 15) {
  try {
    const { stderr } = await execFileAsync('ffmpeg', [
      '-i', filePath,
      '-af', 'highpass=f=220,lowpass=f=3400,silencedetect=noise=-28dB:d=0.32',
      '-f', 'null',
      '-'
    ]);
    const silences = [];
    let curStart = null;
    for (const line of stderr.split(/\r?\n/)) {
      const sMatch = line.match(/silence_start:\s*([0-9.]+)/);
      if (sMatch) {
        curStart = parseFloat(sMatch[1]);
      }
      const eMatch = line.match(/silence_end:\s*([0-9.]+)/);
      if (eMatch) {
        const end = parseFloat(eMatch[1]);
        silences.push({ start: curStart ?? 0, end });
        curStart = null;
      }
    }
    if (curStart !== null) {
      silences.push({ start: curStart, end: duration });
    }

    // Invert silence intervals into speech intervals
    const speech = [];
    let cursor = 0;
    for (const sil of silences) {
      if (sil.start > cursor + 0.08) {
        speech.push({ start: cursor, end: sil.start });
      }
      cursor = Math.max(cursor, sil.end);
    }
    if (duration > cursor + 0.08) {
      speech.push({ start: cursor, end: duration });
    }

    // Merge very short gaps (< 0.45s) inside a sentence, then filter tiny clicks (< 0.45s)
    const merged = [];
    for (const seg of speech) {
      const prev = merged[merged.length - 1];
      if (prev && seg.start - prev.end < 0.45) {
        prev.end = seg.end;
      } else {
        merged.push({ ...seg });
      }
    }
    return merged.filter((s) => s.end - s.start >= 0.45);
  } catch {
    return [];
  }
}

export function alignDialoguesToSpeech(dialogues, speechSegments, clipDuration = 15) {
  if (!dialogues || dialogues.length === 0) return [];
  if (!speechSegments || speechSegments.length === 0) {
    return dialogues.map((d) => ({
      ...d,
      localStart: d.localStart ?? 0,
      localEnd: Math.min(clipDuration, d.localEnd ?? Math.min(clipDuration, (d.localStart ?? 0) + 4))
    }));
  }

  // Pick best speech segment for each dialogue line in chronological order
  const used = new Set();
  let lastEnd = 0;

  return dialogues.map((d, idx) => {
    const scriptStart = d.localStart ?? idx * (clipDuration / dialogues.length);
    const scriptEnd = d.localEnd ?? Math.min(clipDuration, scriptStart + 4.5);
    const scriptMid = (scriptStart + scriptEnd) / 2;

    // Score remaining speech segments that overlap or are closest to script window
    let bestIdx = -1;
    let bestScore = Infinity;

    for (let si = 0; si < speechSegments.length; si++) {
      if (used.has(si)) continue;
      const seg = speechSegments[si];
      if (seg.end <= lastEnd + 0.05) continue;
      const segMid = (seg.start + seg.end) / 2;
      const dist = Math.abs(segMid - scriptMid);
      // Prefer segments within 3.8s of the scripted beat
      if (dist < 4.2 && dist < bestScore) {
        bestScore = dist;
        bestIdx = si;
      }
    }

    if (bestIdx !== -1) {
      used.add(bestIdx);
      const seg = speechSegments[bestIdx];
      const start = Math.max(lastEnd, Math.round(Math.max(0, seg.start - 0.08) * 100) / 100);
      const end = Math.min(clipDuration, Math.round((seg.end + 0.15) * 100) / 100);
      lastEnd = end;
      return { ...d, localStart: start, localEnd: Math.max(start + 0.8, end) };
    }

    const fallbackStart = Math.max(lastEnd, scriptStart);
    const fallbackEnd = Math.min(clipDuration, Math.max(fallbackStart + 1.2, scriptEnd));
    lastEnd = fallbackEnd;
    return { ...d, localStart: fallbackStart, localEnd: fallbackEnd };
  });
}

export function buildAssSubtitles(captions, style, width, height) {
  const primary = style?.primary || {
    visible: true,
    fontFamily: 'Meiryo',
    fontSize: style?.fontSize || 30,
    color: style?.color || '#FFFFFF',
    boxStyle: 'pill',
    bgColor: style?.bgColor || '#000000',
    bgOpacity: style?.bgOpacity ?? 0.58,
    outline: true,
    bold: true
  };
  const secondary = style?.secondary || {
    visible: true,
    fontFamily: 'Arial',
    fontSize: 21,
    color: '#FDE68A',
    boxStyle: 'pill',
    bgColor: '#0f172a',
    bgOpacity: 0.62,
    outline: true,
    bold: false
  };

  const pos = style?.position || 'bottom';
  const alignment = pos === 'top' ? 8 : pos === 'center' ? 5 : 2;
  const scale = height / 720;

  const makeStyleLine = (name, cfg, marginV) => {
    const fs = Math.round((cfg.fontSize || 26) * scale);
    const primCol = hexToAssColor(cfg.color || '#FFFFFF', 1);
    const useBox = cfg.boxStyle === 'pill' || cfg.boxStyle === 'bar';
    const backCol = hexToAssColor(cfg.bgColor || '#000000', useBox ? (cfg.bgOpacity ?? 0.6) : 0);
    const outlineCol = useBox ? backCol : '&H00000000';
    const borderStyle = useBox ? 3 : 1;
    const outline = useBox ? Math.round(6 * scale) : cfg.outline === false ? 0 : 2.2;
    const shadow = cfg.boxStyle === 'shadow' ? 3 : 1.2;
    const bold = cfg.bold ? -1 : 0;
    const font = (cfg.fontFamily || 'Meiryo').replace(/,/g, '');
    return `Style: ${name},${font},${fs},${primCol},&H000000FF,${outlineCol},${backCol},${bold},0,0,0,100,100,0,0,${borderStyle},${outline},${shadow},${alignment},40,40,${marginV},1`;
  };

  const baseMarginV = Math.round(height * 0.042);
  const gapPx = Math.round(((style?.gap ?? 1) + (secondary.fontSize || 20) + 4) * scale);
  const primMarginV = primary.visible && secondary.visible && pos === 'bottom'
    ? baseMarginV + gapPx
    : baseMarginV;
  const secMarginV = primary.visible && secondary.visible && pos === 'top'
    ? baseMarginV + gapPx
    : baseMarginV;

  const header = `[Script Info]
ScriptType: v4.00+
PlayResX: ${width}
PlayResY: ${height}
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
${makeStyleLine('Primary', primary, primMarginV)}
${makeStyleLine('Secondary', secondary, secMarginV)}

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;

  const lines = [];
  for (const c of (captions || []).slice().sort((a, b) => a.start - b.start)) {
    if (c.end <= c.start) continue;
    const jp = (c.jpText ?? (c.enText ? '' : c.text) ?? '').trim();
    const en = (c.enText ?? '').trim();
    if (primary.visible && jp) {
      lines.push(`Dialogue: 0,${formatAssTime(c.start)},${formatAssTime(c.end)},Primary,,0,0,0,,${jp.replace(/\r?\n/g, '\\N')}`);
    }
    if (secondary.visible && en) {
      lines.push(`Dialogue: 1,${formatAssTime(c.start)},${formatAssTime(c.end)},Secondary,,0,0,0,,${en.replace(/\r?\n/g, '\\N')}`);
    }
  }

  return header + lines.join('\n') + '\n';
}

export function buildSrtSubtitles(captions, style) {
  const showPrimary = style?.primary?.visible !== false;
  const showSecondary = style?.secondary?.visible !== false;
  const fmt = (sec) => {
    const s = Math.max(0, sec);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const whole = Math.floor(s % 60);
    const ms = Math.round((s - Math.floor(s)) * 1000);
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(whole).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
  };
  let idx = 1;
  return (captions || [])
    .filter((c) => c.end > c.start)
    .sort((a, b) => a.start - b.start)
    .map((c) => {
      const parts = [];
      const jp = (c.jpText ?? (c.enText ? '' : c.text) ?? '').trim();
      const en = (c.enText ?? '').trim();
      if (showPrimary && jp) parts.push(jp);
      if (showSecondary && en) parts.push(en);
      if (parts.length === 0) return '';
      return `${idx++}\n${fmt(c.start)} --> ${fmt(c.end)}\n${parts.join('\n')}\n`;
    })
    .filter(Boolean)
    .join('\n');
}

function mapXfadeTransition(type) {
  const allowed = new Set([
    'fade', 'fadeblack', 'fadewhite', 'dissolve',
    'wipeleft', 'wiperight', 'wipeup', 'wipedown',
    'slideleft', 'slideright', 'slideup', 'slidedown',
    'circleopen', 'circleclose', 'smoothleft', 'smoothright', 'smoothup',
    'radial', 'pixelize', 'zoomin'
  ]);
  return allowed.has(type) ? type : 'fade';
}

export async function generateDemoClips(targetDir) {
  fs.mkdirSync(targetDir, { recursive: true });
  const font = escapeFilterPath(findWindowsFont());
  const scenes = [
    {
      file: 'ep01_seg1_clip01_harbor.mp4',
      bg: '#1c3b57',
      accent: '#f5b864',
      title: 'CLIP 01: Shio-machi Morning Harbor',
      sub: 'Grandpa sets grilled mackerel on the oak table',
      freq: 261.63
    },
    {
      file: 'ep01_seg1_clip02_tail.mp4',
      bg: '#3a2c22',
      accent: '#e08b4f',
      title: 'CLIP 02: The Last Crispy Mackerel Tail',
      sub: 'Kuma and Mikan freeze mid-bite on their wooden stools',
      freq: 329.63
    },
    {
      file: 'ep01_seg1_clip03_debate.mp4',
      bg: '#233b35',
      accent: '#7cd4b8',
      title: 'CLIP 03: The Polite Tail Debate',
      sub: 'Kuma puffs his cheeks while Mikan protests',
      freq: 392.0
    },
    {
      file: 'ep01_seg1_clip04_solution.mp4',
      bg: '#4a3228',
      accent: '#ffd080',
      title: 'CLIP 04: Grandpa Splits It In Half',
      sub: 'Pure coastal bliss overlooking the sea',
      freq: 523.25
    }
  ];

  const created = [];
  for (const s of scenes) {
    const out = path.join(targetDir, s.file);
    if (!fs.existsSync(out)) {
      const vf = [
        `drawbox=x=0:y=0:w=1280:h=720:color=${s.bg}:t=fill`,
        `drawbox=x=80:y=560:w=1120:h=6:color=${s.accent}@0.8:t=fill`,
        `drawtext=fontfile='${font}':text='${escapeDrawtext(s.title)}':fontcolor=white:fontsize=46:x=(w-text_w)/2:y=(h-text_h)/2-35`,
        `drawtext=fontfile='${font}':text='${escapeDrawtext(s.sub)}':fontcolor=${s.accent}:fontsize=26:x=(w-text_w)/2:y=(h-text_h)/2+35`,
        `drawtext=fontfile='${font}':text='SHIO-MACHI DAYS  •  DEMO FOOTAGE  %{pts\\:hms}':fontcolor=white@0.7:fontsize=20:x=80:y=60`
      ].join(',');

      await execFileAsync('ffmpeg', [
        '-y',
        '-f', 'lavfi', '-i', 'color=c=black:s=1280x720:r=30:d=5',
        '-f', 'lavfi', '-i', `sine=frequency=${s.freq}:sample_rate=48000:duration=5`,
        '-vf', vf,
        '-af', 'volume=0.06,afade=t=in:st=0:d=0.4,afade=t=out:st=4.4:d=0.6',
        '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-b:a', '128k',
        '-shortest',
        out
      ]);
    }
    created.push(out);
  }
  return created;
}

export function renderTimeline({
  jobId,
  timeline,
  resolveMediaPath,
  outputPath,
  resolution = '1280x720',
  crf = 20,
  onProgress
}) {
  return new Promise((resolve, reject) => {
    const videoClips = timeline.videoClips || [];
    if (videoClips.length === 0) {
      return reject(new Error('Timeline has no video clips to export.'));
    }

    const [targetW, targetH] = resolution.split('x').map(Number);
    const fps = timeline.fps || 30;
    const inputs = [];
    const filterParts = [];
    const clipDurations = [];

    // 1. Add video clip inputs & normalize each clip
    for (let i = 0; i < videoClips.length; i++) {
      const clip = videoClips[i];
      const filePath = resolveMediaPath(clip.mediaId);
      if (!filePath || !fs.existsSync(filePath)) {
        return reject(new Error(`Media file missing for clip "${clip.name}"`));
      }
      inputs.push('-i', filePath);

      const trimStart = Math.max(0, Number(clip.trimStart) || 0);
      const trimEnd = Math.max(trimStart + 0.1, Number(clip.trimEnd) || Number(clip.sourceDuration) || 5);
      const speed = Math.max(0.25, Math.min(4, Number(clip.speed) || 1));
      const dur = (trimEnd - trimStart) / speed;
      clipDurations.push(dur);

      // Video filter chain
      const vFilters = [
        `trim=start=${trimStart.toFixed(3)}:end=${trimEnd.toFixed(3)}`,
        `setpts=(PTS-STARTPTS)/${speed.toFixed(4)}`,
        `fps=${fps}`,
        `scale=${targetW}:${targetH}:force_original_aspect_ratio=decrease`,
        `pad=${targetW}:${targetH}:(ow-iw)/2:(oh-ih)/2:color=black`,
        'setsar=1',
        'format=yuv420p'
      ];

      // Per-clip crop in/out & pan
      const cropZoom = Math.max(0.5, Math.min(3, Number(clip.crop?.zoom ?? 1) || 1));
      const cropX = Math.max(-50, Math.min(50, Number(clip.crop?.x ?? 0) || 0));
      const cropY = Math.max(-50, Math.min(50, Number(clip.crop?.y ?? 0) || 0));
      if (cropZoom > 1.005) {
        const sw = Math.max(targetW + 2, Math.round((targetW * cropZoom) / 2) * 2);
        const sh = Math.max(targetH + 2, Math.round((targetH * cropZoom) / 2) * 2);
        const xPx = Math.max(0, Math.min(sw - targetW, Math.round((sw - targetW) / 2 - (cropX / 100) * sw)));
        const yPx = Math.max(0, Math.min(sh - targetH, Math.round((sh - targetH) / 2 - (cropY / 100) * sh)));
        vFilters.push(`scale=${sw}:${sh}`, `crop=${targetW}:${targetH}:${xPx}:${yPx}`);
      } else if (cropZoom < 0.995) {
        const sw = Math.max(2, Math.min(targetW - 2, Math.round((targetW * cropZoom) / 2) * 2));
        const sh = Math.max(2, Math.min(targetH - 2, Math.round((targetH * cropZoom) / 2) * 2));
        const xPx = Math.max(0, Math.min(targetW - sw, Math.round((targetW - sw) / 2 + (cropX / 100) * sw)));
        const yPx = Math.max(0, Math.min(targetH - sh, Math.round((targetH - sh) / 2 + (cropY / 100) * sh)));
        vFilters.push(`scale=${sw}:${sh}`, `pad=${targetW}:${targetH}:${xPx}:${yPx}:color=black`);
      }

      // Color grading
      const f = clip.filters || {};
      const brightness = Number(f.brightness) || 0; // -0.5 to 0.5
      const contrast = Number(f.contrast ?? 1); // 0.5 to 2
      const saturation = Number(f.saturation ?? 1); // 0 to 2.5
      if (brightness !== 0 || contrast !== 1 || saturation !== 1) {
        vFilters.push(`eq=brightness=${brightness.toFixed(3)}:contrast=${contrast.toFixed(3)}:saturation=${saturation.toFixed(3)}`);
      }
      if (f.preset === 'warm35mm') {
        vFilters.push('colorbalance=rs=0.06:gs=0.02:bs=-0.05:rm=0.04:bm=-0.03');
      } else if (f.preset === 'vintage') {
        vFilters.push('colorchannelmixer=.393:.769:.189:0:.349:.686:.168:0:.272:.534:.131');
      } else if (f.preset === 'bw') {
        vFilters.push('hue=s=0');
      } else if (f.preset === 'cool') {
        vFilters.push('colorbalance=rs=-0.04:bs=0.07:bm=0.04');
      }
      if (f.vignette) {
        vFilters.push('vignette=PI/5');
      }

      filterParts.push(`[${i}:v]${vFilters.join(',')}[v${i}]`);

      // Audio filter chain (handle clips with or without audio)
      const vol = clip.muted ? 0 : (clip.volume ?? 1);
      if (clip.hasAudio !== false) {
        const atempoFilters = [];
        let remSpeed = speed;
        while (remSpeed > 2.0) {
          atempoFilters.push('atempo=2.0');
          remSpeed /= 2.0;
        }
        while (remSpeed < 0.5) {
          atempoFilters.push('atempo=0.5');
          remSpeed /= 0.5;
        }
        if (Math.abs(remSpeed - 1) > 0.01) {
          atempoFilters.push(`atempo=${remSpeed.toFixed(4)}`);
        }
        const aChain = [
          `atrim=start=${trimStart.toFixed(3)}:end=${trimEnd.toFixed(3)}`,
          'asetpts=PTS-STARTPTS',
          ...atempoFilters,
          'aresample=48000',
          'aformat=sample_fmts=fltp:channel_layouts=stereo',
          `volume=${vol.toFixed(3)}`
        ];
        filterParts.push(`[${i}:a]${aChain.join(',')}[a${i}]`);
      } else {
        filterParts.push(`anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration=${dur.toFixed(3)},asetpts=PTS-STARTPTS[a${i}]`);
      }
    }

    // 2. Chain clips with transitions (xfade + acrossfade)
    let curV = '[v0]';
    let curA = '[a0]';
    let runningDur = clipDurations[0];

    for (let i = 1; i < videoClips.length; i++) {
      const prevClip = videoClips[i - 1];
      const tr = (timeline.transitions || {})[prevClip.id];
      const nextV = `[v${i}]`;
      const nextA = `[a${i}]`;
      const outV = `[vx${i}]`;
      const outA = `[ax${i}]`;

      if (tr && tr.type && tr.type !== 'none' && tr.duration > 0.05) {
        const d = Math.min(Number(tr.duration) || 0.6, runningDur * 0.45, clipDurations[i] * 0.45);
        const offset = Math.max(0, runningDur - d);
        const xtype = mapXfadeTransition(tr.type);
        filterParts.push(`${curV}${nextV}xfade=transition=${xtype}:duration=${d.toFixed(3)}:offset=${offset.toFixed(3)}${outV}`);
        filterParts.push(`${curA}${nextA}acrossfade=d=${d.toFixed(3)}:c1=tri:c2=tri${outA}`);
        runningDur = runningDur + clipDurations[i] - d;
      } else {
        filterParts.push(`${curV}${nextV}concat=n=2:v=1:a=0${outV}`);
        filterParts.push(`${curA}${nextA}concat=n=2:v=0:a=1${outA}`);
        runningDur = runningDur + clipDurations[i];
      }
      curV = outV;
      curA = outA;
    }

    // 3. Apply Overlays (Text & Image)
    const fontPath = escapeFilterPath(findWindowsFont());
    let overlayInputIdx = videoClips.length;

    for (let oi = 0; oi < (timeline.overlays || []).length; oi++) {
      const ov = timeline.overlays[oi];
      const start = Math.max(0, Number(ov.start) || 0);
      const end = Math.max(start + 0.1, Number(ov.end) || start + 3);
      const nextV = `[vov${oi}]`;

      if (ov.kind === 'image' && ov.mediaId) {
        const imgPath = resolveMediaPath(ov.mediaId);
        if (imgPath && fs.existsSync(imgPath)) {
          inputs.push('-i', imgPath);
          const scaleW = Math.round(targetW * ((ov.scale || 25) / 100));
          const xExpr = Math.round(((ov.x ?? 50) / 100) * targetW - scaleW / 2);
          const yExpr = Math.round(((ov.y ?? 50) / 100) * targetH - scaleW / 4);
          filterParts.push(`[${overlayInputIdx}:v]scale=${scaleW}:-1,format=rgba,colorchannelmixer=aa=${(ov.opacity ?? 1).toFixed(2)}[img${oi}]`);
          filterParts.push(`${curV}[img${oi}]overlay=x=${xExpr}:y=${yExpr}:enable='between(t,${start.toFixed(3)},${end.toFixed(3)})'${nextV}`);
          curV = nextV;
          overlayInputIdx++;
        }
      } else if (ov.text && ov.text.trim()) {
        const scaleH = targetH / 720;
        const fontSize = Math.round((ov.fontSize || 38) * scaleH);
        const fontColor = (ov.color || '#FFFDF7').replace('#', '0x');
        const accentColor = (ov.accentColor || '#FDE68A').replace('#', '0x');
        const boxColor = (ov.bgColor || '#000000').replace('#', '0x');
        const boxAlpha = ov.bgOpacity ?? 0;
        const align = ov.align || (ov.x < 35 ? 'left' : ov.x > 65 ? 'right' : 'center');
        const xExpr =
          align === 'left'
            ? `w*${((ov.x ?? 5) / 100).toFixed(3)}`
            : align === 'right'
            ? `w*${((ov.x ?? 95) / 100).toFixed(3)}-text_w`
            : `w*${((ov.x ?? 50) / 100).toFixed(3)}-text_w/2`;
        const baseY = `h*${((ov.y ?? 15) / 100).toFixed(3)}`;
        const enableExpr = `between(t,${start.toFixed(3)},${end.toFixed(3)})`;
        const boxPart = boxAlpha > 0.05 ? `:box=1:boxcolor=${boxColor}@${boxAlpha.toFixed(2)}:boxborderw=12` : '';
        const shadowPart = `:shadowcolor=0x000000@0.75:shadowx=2:shadowy=2`;

        let subChain = [];
        if (ov.eyebrow && ov.eyebrow.trim()) {
          const ebSize = Math.max(12, Math.round(fontSize * 0.42));
          subChain.push(
            `drawtext=fontfile='${fontPath}':text='${escapeDrawtext(ov.eyebrow)}':fontcolor=${accentColor}@${(ov.opacity ?? 1).toFixed(2)}:fontsize=${ebSize}:x=${xExpr}:y=${baseY}-${Math.round(fontSize * 0.85)}${shadowPart}:enable='${enableExpr}'`
          );
        }
        subChain.push(
          `drawtext=fontfile='${fontPath}':text='${escapeDrawtext(ov.text)}':fontcolor=${fontColor}@${(ov.opacity ?? 1).toFixed(2)}:fontsize=${fontSize}:x=${xExpr}:y=${baseY}-${Math.round(fontSize * 0.2)}${boxPart}${shadowPart}:enable='${enableExpr}'`
        );
        if (ov.subtext && ov.subtext.trim()) {
          const subSize = Math.max(13, Math.round(fontSize * 0.52));
          subChain.push(
            `drawtext=fontfile='${fontPath}':text='${escapeDrawtext(ov.subtext)}':fontcolor=${fontColor}@${((ov.opacity ?? 1) * 0.9).toFixed(2)}:fontsize=${subSize}:x=${xExpr}:y=${baseY}+${Math.round(fontSize * 0.95)}${shadowPart}:enable='${enableExpr}'`
          );
        }
        filterParts.push(`${curV}${subChain.join(',')}${nextV}`);
        curV = nextV;
      }
    }

    // 4. Burn in Captions via ASS subtitle file
    let tempAssPath = null;
    const validCaptions = (timeline.captions || []).filter((c) => (c.text || '').trim().length > 0);
    if (validCaptions.length > 0) {
      tempAssPath = path.join(EXPORTS_DIR, `${jobId}.ass`);
      const assContent = buildAssSubtitles(validCaptions, timeline.captionStyle, targetW, targetH);
      fs.writeFileSync(tempAssPath, assContent, 'utf8');
      const nextV = '[vsub]';
      filterParts.push(`${curV}ass='${escapeFilterPath(tempAssPath)}'${nextV}`);
      curV = nextV;
    }

    // 5. Mix additional Audio / BGM clips
    const audioClips = (timeline.audioClips || []).filter((ac) => {
      const p = resolveMediaPath(ac.mediaId);
      return p && fs.existsSync(p) && !ac.muted;
    });

    if (audioClips.length > 0) {
      const mixLabels = [curA];
      for (let ai = 0; ai < audioClips.length; ai++) {
        const ac = audioClips[ai];
        const aPath = resolveMediaPath(ac.mediaId);
        inputs.push('-i', aPath);
        const trimStart = Math.max(0, Number(ac.trimStart) || 0);
        const trimEnd = Math.max(trimStart + 0.1, Number(ac.trimEnd) || Number(ac.sourceDuration) || 10);
        const delayMs = Math.max(0, Math.round((Number(ac.start) || 0) * 1000));
        const vol = ac.volume ?? 0.25;
        const aLabel = `[bgm${ai}]`;
        filterParts.push(
          `[${overlayInputIdx}:a]atrim=start=${trimStart.toFixed(3)}:end=${trimEnd.toFixed(3)},asetpts=PTS-STARTPTS,aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,volume=${vol.toFixed(3)},adelay=${delayMs}|${delayMs}${aLabel}`
        );
        mixLabels.push(aLabel);
        overlayInputIdx++;
      }
      filterParts.push(`${mixLabels.join('')}amix=inputs=${mixLabels.length}:duration=first:dropout_transition=2:normalize=0,alimiter=limit=0.95[afinal]`);
      curA = '[afinal]';
    } else {
      filterParts.push(`${curA}alimiter=limit=0.95[afinal]`);
      curA = '[afinal]';
    }

    const filterComplex = filterParts.join(';\n');
    const args = [
      '-y',
      ...inputs,
      '-filter_complex', filterComplex,
      '-map', curV,
      '-map', curA,
      '-c:v', 'libx264',
      '-crf', String(crf),
      '-preset', 'medium',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '192k',
      '-ar', '48000',
      '-movflags', '+faststart',
      '-progress', 'pipe:1',
      outputPath
    ];

    const proc = spawn('ffmpeg', args, { windowsHide: true });
    let stderrBuf = '';

    proc.stdout.on('data', (chunk) => {
      const text = chunk.toString();
      const match = text.match(/out_time_us=(\d+)/);
      if (match && runningDur > 0) {
        const outSec = parseInt(match[1], 10) / 1_000_000;
        const pct = Math.max(0, Math.min(99, Math.round((outSec / runningDur) * 100)));
        if (onProgress) onProgress(pct);
      }
    });

    proc.stderr.on('data', (chunk) => {
      stderrBuf += chunk.toString();
      if (stderrBuf.length > 8000) stderrBuf = stderrBuf.slice(-8000);
    });

    proc.on('close', (code) => {
      if (tempAssPath && fs.existsSync(tempAssPath)) {
        try { fs.unlinkSync(tempAssPath); } catch {}
      }
      if (code === 0) {
        if (onProgress) onProgress(100);
        resolve({ outputPath, duration: runningDur });
      } else {
        reject(new Error(`FFmpeg exited with code ${code}: ${stderrBuf.slice(-600)}`));
      }
    });
  });
}
