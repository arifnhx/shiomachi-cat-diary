import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import multer from 'multer';
import {
  alignDialoguesToSpeech,
  buildSrtSubtitles,
  detectSpeechSegments,
  generateDemoClips,
  generateThumbnail,
  probeMedia,
  renderTimeline
} from './ffmpeg.mjs';
import {
  createBackup,
  createDefaultCaptionStyle,
  createDefaultTimeline,
  listBackups,
  restoreBackup,
  ensureWorkspaceProjects,
  EXPORTS_DIR,
  getStore,
  saveStore,
  STUDIO_ROOT,
  THUMBNAILS_DIR,
  UPLOADS_DIR,
  WORKSPACE_ROOT
} from './store.mjs';
import {
  generateAceStepMusic,
  generateLyriaMusic,
  generateOfflineBgm,
  isAceStepInstalled
} from './music.mjs';
import { exportCapCutDraft, getCapCutStatus } from './capcut.mjs';
import { scanWorkspace } from './workspace.mjs';

const app = express();
const PORT = parseInt(process.env.PORT || '30000', 10);

app.use(cors());
app.use(express.json({ limit: '25mb' }));

// Static assets for thumbnails, exports, references, and built frontend
app.use('/thumbnails', express.static(THUMBNAILS_DIR));
app.use('/exports', express.static(EXPORTS_DIR));
app.use('/references', express.static(path.join(WORKSPACE_ROOT, 'references')));

const uploadStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, UPLOADS_DIR),
  filename: (_req, file, cb) => {
    const safe = file.originalname.replace(/[^a-zA-Z0-9._-]/g, '_');
    cb(null, `${Date.now()}_${safe}`);
  }
});
const upload = multer({ storage: uploadStorage, limits: { fileSize: 2 * 1024 * 1024 * 1024 } });

// In-memory media registry (maps mediaId -> absolute path + metadata)
const mediaCache = new Map();
const renderJobs = new Map();

function mediaIdForPath(fullPath) {
  const normalized = path.resolve(fullPath).replace(/^[a-z]:/, (m) => m.toUpperCase());
  return crypto.createHash('md5').update(normalized).digest('hex').slice(0, 12);
}

function classifyMedia(fileName) {
  if (/\.(mp4|mov|webm|mkv|avi)$/i.test(fileName)) return 'video';
  if (/\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(fileName)) return 'audio';
  if (/\.(png|jpg|jpeg|webp|gif)$/i.test(fileName)) return 'image';
  return 'other';
}

async function indexDirectory(dir, sourceLabel) {
  if (!fs.existsSync(dir)) return [];
  const entries = [];
  const walk = (d) => {
    for (const item of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, item.name);
      if (item.isDirectory()) {
        walk(full);
      } else {
        const kind = classifyMedia(item.name);
        if (kind !== 'other') entries.push({ full, name: item.name, kind });
      }
    }
  };
  walk(dir);

  const items = [];
  for (const e of entries) {
    const id = mediaIdForPath(e.full);
    const stat = fs.statSync(e.full);
    const cached = mediaCache.get(id);
    if (cached && cached.mtimeMs === stat.mtimeMs) {
      items.push(cached);
      continue;
    }
    let meta = { duration: 5, width: 1280, height: 720, fps: 30, hasVideo: e.kind === 'video', hasAudio: e.kind === 'audio', size: stat.size };
    let thumbnailUrl = null;
    if (e.kind === 'video' || e.kind === 'audio') {
      meta = await probeMedia(e.full);
      if (e.kind === 'video') {
        thumbnailUrl = await generateThumbnail(e.full, id);
      }
    } else if (e.kind === 'image') {
      thumbnailUrl = `/api/media/${id}/stream`;
    }
    const record = {
      id,
      name: e.name,
      kind: e.kind,
      source: sourceLabel,
      fullPath: e.full,
      relativePath: path.relative(WORKSPACE_ROOT, e.full).replace(/\\/g, '/'),
      url: `/api/media/${id}/stream`,
      thumbnailUrl,
      mtimeMs: stat.mtimeMs,
      ...meta
    };
    mediaCache.set(id, record);
    items.push(record);
  }
  return items;
}

async function refreshAllMedia() {
  const results = [
    ...(await indexDirectory(path.join(WORKSPACE_ROOT, 'episodes'), 'episodes')),
    ...(await indexDirectory(UPLOADS_DIR, 'uploads')),
    ...(await indexDirectory(path.join(WORKSPACE_ROOT, 'references'), 'references'))
  ];
  return results;
}

