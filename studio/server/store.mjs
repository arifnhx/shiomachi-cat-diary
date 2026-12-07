import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const STUDIO_ROOT = path.resolve(__dirname, '..');
export const WORKSPACE_ROOT = path.resolve(STUDIO_ROOT, '..');
export const DATA_DIR = path.join(STUDIO_ROOT, 'data');
export const UPLOADS_DIR = path.join(STUDIO_ROOT, 'uploads');
export const THUMBNAILS_DIR = path.join(STUDIO_ROOT, 'thumbnails');
export const EXPORTS_DIR = path.join(STUDIO_ROOT, 'exports');

const STORE_PATH = path.join(DATA_DIR, 'store.json');

for (const dir of [DATA_DIR, UPLOADS_DIR, THUMBNAILS_DIR, EXPORTS_DIR]) {
  fs.mkdirSync(dir, { recursive: true });
}

export function createDefaultCaptionStyle() {
  return {
    position: 'bottom',
    gap: 1,
    primary: {
      visible: true,
      fontFamily: 'Noto Sans JP',
      fontSize: 30,
      color: '#FFFFFF',
      boxStyle: 'none',
      bgColor: '#000000',
      bgOpacity: 0.58,
      outline: true,
      bold: true
    },
    secondary: {
      visible: true,
      fontFamily: 'Inter',
      fontSize: 20,
      color: '#FDE68A',
      boxStyle: 'none',
      bgColor: '#0f172a',
      bgOpacity: 0.62,
      outline: true,
      bold: false
    }
  };
}

export function createDefaultTimeline() {
  return {
    aspectRatio: '16:9',
    fps: 30,
    videoClips: [],
    transitions: {}, // key: afterClipId -> { type, duration }
    overlays: [],
    captions: [],
    captionStyle: createDefaultCaptionStyle(),
    audioClips: []
  };
}

export const BACKUP_DIR = path.join(DATA_DIR, 'backups');
fs.mkdirSync(BACKUP_DIR, { recursive: true });
const MAX_BACKUPS = 60;
const AUTO_BACKUP_INTERVAL_MS = 2 * 60 * 1000;

export function listBackups() {
  return fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => /^store-.*\.json$/.test(f))
    .map((f) => {
      const full = path.join(BACKUP_DIR, f);
      const st = fs.statSync(full);
      let projects = 0;
      let clips = 0;
      let captions = 0;
      try {
        const data = JSON.parse(fs.readFileSync(full, 'utf8'));
        projects = (data.projects || []).length;
        for (const p of data.projects || []) {
          clips += p.timeline?.videoClips?.length || 0;
          captions += p.timeline?.captions?.length || 0;
        }
      } catch {}
      return { name: f, size: st.size, createdAt: st.mtime.toISOString(), mtimeMs: st.mtimeMs, projects, clips, captions };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs)
    .map(({ mtimeMs, ...rest }) => rest);
}

function pruneBackups() {
  const all = fs
    .readdirSync(BACKUP_DIR)
    .filter((f) => /^store-.*\.json$/.test(f))
    .map((f) => ({ f, t: fs.statSync(path.join(BACKUP_DIR, f)).mtimeMs }))
    .sort((a, b) => b.t - a.t);
  for (const old of all.slice(MAX_BACKUPS)) {
    try { fs.unlinkSync(path.join(BACKUP_DIR, old.f)); } catch {}
  }
}

export function createBackup(label = 'manual') {
  if (!fs.existsSync(STORE_PATH)) return null;
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const name = `store-${stamp}-${label}.json`;
  fs.copyFileSync(STORE_PATH, path.join(BACKUP_DIR, name));
  pruneBackups();
  return name;
}

export function restoreBackup(name) {
  if (!/^store-[\w.-]+\.json$/.test(name)) throw new Error('Invalid backup name');
  const src = path.join(BACKUP_DIR, name);
  if (!fs.existsSync(src)) throw new Error('Backup not found');
  JSON.parse(fs.readFileSync(src, 'utf8')); // validate before replacing
  createBackup('before-restore');
  fs.copyFileSync(src, STORE_PATH);
}

let lastAutoBackup = 0;

function readRawStore() {
  const empty = { projects: [], clipStatuses: {}, mediaIndex: [] };
  if (!fs.existsSync(STORE_PATH)) return empty;
  try {
    return JSON.parse(fs.readFileSync(STORE_PATH, 'utf8'));
  } catch {
    // Store is unreadable: keep the broken file for inspection and fall back to the newest backup
    try { fs.copyFileSync(STORE_PATH, path.join(BACKUP_DIR, `corrupt-${Date.now()}.json.bad`)); } catch {}
    for (const b of listBackups()) {
      try {
        return JSON.parse(fs.readFileSync(path.join(BACKUP_DIR, b.name), 'utf8'));
      } catch {}
    }
    return empty;
  }
}

function writeRawStore(data) {
  // Rolling automatic snapshot (at most one every 2 minutes) before overwriting
  const now = Date.now();
  if (fs.existsSync(STORE_PATH) && now - lastAutoBackup > AUTO_BACKUP_INTERVAL_MS) {
    lastAutoBackup = now;
    try { createBackup('auto'); } catch {}
  }
  const tmp = STORE_PATH + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2), 'utf8');
  fs.renameSync(tmp, STORE_PATH);
}

export function getStore() {
  return readRawStore();
}

export function saveStore(updater) {
  const current = readRawStore();
  const next = typeof updater === 'function' ? updater(current) : updater;
  writeRawStore(next);
  return next;
}

export function ensureWorkspaceProjects(parsedEpisodes) {
  return saveStore((store) => {
    if (!Array.isArray(store.projects)) store.projects = [];
    if (!store.clipStatuses) store.clipStatuses = {};

    for (const ep of parsedEpisodes) {
      const existing = store.projects.find((p) => p.episodeCode === ep.episodeCode);
      if (!existing) {
        store.projects.push({
          id: `proj-${ep.episodeCode.toLowerCase()}`,
          name: `${ep.episodeCode.toUpperCase()} — ${ep.title}`,
          episodeCode: ep.episodeCode,
          status: 'in_production',
          description: ep.summary || 'Shio-machi Days Episode',
          notes: '',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
          timeline: createDefaultTimeline(),
          exports: []
        });
      }
    }
    return store;
  });
}
