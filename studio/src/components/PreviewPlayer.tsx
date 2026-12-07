import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Grid,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
  ZoomIn,
  ZoomOut
} from 'lucide-react';
import type { MediaAsset, OverlayItem, SelectionTarget, TimelineState } from '../types';
import {
  buildCssFilter,
  computePlacedVideoClips,
  formatTimecode
} from '../utils/timelineMath';

interface PreviewPlayerProps {
  timeline: TimelineState;
  mediaMap: Map<string, MediaAsset>;
  playhead: number;
  isPlaying: boolean;
  selection: SelectionTarget;
  fullView?: boolean;
  onToggleFullView?: () => void;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onSelectOverlay: (id: string) => void;
  onMoveOverlay: (id: string, x: number, y: number) => void;
}

function hexToRgba(hex: string, alpha: number): string {
  const c = (hex || '#000000').replace('#', '');
  const r = parseInt(c.slice(0, 2) || '00', 16);
  const g = parseInt(c.slice(2, 4) || '00', 16);
  const b = parseInt(c.slice(4, 6) || '00', 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export const PreviewPlayer: React.FC<PreviewPlayerProps> = ({
  timeline,
  mediaMap,
  playhead,
  isPlaying,
  selection,
  fullView = false,
  onToggleFullView,
  onTogglePlay,
  onSeek,
  onSelectOverlay,
  onMoveOverlay
}) => {
  const videoRefA = useRef<HTMLVideoElement>(null);
  const videoRefB = useRef<HTMLVideoElement>(null);
  const stageAreaRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const [muted, setMuted] = useState(false);
  const [showSafeZone, setShowSafeZone] = useState(false);
  const [draggingOv, setDraggingOv] = useState<string | null>(null);
  const [stageScale, setStageScale] = useState(0.5);
  const [previewZoom, setPreviewZoom] = useState(1);

  // Reference export canvas dimensions (all font sizes & positions map 1:1 to this)
  const refW = timeline.aspectRatio === '9:16' ? 720 : timeline.aspectRatio === '1:1' ? 720 : 1280;
  const refH = timeline.aspectRatio === '9:16' ? 1280 : 720;

  // Observe monitor stage area so the 16:9/9:16/1:1 frame ALWAYS fits tightly with zero pillarbox drift
  useEffect(() => {
    const el = stageAreaRef.current;
    if (!el) return;
    const recalc = () => {
      const pad = 28;
      const availW = Math.max(160, el.clientWidth - pad);
      const availH = Math.max(90, el.clientHeight - pad);
      const s = Math.min(availW / refW, availH / refH);
      setStageScale(s);
    };
    recalc();
    const ro = new ResizeObserver(recalc);
    ro.observe(el);
    return () => ro.disconnect();
  }, [refW, refH, fullView]);

  const effectiveScale = stageScale * previewZoom;

  const { placed, totalDuration } = useMemo(
    () => computePlacedVideoClips(timeline),
    [timeline]
  );

  // Determine active video clip & optional transition state at current playhead
  const activeState = useMemo(() => {
    for (let i = placed.length - 1; i >= 0; i--) {
      const p = placed[i];
      if (playhead >= p.start && playhead <= p.end) {
        let transitionAlpha = 1;
        let fadeBlackAmount = 0;

        // Check incoming transition from previous clip
        if (i > 0 && placed[i - 1].transitionOut) {
          const prev = placed[i - 1];
          const tr = prev.transitionOut!;
          const overlap = Math.min(tr.duration, prev.duration * 0.45, p.duration * 0.45);
          if (playhead < p.start + overlap) {
            const prog = Math.max(0, Math.min(1, (playhead - p.start) / overlap));
            if (tr.type === 'fadeblack') {
              fadeBlackAmount = prog < 0.5 ? prog * 2 : (1 - prog) * 2;
            } else {
              transitionAlpha = prog;
            }
          }
        }

        // Check outgoing fadeblack
        if (p.transitionOut && p.transitionOut.type === 'fadeblack') {
          const overlap = Math.min(p.transitionOut.duration, p.duration * 0.45);
          if (playhead > p.end - overlap) {
            const prog = (playhead - (p.end - overlap)) / overlap;
            fadeBlackAmount = Math.max(fadeBlackAmount, Math.min(1, prog));
          }
        }

        return {
          placed: p,
          localTime: p.clip.trimStart + (playhead - p.start) * (p.clip.speed || 1),
          transitionAlpha,
          fadeBlackAmount
        };
      }
    }
    return null;
  }, [placed, playhead]);

  const activeMedia = activeState ? mediaMap.get(activeState.placed.clip.mediaId) : undefined;
  const activeSlot: 'A' | 'B' = activeState && activeState.placed.index % 2 === 1 ? 'B' : 'A';
  const prevPlaced = activeState && activeState.placed.index > 0 ? placed[activeState.placed.index - 1] : undefined;
  const nextPlaced = activeState && activeState.placed.index < placed.length - 1 ? placed[activeState.placed.index + 1] : undefined;
  const isDissolvingIn = Boolean(activeState && activeState.transitionAlpha < 0.999 && prevPlaced);
  const standbyPlaced = isDissolvingIn ? prevPlaced : nextPlaced;
  const standbyMedia = standbyPlaced ? mediaMap.get(standbyPlaced.clip.mediaId) : undefined;

  // Sync A/B double-buffered HTML5 <video> elements so cuts never flash black and dissolves cross-fade
  useEffect(() => {
    const activeVid = activeSlot === 'A' ? videoRefA.current : videoRefB.current;
    const standbyVid = activeSlot === 'A' ? videoRefB.current : videoRefA.current;

    if (activeVid && activeState && activeMedia) {
      if (activeVid.dataset.mediaId !== activeMedia.id) {
        activeVid.dataset.mediaId = activeMedia.id;
        activeVid.src = activeMedia.url;
      }
      activeVid.playbackRate = Math.max(0.25, Math.min(4, activeState.placed.clip.speed || 1));
      activeVid.muted = muted || activeState.placed.clip.muted;
      activeVid.volume = Math.min(1, Math.max(0, activeState.placed.clip.volume ?? 1));

      const drift = Math.abs(activeVid.currentTime - activeState.localTime);
      if (drift > (isPlaying ? 0.25 : 0.04)) {
        try {
          activeVid.currentTime = Math.max(0, activeState.localTime);
        } catch {
          // Ignore seek before metadata loaded
        }
      }

      if (isPlaying) {
        activeVid.play().catch(() => {});
      } else {
        activeVid.pause();
      }
    } else {
      videoRefA.current?.pause();
      videoRefB.current?.pause();
    }

    if (standbyVid && standbyPlaced && standbyMedia) {
      if (standbyVid.dataset.mediaId !== standbyMedia.id) {
        standbyVid.dataset.mediaId = standbyMedia.id;
        standbyVid.src = standbyMedia.url;
      }
      standbyVid.muted = true;
      if (isDissolvingIn && activeState) {
        const prevLocal =
          standbyPlaced.clip.trimStart +
          (playhead - standbyPlaced.start) * (standbyPlaced.clip.speed || 1);
        standbyVid.playbackRate = Math.max(0.25, Math.min(4, standbyPlaced.clip.speed || 1));
        if (Math.abs(standbyVid.currentTime - prevLocal) > 0.25) {
          try {
            standbyVid.currentTime = Math.max(0, prevLocal);
          } catch {}
        }
        if (isPlaying) {
          standbyVid.play().catch(() => {});
        } else {
          standbyVid.pause();
        }
      } else {
        // Preload next clip at its trimStart so the cut is instant with zero black flash
        standbyVid.pause();
        const targetStart = Math.max(0, standbyPlaced.clip.trimStart || 0);
        if (Math.abs(standbyVid.currentTime - targetStart) > 0.08) {
          try {
            standbyVid.currentTime = targetStart;
          } catch {}
        }
      }
    } else if (standbyVid) {
      standbyVid.pause();
    }
  }, [activeState, activeMedia, activeSlot, standbyPlaced, standbyMedia, isDissolvingIn, playhead, isPlaying, muted]);

  // Active overlays & captions at playhead
  const activeOverlays = timeline.overlays.filter(
    (ov) => playhead >= ov.start && playhead <= ov.end
  );
  const activeCaptions = timeline.captions.filter(
    (c) => playhead >= c.start && playhead <= c.end
  );

  // Drag overlay directly on stage
  useEffect(() => {
    if (!draggingOv) return;
    const onMove = (e: MouseEvent) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect) return;
      const x = Math.max(5, Math.min(95, ((e.clientX - rect.left) / rect.width) * 100));
      const y = Math.max(5, Math.min(95, ((e.clientY - rect.top) / rect.height) * 100));
      onMoveOverlay(draggingOv, Math.round(x * 10) / 10, Math.round(y * 10) / 10);
    };
    const onUp = () => setDraggingOv(null);
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [draggingOv, onMoveOverlay]);

  const capStyle = timeline.captionStyle;
  const captionPosStyle: React.CSSProperties =
    capStyle.position === 'top'
      ? { top: '4.5%' }
      : capStyle.position === 'center'
      ? { top: '50%', transform: 'translate(-50%, -50%)' }
      : { bottom: '4.5%' };

  // True 1:1 720p reference coordinates (scaled uniformly with the video via stageScale)
  const buildLangBoxCss = (lang: typeof capStyle.primary): React.CSSProperties => {
    const isPill = lang.boxStyle === 'pill';
    const isBar = lang.boxStyle === 'bar';
    const isShadow = lang.boxStyle === 'shadow';
    return {
      fontFamily: lang.fontFamily || 'Noto Sans JP, Inter, sans-serif',
      fontSize: `${lang.fontSize}px`,
      fontWeight: lang.bold ? 700 : 500,
      color: lang.color,
      background:
        isPill || isBar ? hexToRgba(lang.bgColor, lang.bgOpacity) : 'transparent',
      padding: isPill ? '4px 16px' : isBar ? '6px 24px' : '0px 6px',
      borderRadius: isPill ? 8 : isBar ? 3 : 0,
      width: isBar ? '100%' : 'fit-content',
      maxWidth: '100%',
      textShadow: isShadow
        ? '0 3px 12px rgba(0,0,0,0.95), 0 1px 4px rgba(0,0,0,0.95)'
        : lang.outline
        ? '0 2px 6px rgba(0,0,0,0.95), 0 0 3px rgba(0,0,0,0.95), 1.5px 0 3px rgba(0,0,0,0.9), -1.5px 0 3px rgba(0,0,0,0.9)'
        : 'none',
      lineHeight: 1.18,
      whiteSpace: 'pre-wrap'
    };
  };

  const activeJpLines = activeCaptions
    .map((c) => (c.jpText ?? (c.enText ? '' : c.text) ?? '').trim())
    .filter(Boolean);
  const activeEnLines = activeCaptions
    .map((c) => (c.enText ?? '').trim())
    .filter(Boolean);

  const getClipCropTransform = (clip?: typeof timeline.videoClips[number]) => {
    const z = clip?.crop?.zoom ?? 1;
    const x = clip?.crop?.x ?? 0;
    const y = clip?.crop?.y ?? 0;
    if (z === 1 && x === 0 && y === 0) return undefined;
    return `scale(${z}) translate(${x}%, ${y}%)`;
  };

  return (
    <div
      className="monitor-wrap"
      style={
        fullView
          ? {
              position: 'absolute',
              inset: 0,
              zIndex: 45,
              background: 'var(--bg-0, #07090d)'
            }
          : undefined
      }
    >
      <div
        ref={stageAreaRef}
        className="monitor-stage-area"
        style={{ overflow: previewZoom > 1 ? 'auto' : 'hidden' }}
      >
        <div
          ref={stageRef}
          className="monitor-canvas-frame"
          style={{
            width: Math.round(refW * effectiveScale),
            height: Math.round(refH * effectiveScale),
            flexShrink: 0
          }}
        >
          {/* True 1:1 Export-Resolution Composition Layer scaled uniformly to preview */}
          <div
            style={{
              position: 'absolute',
              top: 0,
              left: 0,
              width: refW,
              height: refH,
              transform: `scale(${effectiveScale})`,
              transformOrigin: 'top left',
              overflow: 'hidden',
              background: '#000'
            }}
          >
          {activeMedia ? (
            <>
              <video
                ref={videoRefA}
                className="monitor-video"
                preload="auto"
                playsInline
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: activeSlot === 'A' ? 2 : 1,
                  filter: buildCssFilter(
                    activeSlot === 'A' ? activeState?.placed.clip.filters : standbyPlaced?.clip.filters
                  ),
                  transform: getClipCropTransform(
                    activeSlot === 'A' ? activeState?.placed.clip : standbyPlaced?.clip
                  ),
                  transformOrigin: 'center center',
                  opacity: activeSlot === 'A' ? (activeState?.transitionAlpha ?? 1) : 1
                }}
              />
              <video
                ref={videoRefB}
                className="monitor-video"
                preload="auto"
                playsInline
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: activeSlot === 'B' ? 2 : 1,
                  filter: buildCssFilter(
                    activeSlot === 'B' ? activeState?.placed.clip.filters : standbyPlaced?.clip.filters
                  ),
                  transform: getClipCropTransform(
                    activeSlot === 'B' ? activeState?.placed.clip : standbyPlaced?.clip
                  ),
                  transformOrigin: 'center center',
                  opacity: activeSlot === 'B' ? (activeState?.transitionAlpha ?? 1) : 1
                }}
              />
            </>
          ) : (
            <div
              style={{
                width: '100%',
                height: '100%',
                display: 'grid',
                placeItems: 'center',
                color: 'var(--text-2)',
                fontSize: 13,
                textAlign: 'center',
                padding: 20
              }}
            >
              <div>
                <div style={{ fontWeight: 600, color: 'var(--text-1)', marginBottom: 4 }}>
                  Program Monitor ({timeline.aspectRatio})
                </div>
                <div>Add video clips from the left Media Bin to begin editing</div>
              </div>
            </div>
          )}

          {/* Vignette overlay */}
          {activeState?.placed.clip.filters?.vignette && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                pointerEvents: 'none',
                background: 'radial-gradient(circle, transparent 52%, rgba(0,0,0,0.68) 100%)'
              }}
            />
          )}

          {/* Fade-to-black overlay */}
          {activeState && activeState.fadeBlackAmount > 0.01 && (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: '#000',
                opacity: activeState.fadeBlackAmount,
                pointerEvents: 'none'
              }}
            />
          )}

          {/* Interactive Broadcast Titles & Overlays */}
          {activeOverlays.map((ov: OverlayItem) => {
            const isSel = selection?.type === 'overlay' && selection.id === ov.id;
            const imgMedia = ov.mediaId ? mediaMap.get(ov.mediaId) : undefined;
            const tpl = ov.template || (ov.kind === 'title_card' ? 'jp_drama_corner' : ov.kind === 'lower_third' ? 'editorial_chapter' : 'plain');
            const align = ov.align || (ov.x < 35 ? 'left' : ov.x > 65 ? 'right' : 'center');
            const accent = ov.accentColor || '#FDE68A';
            const serifFont = ov.fontFamily || "'Shippori Mincho', 'Cormorant Garamond', Georgia, serif";

            // Smooth fade in/out envelope (0.45s fade)
            let fadeMul = 1;
            if (ov.animation !== 'none') {
              const fadeDur = Math.min(0.45, (ov.end - ov.start) / 3);
              if (playhead < ov.start + fadeDur) {
                fadeMul = Math.max(0, (playhead - ov.start) / fadeDur);
              } else if (playhead > ov.end - fadeDur) {
                fadeMul = Math.max(0, (ov.end - playhead) / fadeDur);
              }
            }

            const anchorTransform =
              align === 'left'
                ? 'translate(0%, -50%)'
                : align === 'right'
                ? 'translate(-100%, -50%)'
                : 'translate(-50%, -50%)';

            const commonPos: React.CSSProperties = {
              left: `${ov.x}%`,
              top: `${ov.y}%`,
              transform: anchorTransform,
              opacity: ov.opacity * fadeMul,
              textAlign: align,
              padding: 0,
              background: 'transparent',
              width: ov.kind === 'image' ? `${ov.scale}%` : undefined
            };

            const tvShadow = '0 2px 12px rgba(0,0,0,0.72), 0 1px 3px rgba(0,0,0,0.85)';

            return (
              <div
                key={ov.id}
                className={`monitor-overlay-item ${isSel ? 'selected' : ''}`}
                style={commonPos}
                onMouseDown={(e) => {
                  e.stopPropagation();
                  onSelectOverlay(ov.id);
                  setDraggingOv(ov.id);
                }}
              >
                {ov.kind === 'image' && imgMedia ? (
                  <img
                    src={imgMedia.url}
                    alt={ov.label}
                    draggable={false}
                    style={{ width: '100%', height: 'auto', display: 'block', borderRadius: 4 }}
                  />
                ) : tpl === 'jp_drama_corner' ? (
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center',
                      gap: 4,
                      color: ov.color,
                      textShadow: tvShadow,
                      padding: '4px 6px'
                    }}
                  >
                    {ov.eyebrow && (
                      <div
                        style={{
                          fontFamily: "'Inter', sans-serif",
                          fontSize: `${Math.max(12, Math.round(ov.fontSize * 0.42))}px`,
                          fontWeight: 600,
                          letterSpacing: '0.24em',
                          textTransform: 'uppercase',
                          color: accent,
                          opacity: 0.95
                        }}
                      >
                        {ov.eyebrow}
                      </div>
                    )}
                    <div
                      style={{
                        width: 48,
                        height: 2,
                        background: accent,
                        opacity: 0.85,
                        margin: '2px 0 4px',
                        boxShadow: '0 1px 6px rgba(0,0,0,0.6)'
                      }}
                    />
                    <div
                      style={{
                        fontFamily: serifFont,
                        fontSize: `${ov.fontSize}px`,
                        fontWeight: 600,
                        letterSpacing: '0.03em',
                        lineHeight: 1.14
                      }}
                    >
                      {ov.text}
                    </div>
                    {ov.subtext && (
                      <div
                        style={{
                          fontFamily: "'Shippori Mincho', 'Noto Sans JP', serif",
                          fontSize: `${Math.max(13, Math.round(ov.fontSize * 0.52))}px`,
                          fontWeight: 500,
                          letterSpacing: '0.16em',
                          color: 'rgba(255,253,245,0.9)',
                          marginTop: 2
                        }}
                      >
                        {ov.subtext}
                      </div>
                    )}
                  </div>
                ) : tpl === 'jp_vertical' ? (
                  <div
                    style={{
                      writingMode: 'vertical-rl',
                      textOrientation: 'upright',
                      fontFamily: "'Shippori Mincho', serif",
                      color: ov.color,
                      textShadow: tvShadow,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'flex-start',
                      gap: 8,
                      padding: '6px 10px',
                      borderRight: `2px solid ${accent}`
                    }}
                  >
                    <div
                      style={{
                        fontSize: `${ov.fontSize}px`,
                        fontWeight: 600,
                        letterSpacing: '0.22em',
                        lineHeight: 1.2
                      }}
                    >
                      {ov.subtext || ov.text}
                    </div>
                    {ov.eyebrow && (
                      <div
                        style={{
                          fontSize: `${Math.max(12, Math.round(ov.fontSize * 0.42))}px`,
                          letterSpacing: '0.2em',
                          color: accent
                        }}
                      >
                        {ov.eyebrow}
                      </div>
                    )}
                  </div>
                ) : tpl === 'editorial_chapter' ? (
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'stretch',
                      gap: 12,
                      textAlign: 'left',
                      textShadow: tvShadow,
                      padding: '3px 6px'
                    }}
                  >
                    <div
                      style={{
                        width: 3.5,
                        borderRadius: 2,
                        background: accent,
                        boxShadow: '0 1px 6px rgba(0,0,0,0.65)'
                      }}
                    />
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                      {ov.eyebrow && (
                        <div
                          style={{
                            fontFamily: "'Inter', sans-serif",
                            fontSize: `${Math.max(11, Math.round(ov.fontSize * 0.5))}px`,
                            fontWeight: 600,
                            letterSpacing: '0.22em',
                            textTransform: 'uppercase',
                            color: accent
                          }}
                        >
                          {ov.eyebrow}
                        </div>
                      )}
                      <div
                        style={{
                          fontFamily: serifFont,
                          fontSize: `${ov.fontSize}px`,
                          fontWeight: 500,
                          color: ov.color,
                          letterSpacing: '0.04em',
                          lineHeight: 1.15
                        }}
                      >
                        {ov.text}
                      </div>
                    </div>
                  </div>
                ) : tpl === 'cinema_minimal' ? (
                  <div
                    style={{
                      fontFamily: serifFont,
                      color: ov.color,
                      textShadow: tvShadow,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center',
                      gap: 4
                    }}
                  >
                    <div
                      style={{
                        fontSize: `${ov.fontSize}px`,
                        fontWeight: 500,
                        letterSpacing: '0.18em',
                        textTransform: 'uppercase'
                      }}
                    >
                      {ov.text}
                    </div>
                    {ov.subtext && (
                      <div
                        style={{
                          fontSize: `${Math.max(13, Math.round(ov.fontSize * 0.52))}px`,
                          letterSpacing: '0.12em',
                          color: accent
                        }}
                      >
                        {ov.subtext}
                      </div>
                    )}
                  </div>
                ) : tpl === 'broadcast_bar' ? (
                  <div
                    style={{
                      background: hexToRgba(ov.bgColor || '#090d14', ov.bgOpacity || 0.55),
                      backdropFilter: 'blur(8px)',
                      borderLeft: `4px solid ${accent}`,
                      padding: '8px 18px',
                      borderRadius: '0 6px 6px 0',
                      textAlign: 'left',
                      color: ov.color
                    }}
                  >
                    {ov.eyebrow && (
                      <div
                        style={{
                          fontSize: `${Math.max(11, Math.round(ov.fontSize * 0.48))}px`,
                          fontWeight: 600,
                          letterSpacing: '0.18em',
                          textTransform: 'uppercase',
                          color: accent
                        }}
                      >
                        {ov.eyebrow}
                      </div>
                    )}
                    <div
                      style={{
                        fontFamily: serifFont,
                        fontSize: `${ov.fontSize}px`,
                        fontWeight: 600,
                        lineHeight: 1.2
                      }}
                    >
                      {ov.text}
                    </div>
                  </div>
                ) : (
                  <div
                    style={{
                      color: ov.color,
                      fontSize: `${ov.fontSize}px`,
                      fontWeight: 600,
                      background: ov.bgOpacity > 0.02 ? hexToRgba(ov.bgColor, ov.bgOpacity) : 'transparent',
                      padding: ov.bgOpacity > 0.02 ? '6px 16px' : '2px 6px',
                      borderRadius: 6,
                      textShadow: tvShadow
                    }}
                  >
                    {ov.text}
                  </div>
                )}
              </div>
            );
          })}

          {/* Live Dual-Language Captions (Separate Boxes) */}
          {((capStyle.primary?.visible && activeJpLines.length > 0) ||
            (capStyle.secondary?.visible && activeEnLines.length > 0)) && (
            <div
              className="monitor-caption-box"
              style={{
                ...captionPosStyle,
                background: 'transparent',
                padding: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 0,
                width: '88%'
              }}
            >
              {capStyle.primary?.visible && activeJpLines.length > 0 && (
                <div style={buildLangBoxCss(capStyle.primary)}>
                  {activeJpLines.join('\n')}
                </div>
              )}
              {capStyle.secondary?.visible && activeEnLines.length > 0 && (
                <div
                  style={{
                    ...buildLangBoxCss(capStyle.secondary),
                    marginTop: `${capStyle.gap ?? 1}px`
                  }}
                >
                  {activeEnLines.join('\n')}
                </div>
              )}
            </div>
          )}

          {showSafeZone && <div className="safe-zone-guide" />}
          </div>
        </div>
      </div>

      {/* Transport Controls Bar */}
      <div className="monitor-controls">
        <div className="timecode-display">
          {formatTimecode(playhead, timeline.fps)}{' '}
          <span className="timecode-total">/ {formatTimecode(totalDuration, timeline.fps)}</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button className="btn btn-icon" title="Jump to Start (Home)" onClick={() => onSeek(0)}>
            <SkipBack size={14} />
          </button>
          <button
            className="btn btn-primary btn-icon"
            style={{ width: 34, height: 30 }}
            title="Play / Pause (Space)"
            onClick={onTogglePlay}
          >
            {isPlaying ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <button className="btn btn-icon" title="Jump to End" onClick={() => onSeek(totalDuration)}>
            <SkipForward size={14} />
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="btn btn-icon"
            title="Zoom Out Preview"
            onClick={() => setPreviewZoom((z) => Math.max(0.5, Math.round((z - 0.25) * 100) / 100))}
          >
            <ZoomOut size={14} />
          </button>
          <button
            className="btn btn-sm"
            style={{ minWidth: 46, padding: '3px 6px', fontSize: 11, fontFamily: 'var(--font-mono)' }}
            title="Reset Preview Zoom to Fit"
            onClick={() => setPreviewZoom(1)}
          >
            {Math.round(previewZoom * 100)}%
          </button>
          <button
            className="btn btn-icon"
            title="Zoom In Preview"
            onClick={() => setPreviewZoom((z) => Math.min(3, Math.round((z + 0.25) * 100) / 100))}
          >
            <ZoomIn size={14} />
          </button>
          {onToggleFullView && (
            <button
              className={`btn btn-icon ${fullView ? 'btn-primary' : ''}`}
              title={fullView ? 'Exit Engine Full View' : 'Full View Inside Engine'}
              onClick={onToggleFullView}
            >
              {fullView ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          )}
          <button
            className={`btn btn-icon ${showSafeZone ? 'btn-primary' : ''}`}
            title="Toggle Title Safe Zone Guides"
            onClick={() => setShowSafeZone((s) => !s)}
          >
            <Grid size={14} />
          </button>
          <button
            className="btn btn-icon"
            title={muted ? 'Unmute Monitor' : 'Mute Monitor'}
            onClick={() => setMuted((m) => !m)}
          >
            {muted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
        </div>
      </div>
    </div>
  );
};
