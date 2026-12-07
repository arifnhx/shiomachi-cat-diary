import type {
  CaptionItem,
  ClipStage,
  MediaAsset,
  Project,
  RenderJob,
  TimelineState,
  WorkspacePayload
} from './types';

async function jsonFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) {
    const err = await res.json().catch(() => ({ error: res.statusText }));
    throw new Error(err.error || `Request failed (${res.status})`);
  }
  return res.json();
}

export const api = {
  getWorkspace: () => jsonFetch<WorkspacePayload>('/api/workspace'),
  getMedia: () => jsonFetch<{ media: MediaAsset[] }>('/api/media'),

  uploadMedia: async (files: FileList | File[]) => {
    const fd = new FormData();
    for (const f of Array.from(files)) fd.append('files', f);
    const res = await fetch('/api/media/upload', { method: 'POST', body: fd });
    if (!res.ok) throw new Error('Upload failed');
    return res.json() as Promise<{ ok: boolean; media: MediaAsset[] }>;
  },

  generateDemoClips: () =>
    jsonFetch<{ ok: boolean; media: MediaAsset[] }>('/api/media/generate-demo', {
      method: 'POST'
    }),

  getMusicConfig: () => jsonFetch<{ hasApiKey: boolean; hasAceStep: boolean }>('/api/music/config'),

  generateMusic: (payload: {
    mode: 'acestep' | 'lyria' | 'offline';
    prompt?: string;
    lyrics?: string;
    model?: 'lyria-3-clip-preview' | 'lyria-3.5';
    mood?: 'coastal_guitar' | 'playful_stroll' | 'sunset_piano';
    duration?: number;
    bpm?: number;
    apiKey?: string;
  }) =>
    jsonFetch<{ ok: boolean; provider: string; asset: MediaAsset | null; media: MediaAsset[] }>(
      '/api/music/generate',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }
    ),

  createProject: (payload: { name: string; episodeCode?: string; description?: string }) =>
    jsonFetch<Project>('/api/projects', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),

  updateProject: (id: string, updates: Partial<Project>) =>
    jsonFetch<Project>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(updates)
    }),

  deleteProject: (id: string) =>
    jsonFetch<{ ok: boolean }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    }),

  autoAssemble: (id: string, language: 'both' | 'jp' | 'en' = 'both') =>
    jsonFetch<Project>(`/api/projects/${encodeURIComponent(id)}/auto-assemble`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ language })
    }),

  syncNewClips: (id: string) =>
    jsonFetch<{ addedCount: number; project: Project }>(
      `/api/projects/${encodeURIComponent(id)}/sync-new-clips`,
      { method: 'POST' }
    ),

  resyncAll: (id: string, timeline: TimelineState) =>
    jsonFetch<Project>(`/api/projects/${encodeURIComponent(id)}/resync-all`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ timeline })
    }),

  setClipStatus: (clipKey: string, status: ClipStage) =>
    jsonFetch<{ ok: boolean }>(`/api/clip-status/${encodeURIComponent(clipKey)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    }),

  importScriptCaptions: (projectId: string, language: 'both' | 'jp' | 'en' = 'both', segmentNumber?: number) =>
    jsonFetch<{ captions: CaptionItem[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/captions/import-script`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ language, segmentNumber })
      }
    ),

  syncCaptionsToAudio: (projectId: string, timeline: TimelineState) =>
    jsonFetch<{ captions: CaptionItem[] }>(
      `/api/projects/${encodeURIComponent(projectId)}/captions/sync-audio`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ timeline })
      }
    ),

  exportSrt: async (projectId: string, captions: CaptionItem[], captionStyle?: TimelineState['captionStyle']) => {
    const res = await fetch(`/api/projects/${encodeURIComponent(projectId)}/captions/export-srt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ captions, captionStyle })
    });
    if (!res.ok) throw new Error('SRT export failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${projectId}.srt`;
    a.click();
    URL.revokeObjectURL(url);
  },

  startExport: (
    projectId: string,
    payload: { timeline: TimelineState; resolution: string; crf: number; filename?: string }
  ) =>
    jsonFetch<RenderJob>(`/api/projects/${encodeURIComponent(projectId)}/export`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),

  getCapCutStatus: () =>
    jsonFetch<{ detected: boolean; draftsRoot: string; platform: string }>('/api/capcut/status'),

  exportCapCut: (
    projectId: string,
    payload: {
      timeline: TimelineState;
      draftName?: string;
      resolution?: string;
      target?: 'capcut' | 'exports';
      includeCaptions?: boolean;
      includeOverlays?: boolean;
      includeAudio?: boolean;
    }
  ) =>
    jsonFetch<{
      ok: boolean;
      draftName: string;
      draftDir: string;
      target: 'capcut' | 'exports';
      registeredInCapCut: boolean;
      duration: number;
      resolution: string;
      stats: {
        videoClips: number;
        audioClips: number;
        overlays: number;
        captions: number;
        tracks: number;
        srtFiles: number;
      };
      srtFiles: string[];
      warnings: string[];
    }>(`/api/projects/${encodeURIComponent(projectId)}/export-capcut`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    }),

  getJob: (jobId: string) => jsonFetch<RenderJob>(`/api/jobs/${encodeURIComponent(jobId)}`),

  checkProject: (id: string) =>
    jsonFetch<{
      ok: boolean;
      issues: Array<{ level: 'error' | 'warn' | 'info'; message: string }>;
      summary?: { scriptShots: number; videoFiles: number; timelineClips: number; captions: number };
    }>(`/api/projects/${encodeURIComponent(id)}/check`),

  listBackups: () =>
    jsonFetch<{
      backups: Array<{ name: string; size: number; createdAt: string; projects: number; clips: number; captions: number }>;
    }>('/api/backups'),

  createBackup: () =>
    jsonFetch<{
      ok: boolean;
      backups: Array<{ name: string; size: number; createdAt: string; projects: number; clips: number; captions: number }>;
    }>('/api/backups/create', { method: 'POST' }),

  restoreBackup: (name: string) =>
    jsonFetch<{ ok: boolean }>('/api/backups/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name })
    })
};
