import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  Film,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Redo2,
  Save,
  Sparkles,
  Undo2
} from 'lucide-react';
import { api } from '../api';
import type {
  AudioClip,
  CaptionItem,
  CaptionStyle,
  ClipFilters,
  MediaAsset,
  OverlayItem,
  Project,
  SelectionTarget,
  TimelineState,
  TransitionConfig,
  TransitionType,
  VideoClip
} from '../types';
import { computePlacedVideoClips, rippleSyncTimeline } from '../utils/timelineMath';
import { ExportModal } from './ExportModal';
import { CheckModal } from './HealthModals';
import { Inspector } from './Inspector';
import { LoadingOverlay } from './LoadingOverlay';
import { MediaBin } from './MediaBin';
import { PreviewPlayer } from './PreviewPlayer';
import { Timeline } from './Timeline';

interface EditorProps {
  project: Project;
  media: MediaAsset[];
  onRefreshAll: () => Promise<void>;
  onBackToDashboard: () => void;
}

export const Editor: React.FC<EditorProps> = ({
  project,
  media,
  onRefreshAll,
  onBackToDashboard
}) => {
  const [timeline, setTimeline] = useState<TimelineState>(project.timeline);
  const [history, setHistory] = useState<TimelineState[]>([]);
  const [future, setFuture] = useState<TimelineState[]>([]);
  const [playhead, setPlayhead] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [selection, setSelection] = useState<SelectionTarget>(null);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);
  const [assembling, setAssembling] = useState(false);
  const [assemblingLabel, setAssemblingLabel] = useState('Synchronizing Timeline...');
  const [showExport, setShowExport] = useState(false);
  const [showCheck, setShowCheck] = useState(false);
  const [leftOpen, setLeftOpen] = useState(true);
  const [rightOpen, setRightOpen] = useState(true);
  const [rippleSync, setRippleSync] = useState(true);
  const [previewFullView, setPreviewFullView] = useState(false);

  const handleAutoAssemble = async () => {
    setAssemblingLabel('Auto-Assembling Film & Subtitles...');
    setAssembling(true);
    try {
      const updated = await api.autoAssemble(project.id, 'both');
      setTimeline(updated.timeline);
      setPlayhead(0);
      setSelection(null);
      await onRefreshAll();
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    } finally {
      setAssembling(false);
    }
  };

  const handleSyncNewClips = async () => {
    setAssemblingLabel('Adding New Film Clips & Subtitles...');
    setAssembling(true);
    try {
      const res = await api.syncNewClips(project.id);
      if (res.addedCount > 0) {
        setTimeline(res.project.timeline);
      }
      await onRefreshAll();
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    } finally {
      setAssembling(false);
    }
  };

  const handleResyncAll = async () => {
    setAssemblingLabel('Re-Syncing All Clips, Subtitles & Overlays...');
    setAssembling(true);
    try {
      const updated = await api.resyncAll(project.id, timeline);
      commit(() => updated.timeline);
      await onRefreshAll();
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    } finally {
      setAssembling(false);
    }
  };

  // Detect any newly dropped video clips in episodes/<ep>/clips/ not yet on the timeline
  const newEpisodeClipsCount = useMemo(() => {
    if (!project.episodeCode) return 0;
    const prefix = `episodes/${project.episodeCode.toLowerCase()}/clips/`;
    const onTimeline = new Set(timeline.videoClips.map((c) => c.mediaId));
    return media.filter(
      (m) => m.kind === 'video' && m.relativePath.toLowerCase().startsWith(prefix) && !onTimeline.has(m.id)
    ).length;
  }, [media, project.episodeCode, timeline.videoClips]);

  // Sync if user switches project
  useEffect(() => {
    setTimeline(project.timeline);
    setHistory([]);
    setFuture([]);
    setPlayhead(0);
    setIsPlaying(false);
    setSelection(null);
  }, [project.id]);

  const mediaMap = useMemo(() => {
    const m = new Map<string, MediaAsset>();
    for (const item of media) m.set(item.id, item);
    return m;
  }, [media]);

  const { placed, totalDuration } = useMemo(
    () => computePlacedVideoClips(timeline),
    [timeline]
  );

  // Commit state change with Undo history (+ automatic Ripple Sync when enabled)
  const commit = useCallback(
    (updater: (prev: TimelineState) => TimelineState) => {
      setTimeline((prev) => {
        const rawNext = updater(prev);
        const next = rippleSync ? rippleSyncTimeline(prev, rawNext) : rawNext;
        setHistory((h) => [...h.slice(-39), prev]);
        setFuture([]);
        return next;
      });
    },
    [rippleSync]
  );

  // Live update without pushing every drag pixel to undo stack (+ Ripple Sync on live trim!)
  const updateLive = useCallback(
    (updater: (prev: TimelineState) => TimelineState) => {
      setTimeline((prev) => {
        const rawNext = updater(prev);
        return rippleSync ? rippleSyncTimeline(prev, rawNext) : rawNext;
      });
    },
    [rippleSync]
  );

  const handleUndo = useCallback(() => {
    setHistory((h) => {
      if (h.length === 0) return h;
      const prev = h[h.length - 1];
      setFuture((f) => [timeline, ...f]);
      setTimeline(prev);
      return h.slice(0, -1);
    });
  }, [timeline]);

  const handleRedo = useCallback(() => {
    setFuture((f) => {
      if (f.length === 0) return f;
      const next = f[0];
      setHistory((h) => [...h, timeline]);
      setTimeline(next);
      return f.slice(1);
    });
  }, [timeline]);

  // Save timeline to local backend
  const handleSave = useCallback(async () => {
    setSaving(true);
    try {
      await api.updateProject(project.id, { timeline, status: 'editing' });
      setSavedFlag(true);
      setTimeout(() => setSavedFlag(false), 1600);
    } finally {
      setSaving(false);
    }
  }, [project.id, timeline]);

  // Auto-save debounced after edits
  const saveTimerRef = useRef<number | null>(null);
  useEffect(() => {
    if (history.length === 0) return;
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      api.updateProject(project.id, { timeline }).catch(() => {});
    }, 1500);
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    };
  }, [timeline, history.length, project.id]);

  // Playback loop via requestAnimationFrame
  const lastFrameRef = useRef<number | null>(null);
  useEffect(() => {
    if (!isPlaying) {
      lastFrameRef.current = null;
      return;
    }
    let rafId = 0;
    const tick = (now: number) => {
      if (lastFrameRef.current === null) lastFrameRef.current = now;
      const dt = (now - lastFrameRef.current) / 1000;
      lastFrameRef.current = now;

      setPlayhead((prev) => {
        const next = prev + dt;
        if (totalDuration > 0 && next >= totalDuration) {
          setIsPlaying(false);
          return totalDuration;
        }
        return next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, totalDuration]);

  // Actions
  const addVideoClip = useCallback(
    (asset: MediaAsset) => {
      const clip: VideoClip = {
        id: `v-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        mediaId: asset.id,
        name: asset.name,
        thumbnailUrl: asset.thumbnailUrl,
        sourceDuration: asset.duration || 5,
        trimStart: 0,
        trimEnd: asset.duration || 5,
        speed: 1,
        volume: 1,
        muted: false,
        hasAudio: asset.hasAudio,
        filters: {
          preset: 'none',
          brightness: 0,
          contrast: 1,
          saturation: 1,
          vignette: false
        }
      };
      commit((t) => ({ ...t, videoClips: [...t.videoClips, clip] }));
      setSelection({ type: 'video', id: clip.id });
    },
    [commit]
  );

  const addAudioClip = useCallback(
    (asset: MediaAsset) => {
      const ac: AudioClip = {
        id: `a-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        mediaId: asset.id,
        name: asset.name,
        sourceDuration: asset.duration || 10,
        start: Math.round(playhead * 10) / 10,
        trimStart: 0,
        trimEnd: asset.duration || 10,
        volume: 0.25,
        muted: false
      };
      commit((t) => ({ ...t, audioClips: [...t.audioClips, ac] }));
      setSelection({ type: 'audio', id: ac.id });
    },
    [commit, playhead]
  );

  const addImageOverlay = useCallback(
    (asset: MediaAsset) => {
      const start = Math.round(playhead * 10) / 10;
      const ov: OverlayItem = {
        id: `ov-${Date.now()}`,
        kind: 'image',
        label: asset.name,
        text: '',
        mediaId: asset.id,
        start,
        end: start + 4,
        x: 82,
        y: 18,
        scale: 22,
        fontSize: 32,
        color: '#FFFFFF',
        bgColor: '#000000',
        bgOpacity: 0,
        opacity: 0.95,
        animation: 'fade'
      };
      commit((t) => ({ ...t, overlays: [...t.overlays, ov] }));
      setSelection({ type: 'overlay', id: ov.id });
    },
    [commit, playhead]
  );

  const addOverlay = useCallback(
    (ov: OverlayItem) => {
      commit((t) => ({ ...t, overlays: [...t.overlays, ov] }));
      setSelection({ type: 'overlay', id: ov.id });
    },
    [commit]
  );

  const splitVideoClipAtPlayhead = useCallback(
    (targetId?: string) => {
      const p = targetId
        ? placed.find((x) => x.clip.id === targetId)
        : placed.find((x) => playhead > x.start + 0.15 && playhead < x.end - 0.15);

      if (!p) return;
      if (playhead <= p.start + 0.15 || playhead >= p.end - 0.15) return;

      const splitSourceTime =
        p.clip.trimStart + (playhead - p.start) * (p.clip.speed || 1);

      const firstPart: VideoClip = {
        ...p.clip,
        trimEnd: Math.round(splitSourceTime * 100) / 100
      };
      const secondPart: VideoClip = {
        ...p.clip,
        id: `v-${Date.now()}-split`,
        name: `${p.clip.name} (2)`,
        trimStart: Math.round(splitSourceTime * 100) / 100
      };

      commit((t) => {
        const idx = t.videoClips.findIndex((c) => c.id === p.clip.id);
        if (idx === -1) return t;
        const copy = [...t.videoClips];
        copy.splice(idx, 1, firstPart, secondPart);
        return { ...t, videoClips: copy };
      });
      setSelection({ type: 'video', id: secondPart.id });
    },
    [placed, playhead, commit]
  );

  const deleteSelected = useCallback(() => {
    if (!selection) return;
    if (selection.type === 'video') {
      commit((t) => ({
        ...t,
        videoClips: t.videoClips.filter((c) => c.id !== selection.id)
      }));
    } else if (selection.type === 'video_multi') {
      const idSet = new Set(selection.ids);
      commit((t) => ({
        ...t,
        videoClips: t.videoClips.filter((c) => !idSet.has(c.id))
      }));
    } else if (selection.type === 'overlay') {
      commit((t) => ({
        ...t,
        overlays: t.overlays.filter((o) => o.id !== selection.id)
      }));
    } else if (selection.type === 'caption') {
      commit((t) => ({
        ...t,
        captions: t.captions.filter((c) => c.id !== selection.id)
      }));
    } else if (selection.type === 'audio') {
      commit((t) => ({
        ...t,
        audioClips: t.audioClips.filter((a) => a.id !== selection.id)
      }));
    } else if (selection.type === 'transition') {
      commit((t) => {
        const nextTr = { ...t.transitions };
        delete nextTr[selection.afterClipId];
        return { ...t, transitions: nextTr };
      });
    }
    setSelection(null);
  }, [selection, commit]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if (e.key === 'c' || e.key === 'C') {
        splitVideoClipAtPlayhead();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        deleteSelected();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        if (timeline.videoClips.length === 1) {
          setSelection({ type: 'video', id: timeline.videoClips[0].id });
        } else if (timeline.videoClips.length > 1) {
          setSelection({ type: 'video_multi', ids: timeline.videoClips.map((c) => c.id) });
        }
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'ArrowLeft') {
        setPlayhead((p) => Math.max(0, Math.round((p - 1 / timeline.fps) * 100) / 100));
      } else if (e.key === 'ArrowRight') {
        setPlayhead((p) => Math.min(totalDuration, Math.round((p + 1 / timeline.fps) * 100) / 100));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [splitVideoClipAtPlayhead, deleteSelected, handleUndo, handleRedo, timeline.fps, totalDuration]);

  return (
    <div className="nle-root" style={{ position: 'relative' }}>
      <LoadingOverlay
        open={assembling}
        title={assemblingLabel}
        subtitle="Aligning dialogue to audio, updating chapter overlays, and verifying all timeline components."
        steps={[
          { label: 'Scan scripts & detect clip speech intervals', active: assembling },
          { label: 'Sync video clips, captions & chapter overlays', active: assembling },
          { label: 'Verify timeline & preview components', active: assembling }
        ]}
      />
      {/* Editor Sub-Header */}
      <div className="nle-subbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn btn-sm" onClick={onBackToDashboard}>
            <ArrowLeft size={13} /> Projects
          </button>
          <button
            className={`btn btn-icon btn-sm ${!leftOpen ? 'btn-teal' : ''}`}
            onClick={() => setLeftOpen((o) => !o)}
            title={leftOpen ? 'Minimize Left Sidebar' : 'Expand Left Sidebar'}
          >
            {leftOpen ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
          </button>
          <strong style={{ fontSize: 13 }}>{project.name}</strong>
          <select
            value={timeline.aspectRatio}
            onChange={(e) =>
              commit((t) => ({ ...t, aspectRatio: e.target.value as TimelineState['aspectRatio'] }))
            }
            style={{ width: 95, padding: '3px 6px', fontSize: 11.5 }}
          >
            <option value="16:9">16:9 Wide</option>
            <option value="9:16">9:16 Shorts</option>
            <option value="1:1">1:1 Square</option>
          </select>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button className="btn btn-icon btn-sm" disabled={history.length === 0} onClick={handleUndo} title="Undo (Ctrl+Z)">
            <Undo2 size={13} />
          </button>
          <button className="btn btn-icon btn-sm" disabled={future.length === 0} onClick={handleRedo} title="Redo (Ctrl+Y)">
            <Redo2 size={13} />
          </button>
          {newEpisodeClipsCount > 0 && (
            <button
              className="btn btn-primary btn-sm"
              onClick={handleSyncNewClips}
              disabled={assembling}
              title="Append only the newly detected clips (keeps all your existing edits, BGM & caption styles)"
            >
              <Sparkles size={13} />
              +{newEpisodeClipsCount} New Clip{newEpisodeClipsCount > 1 ? 's' : ''} → Append
            </button>
          )}
          <button
            className="btn btn-sm"
            onClick={() => setShowCheck(true)}
            title="Check scripts, filenames, files and captions for problems"
          >
            Check
          </button>
          <button
            className="btn btn-sm"
            onClick={handleResyncAll}
            disabled={assembling || timeline.videoClips.length === 0}
            title="Keep your current cuts, trims & BGM — re-sync every caption & overlay to each clip's current trimmed audio"
          >
            Re-Sync All
          </button>
          <button
            className="btn btn-teal btn-sm"
            onClick={handleAutoAssemble}
            disabled={assembling}
            title="Rebuild full episode cut from all clips in order (preserves your BGM and caption styling)"
          >
            <Sparkles size={13} />
            {assembling ? 'Assembling...' : 'Auto-Assemble'}
          </button>
          <button className="btn btn-sm" onClick={handleSave} disabled={saving}>
            {savedFlag ? <Check size={13} color="var(--green)" /> : <Save size={13} />}
            {savedFlag ? 'Saved' : 'Save'}
          </button>
          <button
            className="btn btn-primary btn-sm"
            disabled={timeline.videoClips.length === 0}
            onClick={() => setShowExport(true)}
          >
            <Film size={13} /> Export Movie
          </button>
          <button
            className={`btn btn-icon btn-sm ${!rightOpen ? 'btn-teal' : ''}`}
            onClick={() => setRightOpen((o) => !o)}
            title={rightOpen ? 'Minimize Right Inspector' : 'Expand Right Inspector'}
          >
            {rightOpen ? <PanelRightClose size={14} /> : <PanelRightOpen size={14} />}
          </button>
        </div>
      </div>

      {/* Upper 3-Column Studio Workspace */}
      <div
        className="nle-upper"
        style={{
          gridTemplateColumns: `${leftOpen ? '312px' : '0px'} 1fr ${rightOpen ? '300px' : '0px'}`
        }}
      >
        <MediaBin
          projectId={project.id}
          media={media}
          timeline={timeline}
          playhead={playhead}
          selectedVideoClipId={selection?.type === 'video' ? selection.id : null}
          onRefreshMedia={onRefreshAll}
          onAddVideoClip={addVideoClip}
          onAddAudioClip={addAudioClip}
          onAddImageOverlay={addImageOverlay}
          onAddOverlay={addOverlay}
          onApplyTransitionAll={(type: TransitionType, duration: number) => {
            commit((t) => {
              const nextTr: Record<string, TransitionConfig> = {};
              for (let i = 0; i < t.videoClips.length - 1; i++) {
                nextTr[t.videoClips[i].id] = { type, duration };
              }
              return { ...t, transitions: nextTr };
            });
          }}
          onApplyFilterPreset={(preset: ClipFilters['preset']) => {
            commit((t) => ({
              ...t,
              videoClips: t.videoClips.map((c) => {
                if (selection?.type === 'video' && c.id !== selection.id) return c;
                if (selection?.type === 'video_multi' && !selection.ids.includes(c.id)) return c;
                return { ...c, filters: { ...c.filters, preset } };
              })
            }));
          }}
          onAddCaption={(cap: CaptionItem) => {
            commit((t) => ({ ...t, captions: [...t.captions, cap] }));
            setSelection({ type: 'caption', id: cap.id });
          }}
          onImportCaptions={(caps: CaptionItem[]) => {
            commit((t) => ({ ...t, captions: caps }));
          }}
          onUpdateCaptionStyle={(patch: Partial<CaptionStyle>) =>
            commit((t) => ({ ...t, captionStyle: { ...t.captionStyle, ...patch } }))
          }
          onSelectCaption={(id) => {
            const cap = timeline.captions.find((c) => c.id === id);
            if (cap) setPlayhead(cap.start + 0.05);
            setSelection({ type: 'caption', id });
          }}
        />

        <PreviewPlayer
          timeline={timeline}
          mediaMap={mediaMap}
          playhead={playhead}
          isPlaying={isPlaying}
          selection={selection}
          fullView={previewFullView}
          onToggleFullView={() => setPreviewFullView((v) => !v)}
          onTogglePlay={() => {
            if (!isPlaying && totalDuration > 0 && playhead >= totalDuration - 0.05) {
              setPlayhead(0);
            }
            setIsPlaying((p) => !p);
          }}
          onSeek={(t) => {
            setIsPlaying(false);
            setPlayhead(Math.max(0, t));
          }}
          onSelectOverlay={(id) => setSelection({ type: 'overlay', id })}
          onMoveOverlay={(id, x, y) => {
            updateLive((t) => ({
              ...t,
              overlays: t.overlays.map((o) => (o.id === id ? { ...o, x, y } : o))
            }));
          }}
        />

        <Inspector
          timeline={timeline}
          media={media}
          playhead={playhead}
          selection={selection}
          onUpdateVideoClip={(id, patch) =>
            commit((t) => ({
              ...t,
              videoClips: t.videoClips.map((c) => (c.id === id ? { ...c, ...patch } : c))
            }))
          }
          onUpdateVideoClipsBatch={(ids, updater) => {
            const set = new Set(ids);
            commit((t) => ({
              ...t,
              videoClips: t.videoClips.map((c) => (set.has(c.id) ? updater(c) : c))
            }));
          }}
          onDeleteVideoClips={(ids) => {
            const set = new Set(ids);
            commit((t) => ({
              ...t,
              videoClips: t.videoClips.filter((c) => !set.has(c.id))
            }));
            setSelection(null);
          }}
          onDeleteVideoClip={(id) => {
            commit((t) => ({ ...t, videoClips: t.videoClips.filter((c) => c.id !== id) }));
            setSelection(null);
          }}
          onSplitVideoClip={(id) => splitVideoClipAtPlayhead(id)}
          onUpdateTransition={(afterClipId, cfg) =>
            commit((t) => ({
              ...t,
              transitions: { ...t.transitions, [afterClipId]: cfg }
            }))
          }
          onUpdateOverlay={(id, patch) =>
            commit((t) => ({
              ...t,
              overlays: t.overlays.map((o) => (o.id === id ? { ...o, ...patch } : o))
            }))
          }
          onDeleteOverlay={(id) => {
            commit((t) => ({ ...t, overlays: t.overlays.filter((o) => o.id !== id) }));
            setSelection(null);
          }}
          onUpdateCaption={(id, patch) =>
            commit((t) => ({
              ...t,
              captions: t.captions.map((c) => (c.id === id ? { ...c, ...patch } : c))
            }))
          }
          onDeleteCaption={(id) => {
            commit((t) => ({ ...t, captions: t.captions.filter((c) => c.id !== id) }));
            setSelection(null);
          }}
          onUpdateCaptionStyle={(patch: Partial<CaptionStyle>) =>
            commit((t) => ({ ...t, captionStyle: { ...t.captionStyle, ...patch } }))
          }
          onUpdateAudioClip={(id, patch) =>
            commit((t) => ({
              ...t,
              audioClips: t.audioClips.map((a) => (a.id === id ? { ...a, ...patch } : a))
            }))
          }
          onDeleteAudioClip={(id) => {
            commit((t) => ({ ...t, audioClips: t.audioClips.filter((a) => a.id !== id) }));
            setSelection(null);
          }}
        />
      </div>

      {/* Bottom Multi-Track Timeline */}
      <Timeline
        timeline={timeline}
        playhead={playhead}
        selection={selection}
        rippleSync={rippleSync}
        onToggleRippleSync={() => setRippleSync((r) => !r)}
        onSeek={(t) => {
          setIsPlaying(false);
          setPlayhead(Math.max(0, t));
        }}
        onSelect={setSelection}
        onSplitAtPlayhead={() => splitVideoClipAtPlayhead()}
        onDeleteSelected={deleteSelected}
        onReorderVideo={(index, delta) => {
          commit((t) => {
            const arr = [...t.videoClips];
            const target = index + delta;
            if (target < 0 || target >= arr.length) return t;
            [arr[index], arr[target]] = [arr[target], arr[index]];
            return { ...t, videoClips: arr };
          });
        }}
        onTrimVideo={(id, trimStart, trimEnd) =>
          updateLive((t) => ({
            ...t,
            videoClips: t.videoClips.map((c) =>
              c.id === id ? { ...c, trimStart, trimEnd } : c
            )
          }))
        }
        onMoveItemRange={(kind, id, start, end) =>
          updateLive((t) =>
            kind === 'overlay'
              ? { ...t, overlays: t.overlays.map((o) => (o.id === id ? { ...o, start, end } : o)) }
              : { ...t, captions: t.captions.map((c) => (c.id === id ? { ...c, start, end } : c)) }
          )
        }
      />

      {showCheck && <CheckModal projectId={project.id} onClose={() => setShowCheck(false)} />}

      {showExport && (
        <ExportModal
          project={project}
          timeline={timeline}
          onClose={() => setShowExport(false)}
          onExportComplete={onRefreshAll}
        />
      )}
    </div>
  );
};