async function buildAutoAssembledTimeline(ep, mediaItems) {
  const epPrefix = `episodes/${ep.episodeCode}/clips/`;
  const epVideos = mediaItems
    .filter((m) => m.kind === 'video' && m.relativePath.toLowerCase().startsWith(epPrefix.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const scriptClipsByNum = new Map();
  const segByClipNum = new Map();
  for (const seg of ep.segments || []) {
    for (const c of seg.clips || []) {
      scriptClipsByNum.set(c.clipNumber, c);
      segByClipNum.set(c.clipNumber, seg);
    }
  }

  // Run speech-activity detection in parallel across all clips for tight audio alignment
  const speechByMediaId = new Map();
  await Promise.all(
    epVideos.map(async (asset) => {
      if (asset.fullPath && asset.hasAudio !== false) {
        const segs = await detectSpeechSegments(asset.fullPath, asset.duration || 15);
        speechByMediaId.set(asset.id, segs);
      }
    })
  );

  const videoClips = [];
  const transitions = {};
  const overlays = [];
  const captions = [];
  const clipStatusUpdates = {};

  let cursor = 0;
  let capCounter = 1;

  for (let i = 0; i < epVideos.length; i++) {
    const asset = epVideos[i];
    const numMatch = asset.name.match(/clip(\d+)/i);
    const clipNum = numMatch ? parseInt(numMatch[1], 10) : i + 1;
    const scriptClip = scriptClipsByNum.get(clipNum);
    const seg = segByClipNum.get(clipNum);
    const dur = Math.max(0.5, Number(asset.duration) || 15);

    const clipId = `v-auto-${clipNum}-${asset.id}`;
    videoClips.push({
      id: clipId,
      mediaId: asset.id,
      name: scriptClip ? `Clip ${String(clipNum).padStart(2, '0')} — ${scriptClip.title}` : asset.name,
      thumbnailUrl: asset.thumbnailUrl,
      sourceDuration: dur,
      trimStart: 0,
      trimEnd: dur,
      speed: 1,
      volume: 1,
      muted: false,
      hasAudio: asset.hasAudio,
      filters: {
        preset: 'warm35mm',
        brightness: 0,
        contrast: 1.03,
        saturation: 1.04,
        vignette: false
      }
    });

    if (scriptClip) {
      clipStatusUpdates[scriptClip.key] = 'editing';
    }

    // Opening TV-drama corner title on Clip 01 (clean editorial typography, no grey box)
    if (i === 0) {
      const jpParen = ep.title.match(/\(([^)]+)\)/);
      const enTitle = ep.title.replace(/\s*\([^)]+\)\s*/, '').trim();
      overlays.push({
        id: `ov-title-${ep.episodeCode}`,
        kind: 'title_card',
        template: 'jp_drama_corner',
        label: 'Opening Title',
        eyebrow: `SHIO-MACHI DAYS  •  ${ep.episodeCode.toUpperCase()}`,
        text: enTitle,
        subtext: jpParen ? jpParen[1] : '',
        start: 0.7,
        end: Math.min(4.8, dur - 0.5),
        x: 5,
        y: 16,
        align: 'left',
        scale: 25,
        fontFamily: "'Shippori Mincho', 'Cormorant Garamond', Georgia, serif",
        fontSize: 38,
        color: '#FFFDF7',
        accentColor: '#FDE68A',
        bgColor: '#090d14',
        bgOpacity: 0,
        opacity: 1,
        animation: 'fade'
      });
    } else if (seg && clipNum === seg.clips[0]?.clipNumber && (seg.segOrder ?? seg.segmentNumber * 100) > 100) {
      // Clean poetic corner chapter marker (no clunky script summary or box)
      const segLabel = seg.segmentLabel || String(seg.segmentNumber);
      const chapLabel = segLabel.length === 1 ? `0${segLabel}` : segLabel.toUpperCase();
      const shortTitle = (seg.clips[0]?.title || `Chapter ${chapLabel}`)
        .replace(/\s*\(`?Ep\d+-Shot[\w-]+`?\)/i, '')
        .replace(/\*/g, '')
        .trim();
      overlays.push({
        id: `ov-seg-${segLabel}`,
        kind: 'lower_third',
        template: 'editorial_chapter',
        label: `Chapter ${chapLabel}`,
        eyebrow: `CHAPTER ${chapLabel}`,
        text: shortTitle,
        subtext: '',
        start: Math.round((cursor + 0.6) * 100) / 100,
        end: Math.round((cursor + 4.2) * 100) / 100,
        x: 5,
        y: 11,
        align: 'left',
        scale: 25,
        fontFamily: "'Shippori Mincho', 'Cormorant Garamond', Georgia, serif",
        fontSize: 23,
        color: '#FFFDF7',
        accentColor: '#FDE68A',
        bgColor: '#090d14',
        bgOpacity: 0,
        opacity: 0.96,
        animation: 'fade'
      });
    }

    // Sync script dialogue captions to real detected speech intervals!
    if (scriptClip && Array.isArray(scriptClip.dialogues)) {
      const aligned = alignDialoguesToSpeech(
        scriptClip.dialogues,
        speechByMediaId.get(asset.id) || [],
        dur
      );
      for (const d of aligned) {
        const jpText = (d.jp || '').trim();
        const enText = (d.en || '').trim();
        const combined = [jpText, enText].filter(Boolean).join('\n');
        if (!combined) continue;

        captions.push({
          id: `cap-auto-${capCounter++}`,
          clipId,
          start: Math.round((cursor + d.localStart) * 100) / 100,
          end: Math.round((cursor + Math.max(d.localStart + 0.8, d.localEnd)) * 100) / 100,
          speaker: d.speaker,
          jpText,
          enText,
          text: combined
        });
      }
    }

    // Default: NO transition between shots in the same location/setting;
    // only transition when moving to a new segment/location
    const isLast = i === epVideos.length - 1;
    if (!isLast) {
      const nextAsset = epVideos[i + 1];
      const nextMatch = nextAsset.name.match(/clip(\d+)/i);
      const nextClipNum = nextMatch ? parseInt(nextMatch[1], 10) : i + 2;
      const nextSeg = segByClipNum.get(nextClipNum);
      const nextDur = Math.max(0.5, Number(nextAsset.duration) || 15);
      const isLocationChange = Boolean(
        seg && nextSeg && (seg.segmentLabel || String(seg.segmentNumber)) !== (nextSeg.segmentLabel || String(nextSeg.segmentNumber))
      );
      if (isLocationChange) {
        const trDur = 0.7;
        transitions[clipId] = { type: 'fadeblack', duration: trDur };
        const overlap = Math.min(trDur, dur * 0.45, nextDur * 0.45);
        cursor = cursor + dur - overlap;
      } else {
        cursor = cursor + dur;
      }
    } else {
      cursor = cursor + dur;
    }
  }

  return {
    timeline: {
      ...createDefaultTimeline(),
      videoClips,
      transitions,
      overlays,
      captions
    },
    clipStatusUpdates
  };
}

function normalizeProject(p) {
  if (!p?.timeline) return p;
  if (!p.timeline.captionStyle?.primary || !p.timeline.captionStyle?.secondary) {
    return {
      ...p,
      timeline: {
        ...p.timeline,
        captionStyle: createDefaultCaptionStyle()
      }
    };
  }
  return p;
}

// --- API Routes ---

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, port: PORT, workspace: WORKSPACE_ROOT });
});

