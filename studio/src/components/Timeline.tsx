import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Layers,
  Music,
  Scissors,
  Subtitles,
  Trash2,
  Video,
  Wand2,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import type { SelectionTarget, TimelineState } from '../types';
import { computePlacedVideoClips, formatShortSec } from '../utils/timelineMath';

interface TimelineProps {
  timeline: TimelineState;
  playhead: number;
  selection: SelectionTarget;
  rippleSync: boolean;
  onToggleRippleSync: () => void;
  onSeek: (time: number) => void;
  onSelect: (sel: SelectionTarget) => void;
  onSplitAtPlayhead: () => void;
  onDeleteSelected: () => void;
  onReorderVideo: (index: number, delta: -1 | 1) => void;
  onTrimVideo: (id: string, trimStart: number, trimEnd: number) => void;
  onMoveItemRange: (kind: 'overlay' | 'caption', id: string, start: number, end: number) => void;
}

export const Timeline: React.FC<TimelineProps> = ({
  timeline,
  playhead,
  selection,
  rippleSync,
  onToggleRippleSync,
  onSeek,
  onSelect,
  onSplitAtPlayhead,
  onDeleteSelected,
  onReorderVideo,
  onTrimVideo,
  onMoveItemRange
}) => {
  const [pxPerSec, setPxPerSec] = useState(14);
  const scrollRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement>(null);

  const { placed, totalDuration } = useMemo(
    () => computePlacedVideoClips(timeline),
    [timeline]
  );

  const displayDuration = Math.max(totalDuration + 10, 30);
  const canvasWidth = Math.max(700, Math.ceil(displayDuration * pxPerSec));

  const handleFitZoom = () => {
    const viewW = scrollRef.current?.clientWidth || 900;
    const fit = Math.max(2, Math.min(120, Math.floor((viewW - 40) / Math.max(10, totalDuration + 4))));
    setPxPerSec(fit);
  };

  const seekFromClientX = (clientX: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return;
    const x = Math.max(0, clientX - rect.left);
    onSeek(Math.round((x / pxPerSec) * 100) / 100);
  };

  const startScrub = (e: React.MouseEvent) => {
    seekFromClientX(e.clientX);
    const onMove = (ev: MouseEvent) => seekFromClientX(ev.clientX);
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startTrimVideo = (
    e: React.MouseEvent,
    clipId: string,
    edge: 'left' | 'right',
    origTrimStart: number,
    origTrimEnd: number,
    sourceDuration: number,
    speed: number
  ) => {
    e.stopPropagation();
    const startX = e.clientX;
    const onMove = (ev: MouseEvent) => {
      const dxSec = ((ev.clientX - startX) / pxPerSec) * (speed || 1);
      if (edge === 'left') {
        const nextStart = Math.max(0, Math.min(origTrimEnd - 0.3, origTrimStart + dxSec));
        onTrimVideo(clipId, Math.round(nextStart * 100) / 100, origTrimEnd);
      } else {
        const nextEnd = Math.min(sourceDuration, Math.max(origTrimStart + 0.3, origTrimEnd + dxSec));
        onTrimVideo(clipId, origTrimStart, Math.round(nextEnd * 100) / 100);
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  const startDragBlock = (
    e: React.MouseEvent,
    kind: 'overlay' | 'caption',
    id: string,
    mode: 'move' | 'left' | 'right',
    origStart: number,
    origEnd: number
  ) => {
    e.stopPropagation();
    const startX = e.clientX;
    const dur = origEnd - origStart;
    const onMove = (ev: MouseEvent) => {
      const dt = (ev.clientX - startX) / pxPerSec;
      if (mode === 'move') {
        const ns = Math.max(0, origStart + dt);
        onMoveItemRange(kind, id, Math.round(ns * 100) / 100, Math.round((ns + dur) * 100) / 100);
      } else if (mode === 'left') {
        const ns = Math.max(0, Math.min(origEnd - 0.25, origStart + dt));
        onMoveItemRange(kind, id, Math.round(ns * 100) / 100, origEnd);
      } else {
        const ne = Math.max(origStart + 0.25, origEnd + dt);
        onMoveItemRange(kind, id, origStart, Math.round(ne * 100) / 100);
      }
    };
    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  };

  // Ruler ticks adapt smoothly from 2px/s (full 8-min view) up to 120px/s (frame view)
  const tickStep =
    pxPerSec >= 60 ? 1 :
    pxPerSec >= 30 ? 2 :
    pxPerSec >= 15 ? 5 :
    pxPerSec >= 8 ? 10 :
    pxPerSec >= 4 ? 15 : 30;
  const ticks: number[] = [];
  for (let t = 0; t <= displayDuration; t += tickStep) ticks.push(t);

  const selectedVideoIds = useMemo(() => {
    if (selection?.type === 'video') return new Set([selection.id]);
    if (selection?.type === 'video_multi') return new Set(selection.ids);
    return new Set<string>();
  }, [selection]);

  const selectedVideoIdx =
    selection?.type === 'video'
      ? timeline.videoClips.findIndex((c) => c.id === selection.id)
      : -1;

  const handleVideoClick = (e: React.MouseEvent, clipId: string, idx: number) => {
    e.stopPropagation();
    if (e.shiftKey && selectedVideoIds.size > 0) {
      const firstSelIdx = timeline.videoClips.findIndex((c) => selectedVideoIds.has(c.id));
      const lo = Math.min(firstSelIdx, idx);
      const hi = Math.max(firstSelIdx, idx);
      const rangeIds = timeline.videoClips.slice(lo, hi + 1).map((c) => c.id);
      onSelect(rangeIds.length === 1 ? { type: 'video', id: rangeIds[0] } : { type: 'video_multi', ids: rangeIds });
    } else if (e.ctrlKey || e.metaKey) {
      const next = new Set(selectedVideoIds);
      if (next.has(clipId)) next.delete(clipId);
      else next.add(clipId);
      const arr = [...next];
      if (arr.length === 0) onSelect(null);
      else if (arr.length === 1) onSelect({ type: 'video', id: arr[0] });
      else onSelect({ type: 'video_multi', ids: arr });
    } else {
      onSelect({ type: 'video', id: clipId });
    }
  };

  const handleSelectAllClips = () => {
    if (timeline.videoClips.length === 0) return;
    if (timeline.videoClips.length === 1) {
      onSelect({ type: 'video', id: timeline.videoClips[0].id });
    } else {
      onSelect({ type: 'video_multi', ids: timeline.videoClips.map((c) => c.id) });
    }
  };

  return (
    <div className="timeline-root">
      {/* Toolbar */}
      <div className="timeline-toolbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className={`btn btn-sm ${selectedVideoIds.size === timeline.videoClips.length && timeline.videoClips.length > 0 ? 'btn-teal' : ''}`}
            disabled={timeline.videoClips.length === 0}
            onClick={handleSelectAllClips}
            title="Select all video clips for batch editing (Ctrl+A). Tip: Shift+Click or Ctrl+Click to pick multiple clips."
          >
            Select All ({timeline.videoClips.length})
          </button>
          {selectedVideoIds.size > 1 && (
            <span className="pill pill-editing" style={{ fontSize: 10.5 }}>
              {selectedVideoIds.size} clips selected
            </span>
          )}
          <button className="btn btn-sm" onClick={onSplitAtPlayhead} title="Split selected video clip at playhead (C)">
            <Scissors size={12} /> Split
          </button>
          <button
            className={`btn btn-sm ${rippleSync ? 'btn-teal' : ''}`}
            onClick={onToggleRippleSync}
            title="When ON, trimming, splitting, deleting, or reordering clips automatically shifts & syncs all captions and overlays to stay locked to their video frames."
          >
            Ripple Sync: {rippleSync ? 'ON' : 'OFF'}
          </button>
          <button
            className="btn btn-sm"
            disabled={selectedVideoIdx <= 0}
            onClick={() => selectedVideoIdx > 0 && onReorderVideo(selectedVideoIdx, -1)}
            title="Move clip earlier"
          >
            <ArrowLeft size={12} />
          </button>
          <button
            className="btn btn-sm"
            disabled={selectedVideoIdx < 0 || selectedVideoIdx >= timeline.videoClips.length - 1}
            onClick={() => selectedVideoIdx >= 0 && onReorderVideo(selectedVideoIdx, 1)}
            title="Move clip later"
          >
            <ArrowRight size={12} />
          </button>
          <button
            className="btn btn-sm btn-danger"
            disabled={!selection}
            onClick={onDeleteSelected}
            title="Delete selected item (Del)"
          >
            <Trash2 size={12} /> Delete
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button className="btn btn-sm" onClick={handleFitZoom} title="Zoom to fit entire movie">
            Fit All
          </button>
          <button className="btn btn-icon btn-sm" onClick={() => setPxPerSec((z) => Math.max(2, Math.round(z * 0.7)))}>
            <ZoomOut size={12} />
          </button>
          <input
            type="range"
            min={2}
            max={120}
            value={pxPerSec}
            onChange={(e) => setPxPerSec(Number(e.target.value))}
            style={{ width: 105 }}
          />
          <button className="btn btn-icon btn-sm" onClick={() => setPxPerSec((z) => Math.min(120, Math.round(z * 1.4 + 1)))}>
            <ZoomIn size={12} />
          </button>
        </div>
      </div>

      {/* Tracks + Scrollable Lanes */}
      <div className="timeline-body">
        <div className="track-headers">
          <div className="track-header-spacer">TIMECODE</div>
          <div className="track-header" style={{ height: 42 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--teal)' }}>
              <Subtitles size={13} /> T1 Captions
            </span>
          </div>
          <div className="track-header" style={{ height: 44 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--purple)' }}>
              <Layers size={13} /> O1 Overlays
            </span>
          </div>
          <div className="track-header" style={{ height: 68 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--blue)' }}>
              <Video size={13} /> V1 Video
            </span>
          </div>
          <div className="track-header" style={{ height: 46 }}>
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--green)' }}>
              <Music size={13} /> A1 Audio
            </span>
          </div>
        </div>

        <div ref={scrollRef} className="track-lanes-scroll">
          <div ref={canvasRef} className="timeline-canvas" style={{ width: canvasWidth }}>
            {/* Time Ruler */}
            <div className="time-ruler" onMouseDown={startScrub}>
              {ticks.map((t) => (
                <div key={t} className="ruler-tick" style={{ left: t * pxPerSec }}>
                  {formatShortSec(t)}
                </div>
              ))}
            </div>

            {/* T1: Captions Lane */}
            <div className="track-lane" style={{ height: 42 }} onClick={() => onSelect(null)}>
              {timeline.captions.map((cap) => {
                const isSel = selection?.type === 'caption' && selection.id === cap.id;
                const left = cap.start * pxPerSec;
                const width = Math.max(20, (cap.end - cap.start) * pxPerSec);
                return (
                  <div
                    key={cap.id}
                    className={`tl-item tl-caption ${isSel ? 'selected' : ''}`}
                    style={{ left, width }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect({ type: 'caption', id: cap.id });
                    }}
                    onMouseDown={(e) => startDragBlock(e, 'caption', cap.id, 'move', cap.start, cap.end)}
                  >
                    <div
                      className="trim-handle trim-handle-left"
                      onMouseDown={(e) => startDragBlock(e, 'caption', cap.id, 'left', cap.start, cap.end)}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {cap.locked ? '🔒 ' : ''}{cap.text}
                    </span>
                    <div
                      className="trim-handle trim-handle-right"
                      onMouseDown={(e) => startDragBlock(e, 'caption', cap.id, 'right', cap.start, cap.end)}
                    />
                  </div>
                );
              })}
            </div>

            {/* O1: Overlays Lane */}
            <div className="track-lane" style={{ height: 44 }} onClick={() => onSelect(null)}>
              {timeline.overlays.map((ov) => {
                const isSel = selection?.type === 'overlay' && selection.id === ov.id;
                const left = ov.start * pxPerSec;
                const width = Math.max(24, (ov.end - ov.start) * pxPerSec);
                return (
                  <div
                    key={ov.id}
                    className={`tl-item tl-overlay ${isSel ? 'selected' : ''}`}
                    style={{ left, width }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect({ type: 'overlay', id: ov.id });
                    }}
                    onMouseDown={(e) => startDragBlock(e, 'overlay', ov.id, 'move', ov.start, ov.end)}
                  >
                    <div
                      className="trim-handle trim-handle-left"
                      onMouseDown={(e) => startDragBlock(e, 'overlay', ov.id, 'left', ov.start, ov.end)}
                    />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {ov.text || ov.label}
                    </span>
                    <div
                      className="trim-handle trim-handle-right"
                      onMouseDown={(e) => startDragBlock(e, 'overlay', ov.id, 'right', ov.start, ov.end)}
                    />
                  </div>
                );
              })}
            </div>

            {/* V1: Video Clips Lane + Transition Badges */}
            <div className="track-lane" style={{ height: 68 }} onClick={() => onSelect(null)}>
              {placed.map((p, idx) => {
                const isSel = selectedVideoIds.has(p.clip.id);
                const left = p.start * pxPerSec;
                const width = Math.max(32, p.duration * pxPerSec);
                const hasNext = idx < placed.length - 1;
                const tr = timeline.transitions[p.clip.id];
                const trActive = tr && tr.type !== 'none';
                const trSel = selection?.type === 'transition' && selection.afterClipId === p.clip.id;

                return (
                  <React.Fragment key={p.clip.id}>
                    <div
                      className={`tl-item tl-video ${isSel ? 'selected' : ''}`}
                      style={{ left, width, gap: 8 }}
                      onClick={(e) => handleVideoClick(e, p.clip.id, idx)}
                    >
                      <div
                        className="trim-handle trim-handle-left"
                        onMouseDown={(e) =>
                          startTrimVideo(
                            e,
                            p.clip.id,
                            'left',
                            p.clip.trimStart,
                            p.clip.trimEnd,
                            p.clip.sourceDuration,
                            p.clip.speed
                          )
                        }
                      />
                      {p.clip.thumbnailUrl && width > 85 && (
                        <img
                          src={p.clip.thumbnailUrl}
                          alt=""
                          style={{
                            height: 44,
                            width: 66,
                            objectFit: 'cover',
                            borderRadius: 3,
                            flexShrink: 0,
                            opacity: 0.9
                          }}
                        />
                      )}
                      <div style={{ overflow: 'hidden' }}>
                        <div style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 600 }}>
                          {p.clip.name}
                        </div>
                        <div style={{ fontSize: 10, opacity: 0.75, fontFamily: 'var(--font-mono)' }}>
                          {p.duration.toFixed(1)}s {p.clip.speed !== 1 ? `• ${p.clip.speed}x` : ''}
                        </div>
                      </div>
                      <div
                        className="trim-handle trim-handle-right"
                        onMouseDown={(e) =>
                          startTrimVideo(
                            e,
                            p.clip.id,
                            'right',
                            p.clip.trimStart,
                            p.clip.trimEnd,
                            p.clip.sourceDuration,
                            p.clip.speed
                          )
                        }
                      />
                    </div>

                    {hasNext && (
                      <button
                        className={`transition-badge ${trActive ? 'active' : ''} ${trSel ? 'selected' : ''}`}
                        style={{ left: p.end * pxPerSec }}
                        title={trActive ? `Transition: ${tr.type} (${tr.duration}s)` : 'Add Transition'}
                        onClick={(e) => {
                          e.stopPropagation();
                          onSelect({ type: 'transition', afterClipId: p.clip.id });
                        }}
                      >
                        <Wand2 size={11} />
                      </button>
                    )}
                  </React.Fragment>
                );
              })}
            </div>

            {/* A1: Audio / BGM Lane */}
            <div className="track-lane" style={{ height: 46 }} onClick={() => onSelect(null)}>
              {timeline.audioClips.map((ac) => {
                const isSel = selection?.type === 'audio' && selection.id === ac.id;
                const dur = Math.max(0.5, (ac.trimEnd || ac.sourceDuration) - (ac.trimStart || 0));
                const left = (ac.start || 0) * pxPerSec;
                const width = Math.max(30, dur * pxPerSec);
                return (
                  <div
                    key={ac.id}
                    className={`tl-item tl-audio ${isSel ? 'selected' : ''}`}
                    style={{ left, width }}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelect({ type: 'audio', id: ac.id });
                    }}
                  >
                    <Music size={12} style={{ marginRight: 6, flexShrink: 0 }} />
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {ac.name} ({Math.round(ac.volume * 100)}%)
                    </span>
                  </div>
                );
              })}
            </div>

            {/* Red Playhead */}
            <div className="playhead-line" style={{ left: playhead * pxPerSec }}>
              <div className="playhead-head" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