app.get('/api/workspace', async (_req, res) => {
  const ws = scanWorkspace();
  let store = ensureWorkspaceProjects(ws.episodes);

  // Auto-assemble any episode project whose timeline is empty when clips exist on disk
  let mediaItems = null;
  for (const ep of ws.episodes) {
    if (ep.clipFiles.length === 0) continue;
    const proj = (store.projects || []).find((p) => p.episodeCode === ep.episodeCode);
    if (proj && (!proj.timeline?.videoClips || proj.timeline.videoClips.length === 0)) {
      if (!mediaItems) mediaItems = await refreshAllMedia();
      const { timeline, clipStatusUpdates } = await buildAutoAssembledTimeline(ep, mediaItems);
      if (timeline.videoClips.length > 0) {
        store = saveStore((s) => {
          s.clipStatuses = { ...(s.clipStatuses || {}), ...clipStatusUpdates };
          s.projects = (s.projects || []).map((p) =>
            p.id === proj.id
              ? { ...p, status: 'editing', timeline, updatedAt: new Date().toISOString() }
              : p
          );
          return s;
        });
      }
    }
  }

  res.json({
    ...ws,
    clipStatuses: store.clipStatuses || {},
    projects: (store.projects || []).map(normalizeProject)
  });
});

app.post('/api/projects/:id/auto-assemble', async (req, res) => {
  const store = getStore();
  const proj = (store.projects || []).find((p) => p.id === req.params.id);
  if (!proj) return res.status(404).json({ error: 'Project not found' });

  const ws = scanWorkspace();
  const ep = ws.episodes.find((e) => e.episodeCode === proj.episodeCode) || ws.episodes[0];
  if (!ep) return res.status(404).json({ error: 'No matching episode found in workspace' });

  const mediaItems = await refreshAllMedia();
  const { timeline, clipStatusUpdates } = await buildAutoAssembledTimeline(ep, mediaItems);

  // Preserve user's existing BGM audio tracks and custom caption styles
  const mergedTimeline = {
    ...timeline,
    captionStyle: proj.timeline?.captionStyle?.primary ? proj.timeline.captionStyle : timeline.captionStyle,
    audioClips: proj.timeline?.audioClips || []
  };

  let updated = null;
  saveStore((s) => {
    s.clipStatuses = { ...(s.clipStatuses || {}), ...clipStatusUpdates };
    s.projects = (s.projects || []).map((p) => {
      if (p.id !== proj.id) return p;
      updated = { ...p, status: 'editing', timeline: mergedTimeline, updatedAt: new Date().toISOString() };
      return updated;
    });
    return s;
  });

  res.json(normalizeProject(updated));
});

// Non-destructive: insert/append ONLY newly added episode clips while keeping all existing edits
app.post('/api/projects/:id/sync-new-clips', async (req, res) => {
  const store = getStore();
  const proj = (store.projects || []).find((p) => p.id === req.params.id);
  if (!proj) return res.status(404).json({ error: 'Project not found' });

  const ws = scanWorkspace();
  const ep = ws.episodes.find((e) => e.episodeCode === proj.episodeCode) || ws.episodes[0];
  if (!ep) return res.status(404).json({ error: 'No matching episode found in workspace' });

  const mediaItems = await refreshAllMedia();
  const epPrefix = `episodes/${ep.episodeCode}/clips/`;
  const epVideos = mediaItems
    .filter((m) => m.kind === 'video' && m.relativePath.toLowerCase().startsWith(epPrefix.toLowerCase()))
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const currentTimeline = proj.timeline || createDefaultTimeline();
  const existingMediaIds = new Set((currentTimeline.videoClips || []).map((c) => c.mediaId));
  const missingAssets = epVideos.filter((m) => !existingMediaIds.has(m.id));

  if (missingAssets.length === 0) {
    return res.json({ addedCount: 0, project: normalizeProject(proj) });
  }

  const scriptClipsByNum = new Map();
  for (const seg of ep.segments || []) {
    for (const c of seg.clips || []) scriptClipsByNum.set(c.clipNumber, c);
  }

  // Compute current end time of V1
  const nextVideoClips = [...(currentTimeline.videoClips || [])];
  const nextTransitions = { ...(currentTimeline.transitions || {}) };
  const nextCaptions = [...(currentTimeline.captions || [])];

  let cursor = 0;
  for (let i = 0; i < nextVideoClips.length; i++) {
    const c = nextVideoClips[i];
    const dur = Math.max(0.1, ((c.trimEnd || c.sourceDuration || 15) - (c.trimStart || 0)) / (c.speed || 1));
    const tr = i < nextVideoClips.length - 1 ? nextTransitions[c.id] : null;
    if (tr && tr.type !== 'none' && tr.duration > 0.05) {
      const nxt = nextVideoClips[i + 1];
      const nxtDur = Math.max(0.1, ((nxt.trimEnd || nxt.sourceDuration || 15) - (nxt.trimStart || 0)) / (nxt.speed || 1));
      cursor += dur - Math.min(tr.duration, dur * 0.45, nxtDur * 0.45);
    } else {
      cursor += dur;
    }
  }

  // Inherit film look from last clip if available
  const refFilters =
    nextVideoClips.length > 0 && nextVideoClips[nextVideoClips.length - 1].filters
      ? { ...nextVideoClips[nextVideoClips.length - 1].filters }
      : { preset: 'warm35mm', brightness: 0, contrast: 1.03, saturation: 1.04, vignette: false };

  for (const asset of missingAssets) {
    const numMatch = asset.name.match(/(?:clip|shot)(\d+)(?!\w)/i);
    const clipNum = numMatch ? parseInt(numMatch[1], 10) : null;
    const scriptClip = clipNum ? scriptClipsByNum.get(clipNum) : null;
    const dur = Math.max(0.5, Number(asset.duration) || 15);
    const clipId = `v-sync-${Date.now()}-${asset.id}`;

    // Default: NO transition within the same setting; only transition on segment/location change
    if (nextVideoClips.length > 0) {
      const prevClip = nextVideoClips[nextVideoClips.length - 1];
      const prevMatch = (prevClip.name || '').match(/(?:clip|shot)\s*0*(\d+)(?![a-z])/i);
      const prevClipNum = prevMatch ? parseInt(prevMatch[1], 10) : null;
      const prevSeg = prevClipNum ? segByClipNum.get(prevClipNum) : null;
      const curSeg = clipNum ? segByClipNum.get(clipNum) : null;
      const isLocationChange = Boolean(
        prevSeg && curSeg && (prevSeg.segmentLabel || String(prevSeg.segmentNumber)) !== (curSeg.segmentLabel || String(curSeg.segmentNumber))
      );
      if (isLocationChange && !nextTransitions[prevClip.id]) {
        const prevDur = Math.max(0.1, ((prevClip.trimEnd || prevClip.sourceDuration || 15) - (prevClip.trimStart || 0)) / (prevClip.speed || 1));
        const trDur = 0.7;
        nextTransitions[prevClip.id] = { type: 'fadeblack', duration: trDur };
        cursor -= Math.min(trDur, prevDur * 0.45, dur * 0.45);
      }
    }

    nextVideoClips.push({
      id: clipId,
      mediaId: asset.id,
      name: scriptClip ? `Clip ${String(clipNum).padStart(2, '0')} — ${scriptClip.title}` : asset.name,
      thumbnailUrl: asset.thumbnailUrl,
      sourceDuration: dur,
      trimStart: 0,
      trimEnd: dur,
      speed: 1,
      volume: 1,
      muted: false,
      hasAudio: asset.hasAudio,
      filters: { ...refFilters }
    });

    // If this clip has matching script dialogue, sync & add its captions
    if (scriptClip && Array.isArray(scriptClip.dialogues) && scriptClip.dialogues.length > 0) {
      const speech = asset.fullPath && asset.hasAudio !== false
        ? await detectSpeechSegments(asset.fullPath, dur)
        : [];
      const aligned = alignDialoguesToSpeech(scriptClip.dialogues, speech, dur);
      for (const d of aligned) {
        const jpText = (d.jp || '').trim();
        const enText = (d.en || '').trim();
        const combined = [jpText, enText].filter(Boolean).join('\n');
        if (!combined) continue;
        nextCaptions.push({
          id: `cap-sync-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          clipId,
          start: Math.round((cursor + d.localStart) * 100) / 100,
          end: Math.round((cursor + Math.max(d.localStart + 0.8, d.localEnd)) * 100) / 100,
          speaker: d.speaker,
          jpText,
          enText,
          text: combined
        });
      }
    }

    cursor += dur;
  }

  const nextTimeline = {
    ...currentTimeline,
    videoClips: nextVideoClips,
    transitions: nextTransitions,
    captions: nextCaptions
  };

  let updated = null;
  saveStore((s) => {
    s.projects = (s.projects || []).map((p) => {
      if (p.id !== proj.id) return p;
      updated = { ...p, status: 'editing', timeline: nextTimeline, updatedAt: new Date().toISOString() };
      return updated;
    });
    return s;
  });

  res.json({ addedCount: missingAssets.length, project: normalizeProject(updated) });
});

// Smart Re-Sync All: keeps current clips, order, trims, speed, transitions, BGM & styles,
// and re-builds/re-aligns every caption directly to each clip's actual trimmed audio!
app.post('/api/projects/:id/resync-all', async (req, res) => {
  const { timeline } = req.body || {};
  const store = getStore();
  const proj = (store.projects || []).find((p) => p.id === req.params.id);
  if (!proj) return res.status(404).json({ error: 'Project not found' });

  const curTimeline = timeline || proj.timeline;
  if (!curTimeline || !Array.isArray(curTimeline.videoClips)) {
    return res.status(400).json({ error: 'No video clips on timeline' });
  }

  await refreshAllMedia();
  const ws = scanWorkspace();
  const ep = ws.episodes.find((e) => e.episodeCode === proj.episodeCode) || ws.episodes[0];
  const scriptClipsByNum = new Map();
  const segByClipNum = new Map();
  if (ep) {
    for (const seg of ep.segments || []) {
      for (const c of seg.clips || []) {
        scriptClipsByNum.set(c.clipNumber, c);
        segByClipNum.set(c.clipNumber, seg);
      }
    }
  }

  // Compute exact current timeline placement of every V1 video clip
  const placed = [];
  let cursor = 0;
  for (let i = 0; i < curTimeline.videoClips.length; i++) {
    const c = curTimeline.videoClips[i];
    const trimStart = Math.max(0, Number(c.trimStart) || 0);
    const trimEnd = Math.max(trimStart + 0.1, Number(c.trimEnd) || Number(c.sourceDuration) || 15);
    const speed = Math.max(0.25, Math.min(4, Number(c.speed) || 1));
    const dur = (trimEnd - trimStart) / speed;
    const start = cursor;
    const end = start + dur;
    placed.push({ clip: c, start, end, dur, trimStart, trimEnd, speed });

    const tr = i < curTimeline.videoClips.length - 1 ? (curTimeline.transitions || {})[c.id] : null;
    if (tr && tr.type !== 'none' && tr.duration > 0.05) {
      const nxt = curTimeline.videoClips[i + 1];
      const nxtDur = Math.max(
        0.1,
        ((Number(nxt.trimEnd) || Number(nxt.sourceDuration) || 15) - (Number(nxt.trimStart) || 0)) /
          (Number(nxt.speed) || 1)
      );
      cursor = end - Math.min(tr.duration, dur * 0.45, nxtDur * 0.45);
    } else {
      cursor = end;
    }
  }

  const totalDur = placed.length > 0 ? placed[placed.length - 1].end : 0;

  // Detect speech per unique mediaId in parallel
  const speechCache = new Map();
  const uniqueMediaIds = [...new Set(placed.map((p) => p.clip.mediaId))];
  await Promise.all(
    uniqueMediaIds.map(async (mid) => {
      const rec = mediaCache.get(mid);
      if (rec?.fullPath && rec.hasAudio !== false) {
        speechCache.set(mid, await detectSpeechSegments(rec.fullPath, rec.duration || 15));
      }
    })
  );

  const syncedCaptions = [];
  const lockedCaptions = (curTimeline.captions || []).filter((c) => c.locked);
  const overlapsLocked = (s, e) =>
    lockedCaptions.some((lc) => Math.min(lc.end, e) - Math.max(lc.start, s) > 0.2);
  let capIdx = 1;

  const updatedVideoClips = curTimeline.videoClips.map((c) => ({ ...c }));
  for (const p of placed) {
    const rec = mediaCache.get(p.clip.mediaId);
    const nameToCheck = `${rec?.name || ''} ${p.clip.name || ''}`;
    const numMatch = nameToCheck.match(/(?:clip|shot)\s*0*(\d+)(?![a-z])/i);
    const clipNum = numMatch ? parseInt(numMatch[1], 10) : null;
    const scriptClip = clipNum ? scriptClipsByNum.get(clipNum) : null;

    if (scriptClip) {
      const targetClip = updatedVideoClips.find((vc) => vc.id === p.clip.id);
      if (targetClip && (/^ep\d+-clip\d+/i.test(targetClip.name) || /^Clip \d+ —/.test(targetClip.name))) {
        targetClip.name = `Clip ${String(clipNum).padStart(2, '0')} — ${scriptClip.title}`;
      }
    }

    if (scriptClip && Array.isArray(scriptClip.dialogues) && scriptClip.dialogues.length > 0) {
      const speech = speechCache.get(p.clip.mediaId) || [];
      const aligned = alignDialoguesToSpeech(scriptClip.dialogues, speech, p.clip.sourceDuration || 15);
      for (const d of aligned) {
        // Keep only dialogues that fall inside this clip's trimmed window
        if (d.localEnd <= p.trimStart + 0.1 || d.localStart >= p.trimEnd - 0.1) continue;
        const clampedStart = Math.max(p.trimStart, d.localStart);
        const clampedEnd = Math.min(p.trimEnd, d.localEnd);
        if (clampedEnd - clampedStart < 0.25) continue;

        const tlStart = p.start + (clampedStart - p.trimStart) / p.speed;
        const tlEnd = p.start + (clampedEnd - p.trimStart) / p.speed;
        if (overlapsLocked(tlStart, tlEnd)) continue; // a locked caption already covers this line
        const jpText = (d.jp || '').trim();
        const enText = (d.en || '').trim();
        const combined = [jpText, enText].filter(Boolean).join('\n');
        if (!combined) continue;

        syncedCaptions.push({
          id: `cap-resync-${capIdx++}`,
          clipId: p.clip.id,
          start: Math.round(tlStart * 100) / 100,
          end: Math.round(Math.max(tlStart + 0.6, tlEnd) * 100) / 100,
          speaker: d.speaker,
          jpText,
          enText,
          text: combined
        });
      }
    } else {
      // Preserve any manual captions already attached to non-scripted clips
      for (const existingCap of curTimeline.captions || []) {
        if (existingCap.clipId === p.clip.id && !existingCap.locked) {
          const ns = Math.max(p.start, Math.min(p.end - 0.3, existingCap.start));
          const ne = Math.max(ns + 0.3, Math.min(p.end, existingCap.end));
          syncedCaptions.push({ ...existingCap, start: Math.round(ns * 100) / 100, end: Math.round(ne * 100) / 100 });
        }
      }
    }
  }

  // Locked (hand-edited) captions are kept exactly as they are
  for (const lc of lockedCaptions) {
    if (lc.start < totalDur) syncedCaptions.push(lc);
  }
  syncedCaptions.sort((a, b) => a.start - b.start);

  // Clamp overlays cleanly inside totalDur
  const syncedOverlays = (curTimeline.overlays || [])
    .filter((o) => o.start < totalDur)
    .map((o) => ({
      ...o,
      start: Math.max(0, Math.round(o.start * 100) / 100),
      end: Math.min(totalDur, Math.max(o.start + 0.4, Math.round(o.end * 100) / 100))
    }));

  const nextTimeline = {
    ...curTimeline,
    videoClips: updatedVideoClips,
    captions: syncedCaptions,
    overlays: syncedOverlays
  };

  let updated = null;
  saveStore((s) => {
    s.projects = (s.projects || []).map((p) => {
      if (p.id !== proj.id) return p;
      updated = { ...p, timeline: nextTimeline, updatedAt: new Date().toISOString() };
      return updated;
    });
    return s;
  });

  res.json(normalizeProject(updated));
});

// Sync existing captions on the timeline to real speech intervals in video clips
app.post('/api/projects/:id/captions/sync-audio', async (req, res) => {
  const { timeline } = req.body || {};
  if (!timeline || !Array.isArray(timeline.videoClips) || !Array.isArray(timeline.captions)) {
    return res.status(400).json({ error: 'Timeline with videoClips and captions required' });
  }
  await refreshAllMedia();

  // Compute placed timeline positions for each video clip
  const placed = [];
  let cursor = 0;
  for (let i = 0; i < timeline.videoClips.length; i++) {
    const c = timeline.videoClips[i];
    const dur = Math.max(0.1, ((c.trimEnd || c.sourceDuration || 15) - (c.trimStart || 0)) / (c.speed || 1));
    const start = cursor;
    const end = start + dur;
    placed.push({ clip: c, start, end, dur });
    const tr = i < timeline.videoClips.length - 1 ? (timeline.transitions || {})[c.id] : null;
    if (tr && tr.type !== 'none' && tr.duration > 0.05) {
      const next = timeline.videoClips[i + 1];
      const nextDur = Math.max(0.1, ((next.trimEnd || next.sourceDuration || 15) - (next.trimStart || 0)) / (next.speed || 1));
      cursor = end - Math.min(tr.duration, dur * 0.45, nextDur * 0.45);
    } else {
      cursor = end;
    }
  }

  // Group captions by overlapping clip
  const nextCaptions = [...timeline.captions];
  await Promise.all(
    placed.map(async (p) => {
      const rec = mediaCache.get(p.clip.mediaId);
      if (!rec?.fullPath || p.clip.hasAudio === false) return;
      const clipCapIndices = [];
      for (let i = 0; i < nextCaptions.length; i++) {
        const cap = nextCaptions[i];
        if (cap.locked) continue; // locked captions are never moved by auto-sync
        const mid = (cap.start + cap.end) / 2;
        if (cap.clipId === p.clip.id || (mid >= p.start && mid < p.end)) {
          clipCapIndices.push(i);
        }
      }
      if (clipCapIndices.length === 0) return;

      const speech = await detectSpeechSegments(rec.fullPath, p.clip.sourceDuration || 15);
      if (speech.length === 0) return;

      const localDialogues = clipCapIndices.map((idx) => ({
        idx,
        localStart: Math.max(0, nextCaptions[idx].start - p.start),
        localEnd: Math.min(p.dur, nextCaptions[idx].end - p.start)
      }));
      const aligned = alignDialoguesToSpeech(localDialogues, speech, p.dur);
      for (const a of aligned) {
        nextCaptions[a.idx] = {
          ...nextCaptions[a.idx],
          clipId: p.clip.id,
          start: Math.round((p.start + a.localStart) * 100) / 100,
          end: Math.round((p.start + Math.max(a.localStart + 0.8, a.localEnd)) * 100) / 100
        };
      }
    })
  );

  res.json({ captions: nextCaptions });
});

// Script / timeline health check: finds problems BEFORE they turn into missing captions
app.get('/api/projects/:id/check', async (req, res) => {
  const store = getStore();
  const proj = (store.projects || []).find((p) => p.id === req.params.id);
  if (!proj) return res.status(404).json({ error: 'Project not found' });

  const media = await refreshAllMedia();
  const ws = scanWorkspace();
  const ep = ws.episodes.find((e) => e.episodeCode === proj.episodeCode);
  const issues = [];
  const add = (level, message) => issues.push({ level, message });
  const numOf = (s) => {
    const m = String(s || '').match(/(?:clip|shot)\s*0*(\d+)(?![a-z\d])/i);
    return m ? parseInt(m[1], 10) : null;
  };

  if (!ep) {
    add('error', `No episode scripts found for "${proj.episodeCode || proj.name}". Script files must be named like shio-machi-${proj.episodeCode || 'ep01'}-seg1.md.`);
    return res.json({ ok: false, issues });
  }

  const scriptClips = new Map();
  for (const seg of ep.segments) for (const c of seg.clips) scriptClips.set(c.clipNumber, c);
  if (scriptClips.size === 0) {
    add('error', 'Scripts were found but no "## Clip NN" / "## Shot NN" headings could be read.');
  }

  const prefix = `episodes/${ep.episodeCode}/clips/`.toLowerCase();
  const files = media.filter((m) => m.kind === 'video' && m.relativePath.toLowerCase().startsWith(prefix));

  // Filenames
  const fileNums = new Map();
  for (const f of files) {
    const n = numOf(f.name);
    if (n === null) {
      add('warn', `File "${f.name}" has no clip/shot number in its name, so it cannot be matched to a script.`);
      continue;
    }
    if (!fileNums.has(n)) fileNums.set(n, []);
    fileNums.get(n).push(f.name);
    if (!scriptClips.has(n)) add('warn', `File "${f.name}" is number ${n}, but the script has no shot ${n} (no captions will be made).`);
  }
  for (const [n, names] of fileNums) {
    if (names.length > 1) add('info', `Shot ${n} has ${names.length} files (${names.join(', ')}). Only the ones on the timeline are used.`);
  }

  // Script shots without video
  const noVideo = [...scriptClips.keys()].filter((n) => !fileNums.has(n)).sort((a, b) => a - b);
  if (noVideo.length) add('info', `Script shots with no video file yet: ${noVideo.join(', ')}.`);

  // Script shots without dialogue
  const noDialogue = [...scriptClips.values()].filter((c) => !c.dialogues.length).map((c) => c.clipNumber).sort((a, b) => a - b);
  if (noDialogue.length) add('info', `Script shots with no dialogue lines found (no captions expected): ${noDialogue.join(', ')}.`);

  // Timeline vs files
  const tl = proj.timeline || {};
  const byId = new Map(media.map((m) => [m.id, m]));
  const onTimeline = new Set();
  for (const c of tl.videoClips || []) {
    if (!byId.has(c.mediaId)) {
      add('error', `Timeline clip "${c.name}" points to a video file that no longer exists. Use Replace Video File in the Inspector.`);
      continue;
    }
    onTimeline.add(c.mediaId);
  }
  const notUsed = files.filter((f) => !onTimeline.has(f.id));
  if (notUsed.length) add('warn', `${notUsed.length} video file(s) are not on the timeline: ${notUsed.slice(0, 6).map((f) => f.name).join(', ')}${notUsed.length > 6 ? '...' : ''}. Use "+N New Clips → Append".`);

  // Captions per shot (a clip split in two counts as one shot)
  const shotHasClip = new Map();
  for (const c of tl.videoClips || []) {
    const rec = byId.get(c.mediaId);
    const n = numOf(`${rec?.name || ''} ${c.name || ''}`);
    if (!n) continue;
    const has = (tl.captions || []).some((cap) => cap.clipId === c.id);
    shotHasClip.set(n, Boolean(shotHasClip.get(n)) || has);
  }
  const missingCaps = [...shotHasClip.entries()]
    .filter(([n, has]) => !has && scriptClips.get(n)?.dialogues.length)
    .map(([n]) => n)
    .sort((a, b) => a - b);
  if (missingCaps.length) add('warn', `Clips with script dialogue but no captions on the timeline: shot ${missingCaps.join(', ')}. Click Re-Sync All.`);

  const lockedCount = (tl.captions || []).filter((c) => c.locked).length;
  if (lockedCount) add('info', `${lockedCount} caption(s) are locked and will be kept by Re-Sync All.`);

  const real = issues.filter((i) => i.level !== 'info').length;
  res.json({
    ok: real === 0,
    issues,
    summary: { scriptShots: scriptClips.size, videoFiles: files.length, timelineClips: (tl.videoClips || []).length, captions: (tl.captions || []).length }
  });
});

// Backups of all projects/timelines (store.json)
app.get('/api/backups', (_req, res) => {
  res.json({ backups: listBackups() });
});
app.post('/api/backups/create', (_req, res) => {
  const name = createBackup('manual');
  res.json({ ok: Boolean(name), name, backups: listBackups() });
});
app.post('/api/backups/restore', (req, res) => {
  try {
    restoreBackup(String(req.body?.name || ''));
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: String(err.message || err) });
  }
});

app.get('/api/projects', (_req, res) => {
  const ws = scanWorkspace();
  const store = ensureWorkspaceProjects(ws.episodes);
  res.json({ projects: store.projects, clipStatuses: store.clipStatuses || {} });
});

app.post('/api/projects', (req, res) => {
  const { name, episodeCode, description } = req.body || {};
  if (!name || !name.trim()) {
    return res.status(400).json({ error: 'Project name is required' });
  }
  const project = {
    id: `proj-${Date.now()}`,
    name: name.trim(),
    episodeCode: (episodeCode || '').trim(),
    status: 'planning',
    description: (description || '').trim(),
    notes: '',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    timeline: createDefaultTimeline(),
    exports: []
  };
  saveStore((s) => {
    s.projects = [project, ...(s.projects || [])];
    return s;
  });
  res.status(201).json(project);
});

app.get('/api/projects/:id', (req, res) => {
  const store = getStore();
  const proj = (store.projects || []).find((p) => p.id === req.params.id);
  if (!proj) return res.status(404).json({ error: 'Project not found' });
  res.json(proj);
});

app.patch('/api/projects/:id', (req, res) => {
  const updates = req.body || {};
  let updated = null;
  saveStore((s) => {
    s.projects = (s.projects || []).map((p) => {
      if (p.id !== req.params.id) return p;
      updated = {
        ...p,
        ...updates,
        id: p.id,
        updatedAt: new Date().toISOString()
      };
      return updated;
    });
    return s;
  });
  if (!updated) return res.status(404).json({ error: 'Project not found' });
  res.json(updated);
});

app.delete('/api/projects/:id', (req, res) => {
  saveStore((s) => {
    s.projects = (s.projects || []).filter((p) => p.id !== req.params.id);
    return s;
  });
  res.json({ ok: true });
});

app.put('/api/clip-status/:clipKey', (req, res) => {
  const { status } = req.body || {};
  saveStore((s) => {
    if (!s.clipStatuses) s.clipStatuses = {};
    s.clipStatuses[req.params.clipKey] = status;
    return s;
  });
  res.json({ ok: true, clipKey: req.params.clipKey, status });
});

// Media endpoints
app.get('/api/media', async (_req, res) => {
  const items = await refreshAllMedia();
  res.json({
    media: items.map(({ fullPath, ...pub }) => pub)
  });
});

app.post('/api/media/upload', upload.array('files', 30), async (_req, res) => {
  const items = await refreshAllMedia();
  res.json({
    ok: true,
    media: items.map(({ fullPath, ...pub }) => pub)
  });
});

app.post('/api/media/generate-demo', async (_req, res) => {
  try {
    const demoDir = path.join(WORKSPACE_ROOT, 'episodes', 'ep01', 'clips');
    await generateDemoClips(demoDir);
    const items = await refreshAllMedia();
    res.json({
      ok: true,
      media: items.map(({ fullPath, ...pub }) => pub)
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

// Music / BGM Generator (Local ACE-Step GPU, Google Lyria 3.5 AI, or Offline Cozy Synth)
app.get('/api/music/config', (_req, res) => {
  const store = getStore();
  const hasKey = Boolean(store.settings?.geminiApiKey || process.env.GEMINI_API_KEY);
  res.json({ hasApiKey: hasKey, hasAceStep: isAceStepInstalled() });
});

app.post('/api/music/generate', async (req, res) => {
  try {
    const {
      mode = 'offline',
      prompt = 'Warm calming Japanese coastal acoustic guitar instrumental, gentle fingerpicking, heartwarming slice of life drama, no vocals',
      lyrics = '[inst]',
      model = 'lyria-3-clip-preview',
      mood = 'coastal_guitar',
      duration = 30,
      bpm = 96,
      apiKey
    } = req.body || {};

    if (apiKey && apiKey.trim()) {
      saveStore((s) => ({
        ...s,
        settings: { ...(s.settings || {}), geminiApiKey: apiKey.trim() }
      }));
    }

    const store = getStore();
    const resolvedKey = (apiKey || store.settings?.geminiApiKey || process.env.GEMINI_API_KEY || '').trim();

    let result;
    if (mode === 'acestep') {
      result = await generateAceStepMusic({
        prompt,
        lyrics,
        duration,
        bpm,
        outDir: UPLOADS_DIR
      });
    } else if (mode === 'lyria') {
      result = await generateLyriaMusic({
        prompt,
        model,
        apiKey: resolvedKey,
        outDir: UPLOADS_DIR
      });
    } else {
      result = await generateOfflineBgm({
        mood,
        duration,
        outDir: UPLOADS_DIR
      });
    }

    const items = await refreshAllMedia();
    const createdAsset = items.find((m) => m.name === result.fileName);
    const pubMedia = items.map(({ fullPath, ...pub }) => pub);
    const pubCreated = createdAsset ? (({ fullPath, ...pub }) => pub)(createdAsset) : null;

    res.json({
      ok: true,
      provider: result.provider,
      asset: pubCreated,
      media: pubMedia
    });
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

// HTTP Range streaming for video/audio/image playback
app.get('/api/media/:id/stream', async (req, res) => {
  let rec = mediaCache.get(req.params.id);
  if (!rec) {
    await refreshAllMedia();
    rec = mediaCache.get(req.params.id);
  }
  if (!rec || !fs.existsSync(rec.fullPath)) {
    return res.status(404).end();
  }

  const stat = fs.statSync(rec.fullPath);
  const ext = path.extname(rec.fullPath).toLowerCase();
  const mimeMap = {
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.mkv': 'video/x-matroska',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.ogg': 'audio/ogg',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp'
  };
  const contentType = mimeMap[ext] || 'application/octet-stream';
  const range = req.headers.range;

  if (range) {
    const parts = range.replace(/bytes=/, '').split('-');
    const start = parseInt(parts[0], 10);
    const end = parts[1] ? parseInt(parts[1], 10) : stat.size - 1;
    const chunkSize = end - start + 1;
    res.writeHead(206, {
      'Content-Range': `bytes ${start}-${end}/${stat.size}`,
      'Accept-Ranges': 'bytes',
      'Content-Length': chunkSize,
      'Content-Type': contentType
    });
    fs.createReadStream(rec.fullPath, { start, end }).pipe(res);
  } else {
    res.writeHead(200, {
      'Content-Length': stat.size,
      'Content-Type': contentType,
      'Accept-Ranges': 'bytes'
    });
    fs.createReadStream(rec.fullPath).pipe(res);
  }
});

// Auto-import captions from episode scripts
app.post('/api/projects/:id/captions/import-script', (req, res) => {
  const { language = 'both', segmentNumber } = req.body || {};
  const store = getStore();
  const proj = (store.projects || []).find((p) => p.id === req.params.id);
  if (!proj) return res.status(404).json({ error: 'Project not found' });

  const ws = scanWorkspace();
  const ep = ws.episodes.find((e) => e.episodeCode === proj.episodeCode) || ws.episodes[0];
  if (!ep) return res.status(404).json({ error: 'No matching episode script found' });

  const segs = segmentNumber
    ? ep.segments.filter((s) => s.segmentNumber === Number(segmentNumber))
    : ep.segments;

  const captions = [];
  let idx = 1;
  for (const seg of segs) {
    for (const clip of seg.clips) {
      for (const d of clip.dialogues || []) {
        let text = '';
        if (language === 'jp') text = d.jp;
        else if (language === 'en') text = d.en;
        else text = [d.jp, d.en].filter(Boolean).join('\n');
        if (!text) continue;
        captions.push({
          id: `cap-${Date.now()}-${idx++}`,
          start: d.start,
          end: d.end,
          speaker: d.speaker,
          text
        });
      }
    }
  }

  res.json({ captions });
});

app.post('/api/projects/:id/captions/export-srt', (req, res) => {
  const { captions = [], captionStyle } = req.body || {};
  const srt = buildSrtSubtitles(captions, captionStyle);
  res.setHeader('Content-Type', 'application/x-subrip; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${req.params.id}.srt"`);
  res.send(srt);
});

// FFmpeg Export
app.post('/api/projects/:id/export', async (req, res) => {
  const { timeline, resolution = '1280x720', crf = 20, filename } = req.body || {};
  const store = getStore();
  const proj = (store.projects || []).find((p) => p.id === req.params.id);
  if (!proj) return res.status(404).json({ error: 'Project not found' });

  await refreshAllMedia();

  const jobId = `job-${Date.now()}`;
  const safeBase = (filename || proj.name || 'export')
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 60);
  const outName = `${safeBase}_${Date.now()}.mp4`;
  const outputPath = path.join(EXPORTS_DIR, outName);

  const job = {
    id: jobId,
    projectId: proj.id,
    status: 'rendering',
    progress: 0,
    outputUrl: null,
    fileName: outName,
    error: null,
    startedAt: new Date().toISOString()
  };
  renderJobs.set(jobId, job);

  // Fire and forget async render
  renderTimeline({
    jobId,
    timeline: timeline || proj.timeline,
    resolveMediaPath: (mediaId) => mediaCache.get(mediaId)?.fullPath || null,
    outputPath,
    resolution,
    crf,
    onProgress: (pct) => {
      job.progress = pct;
    }
  })
    .then(({ duration }) => {
      job.status = 'done';
      job.progress = 100;
      job.outputUrl = `/exports/${encodeURIComponent(outName)}`;
      job.duration = duration;
      job.finishedAt = new Date().toISOString();
      saveStore((s) => {
        s.projects = (s.projects || []).map((p) => {
          if (p.id !== proj.id) return p;
          return {
            ...p,
            status: 'exported',
            exports: [
              {
                id: jobId,
                fileName: outName,
                url: job.outputUrl,
                resolution,
                duration,
                createdAt: job.finishedAt
              },
              ...(p.exports || [])
            ]
          };
        });
        return s;
      });
    })
    .catch((err) => {
      job.status = 'error';
      job.error = String(err.message || err);
    });

  res.json(job);
});

app.get('/api/jobs/:jobId', (req, res) => {
  const job = renderJobs.get(req.params.jobId);
  if (!job) return res.status(404).json({ error: 'Job not found' });
  res.json(job);
});

// CapCut Desktop Draft Export
app.get('/api/capcut/status', (_req, res) => {
  res.json(getCapCutStatus());
});

app.post('/api/projects/:id/export-capcut', async (req, res) => {
  try {
    const {
      timeline,
      draftName,
      resolution,
      target = 'capcut',
      includeCaptions = true,
      includeOverlays = true,
      includeAudio = true
    } = req.body || {};

    const store = getStore();
    const proj = (store.projects || []).find((p) => p.id === req.params.id);
    if (!proj) return res.status(404).json({ error: 'Project not found' });

    await refreshAllMedia();

    const result = exportCapCutDraft({
      project: proj,
      timeline: timeline || proj.timeline,
      draftName: draftName || proj.name,
      resolution,
      target,
      includeCaptions,
      includeOverlays,
      includeAudio,
      resolveMedia: (mediaId) => mediaCache.get(mediaId) || null
    });

    res.json(result);
  } catch (err) {
    res.status(500).json({ error: String(err.message || err) });
  }
});

// Serve built frontend in production/local app mode
const distDir = path.join(STUDIO_ROOT, 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, '127.0.0.1', () => {
  console.log(`Shio-machi Studio server running at http://127.0.0.1:${PORT}`);
});
