import React from 'react';
import { Scissors, Sliders, Trash2, Volume2, VolumeX } from 'lucide-react';
import type {
  AudioClip,
  CaptionBoxStyle,
  CaptionItem,
  CaptionLangStyle,
  CaptionStyle,
  MediaAsset,
  OverlayItem,
  SelectionTarget,
  TimelineState,
  TransitionConfig,
  TransitionType,
  VideoClip
} from '../types';

interface InspectorProps {
  timeline: TimelineState;
  media: MediaAsset[];
  playhead: number;
  selection: SelectionTarget;
  onUpdateVideoClip: (id: string, patch: Partial<VideoClip>) => void;
  onUpdateVideoClipsBatch: (ids: string[], updater: (clip: VideoClip) => VideoClip) => void;
  onDeleteVideoClips: (ids: string[]) => void;
  onDeleteVideoClip: (id: string) => void;
  onSplitVideoClip: (id: string) => void;
  onUpdateTransition: (afterClipId: string, cfg: TransitionConfig) => void;
  onUpdateOverlay: (id: string, patch: Partial<OverlayItem>) => void;
  onDeleteOverlay: (id: string) => void;
  onUpdateCaption: (id: string, patch: Partial<CaptionItem>) => void;
  onDeleteCaption: (id: string) => void;
  onUpdateCaptionStyle: (patch: Partial<CaptionStyle>) => void;
  onUpdateAudioClip: (id: string, patch: Partial<AudioClip>) => void;
  onDeleteAudioClip: (id: string) => void;
}

const FONT_OPTIONS = [
  'Noto Sans JP',
  'Meiryo',
  'Inter',
  'Segoe UI',
  'Georgia',
  'Arial',
  'JetBrains Mono'
];

const BOX_STYLE_OPTIONS: Array<{ value: CaptionBoxStyle; label: string }> = [
  { value: 'pill', label: 'Rounded Box' },
  { value: 'bar', label: 'Full Width Bar' },
  { value: 'none', label: 'No Box (Outline)' },
  { value: 'shadow', label: 'No Box (Soft Shadow)' }
];

const LangStyleCard: React.FC<{
  title: string;
  accent: string;
  cfg: CaptionLangStyle;
  onChange: (patch: Partial<CaptionLangStyle>) => void;
}> = ({ title, accent, cfg, onChange }) => (
  <div
    style={{
      background: 'var(--bg-2)',
      border: '1px solid var(--border)',
      borderRadius: 8,
      padding: 10,
      display: 'flex',
      flexDirection: 'column',
      gap: 9
    }}
  >
    <label style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', cursor: 'pointer' }}>
      <span style={{ fontWeight: 600, fontSize: 12, color: accent }}>{title}</span>
      <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: 'var(--text-1)' }}>
        <input
          type="checkbox"
          checked={cfg.visible}
          onChange={(e) => onChange({ visible: e.target.checked })}
        />
        {cfg.visible ? 'ON' : 'OFF'}
      </span>
    </label>

    {cfg.visible && (
      <>
        <div className="field-row">
          <div className="field-group">
            <label className="field-label">Font</label>
            <select
              value={cfg.fontFamily}
              onChange={(e) => onChange({ fontFamily: e.target.value })}
            >
              {FONT_OPTIONS.map((f) => (
                <option key={f} value={f}>
                  {f}
                </option>
              ))}
            </select>
          </div>
          <div className="field-group">
            <label className="field-label">Box Style</label>
            <select
              value={cfg.boxStyle}
              onChange={(e) => onChange({ boxStyle: e.target.value as CaptionBoxStyle })}
            >
              {BOX_STYLE_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div className="field-group">
          <label className="field-label">
            <span>Size</span>
            <span style={{ fontFamily: 'var(--font-mono)' }}>{cfg.fontSize}px</span>
          </label>
          <input
            type="range"
            min={14}
            max={54}
            value={cfg.fontSize}
            onChange={(e) => onChange({ fontSize: Number(e.target.value) })}
          />
        </div>

        <div className="field-row">
          <div className="field-group">
            <label className="field-label">Text Color</label>
            <input
              type="color"
              value={cfg.color}
              onChange={(e) => onChange({ color: e.target.value })}
            />
          </div>
          {(cfg.boxStyle === 'pill' || cfg.boxStyle === 'bar') && (
            <div className="field-group">
              <label className="field-label">Box Color</label>
              <input
                type="color"
                value={cfg.bgColor}
                onChange={(e) => onChange({ bgColor: e.target.value })}
              />
            </div>
          )}
        </div>

        {(cfg.boxStyle === 'pill' || cfg.boxStyle === 'bar') && (
          <div className="field-group">
            <label className="field-label">
              <span>Box Opacity</span>
              <span>{Math.round(cfg.bgOpacity * 100)}%</span>
            </label>
            <input
              type="range"
              min={0.1}
              max={1}
              step={0.05}
              value={cfg.bgOpacity}
              onChange={(e) => onChange({ bgOpacity: Number(e.target.value) })}
            />
          </div>
        )}

        <div style={{ display: 'flex', gap: 14, fontSize: 11.5 }}>
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={cfg.bold}
              onChange={(e) => onChange({ bold: e.target.checked })}
            />
            Bold
          </label>
          <label style={{ display: 'flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={cfg.outline}
              onChange={(e) => onChange({ outline: e.target.checked })}
            />
            Outline
          </label>
        </div>
      </>
    )}
  </div>
);

const TRANSITION_OPTIONS: Array<{ value: TransitionType; label: string }> = [
  { value: 'none', label: 'None (Hard Cut)' },
  { value: 'fade', label: 'Cross Dissolve (Fade)' },
  { value: 'fadeblack', label: 'Fade to Black' },
  { value: 'dissolve', label: 'Film Dissolve' },
  { value: 'wipeleft', label: 'Wipe Left' },
  { value: 'wiperight', label: 'Wipe Right' },
  { value: 'slideleft', label: 'Slide Left' },
  { value: 'slideup', label: 'Slide Up' },
  { value: 'circleopen', label: 'Iris Circle Open' },
  { value: 'smoothleft', label: 'Smooth Sweep' },
  { value: 'zoomin', label: 'Zoom In' }
];

export const Inspector: React.FC<InspectorProps> = ({
  timeline,
  media,
  playhead,
  selection,
  onUpdateVideoClip,
  onUpdateVideoClipsBatch,
  onDeleteVideoClips,
  onDeleteVideoClip,
  onSplitVideoClip,
  onUpdateTransition,
  onUpdateOverlay,
  onDeleteOverlay,
  onUpdateCaption,
  onDeleteCaption,
  onUpdateCaptionStyle,
  onUpdateAudioClip,
  onDeleteAudioClip
}) => {
  const renderCaptionStyleControls = () => (
    <>
      <div className="field-row">
        <div className="field-group">
          <label className="field-label">Position</label>
          <select
            value={timeline.captionStyle.position}
            onChange={(e) =>
              onUpdateCaptionStyle({ position: e.target.value as CaptionStyle['position'] })
            }
          >
            <option value="bottom">Bottom</option>
            <option value="center">Center</option>
            <option value="top">Top</option>
          </select>
        </div>
        <div className="field-group">
          <label className="field-label">Line Gap ({timeline.captionStyle.gap ?? 1}px)</label>
          <input
            type="range"
            min={-4}
            max={14}
            value={timeline.captionStyle.gap ?? 1}
            onChange={(e) => onUpdateCaptionStyle({ gap: Number(e.target.value) })}
          />
        </div>
      </div>

      <LangStyleCard
        title="Primary Caption (Japanese)"
        accent="var(--text-0)"
        cfg={timeline.captionStyle.primary}
        onChange={(patch) =>
          onUpdateCaptionStyle({
            primary: { ...timeline.captionStyle.primary, ...patch }
          })
        }
      />

      <LangStyleCard
        title="Secondary Caption (English)"
        accent="var(--accent)"
        cfg={timeline.captionStyle.secondary}
        onChange={(patch) =>
          onUpdateCaptionStyle({
            secondary: { ...timeline.captionStyle.secondary, ...patch }
          })
        }
      />
    </>
  );

  if (!selection) {
    return (
      <div className="nle-panel nle-panel-right">
        <div className="inspector-head">
          <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Sliders size={14} color="var(--accent)" />
            Caption &amp; Project Inspector
          </span>
        </div>
        <div className="inspector-body" style={{ fontSize: 12 }}>
          <div style={{ fontWeight: 600, color: 'var(--teal)', fontSize: 11.5 }}>
            Dual-Language Caption Settings
          </div>
          {renderCaptionStyleControls()}
        </div>
      </div>
    );
  }

  // MULTI-CLIP BATCH INSPECTOR
  if (selection.type === 'video_multi') {
    const selectedClips = timeline.videoClips.filter((c) => selection.ids.includes(c.id));
    if (selectedClips.length === 0) return null;
    const first = selectedClips[0];
    const f = first.filters || { preset: 'none', brightness: 0, contrast: 1, saturation: 1, vignette: false };

    return (
      <div className="nle-panel nle-panel-right">
        <div className="inspector-head">
          <span style={{ color: 'var(--accent)' }}>
            Batch Edit ({selectedClips.length} Clips)
          </span>
          <button
            className="btn btn-sm btn-danger"
            onClick={() => onDeleteVideoClips(selection.ids)}
            title="Delete all selected clips"
          >
            <Trash2 size={12} />
          </button>
        </div>
        <div className="inspector-body">
          <div style={{ fontSize: 11.5, color: 'var(--text-2)', lineHeight: 1.4 }}>
            Changes below apply simultaneously to all <strong>{selectedClips.length}</strong> selected clips.
          </div>

          <div className="field-group">
            <label className="field-label">
              <span>Playback Speed</span>
              <span style={{ fontFamily: 'var(--font-mono)' }}>{first.speed.toFixed(2)}x</span>
            </label>
            <input
              type="range"
              min={0.25}
              max={3}
              step={0.05}
              value={first.speed}
              onChange={(e) => {
                const speed = Number(e.target.value);
                onUpdateVideoClipsBatch(selection.ids, (c) => ({ ...c, speed }));
              }}
            />
          </div>

          <div className="field-group">
            <label className="field-label">
              <span>Audio Volume</span>
              <span>{first.muted ? 'Muted' : `${Math.round(first.volume * 100)}%`}</span>
            </label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                value={first.volume}
                onChange={(e) => {
                  const volume = Number(e.target.value);
                  onUpdateVideoClipsBatch(selection.ids, (c) => ({ ...c, volume, muted: false }));
                }}
              />
              <button
                className="btn btn-sm"
                onClick={() => {
                  const nextMute = !first.muted;
                  onUpdateVideoClipsBatch(selection.ids, (c) => ({ ...c, muted: nextMute }));
                }}
              >
                {first.muted ? 'Unmute All' : 'Mute All'}
              </button>
            </div>
          </div>

          <div className="divider" />
          <div style={{ fontWeight: 600, fontSize: 11.5, color: 'var(--accent)' }}>
            Batch Color Grading
          </div>

          <div className="field-group">
            <label className="field-label">Film Preset</label>
            <select
              value={f.preset}
              onChange={(e) => {
                const preset = e.target.value as VideoClip['filters']['preset'];
                onUpdateVideoClipsBatch(selection.ids, (c) => ({
                  ...c,
                  filters: { ...c.filters, preset }
                }));
              }}
            >
              <option value="none">Natural</option>
              <option value="warm35mm">35mm Coastal Warm</option>
              <option value="vintage">Showa Vintage</option>
              <option value="cool">Harbor Cool</option>
              <option value="bw">Classic B&amp;W</option>
            </select>
          </div>

          <div className="field-group">
            <label className="field-label">
              <span>Brightness</span>
              <span>{Math.round(f.brightness * 100)}</span>
            </label>
            <input
              type="range"
              min={-0.4}
              max={0.4}
              step={0.02}
              value={f.brightness}
              onChange={(e) => {
                const brightness = Number(e.target.value);
                onUpdateVideoClipsBatch(selection.ids, (c) => ({
                  ...c,
                  filters: { ...c.filters, brightness }
                }));
              }}
            />
          </div>

          <div className="field-group">
            <label className="field-label">
              <span>Contrast</span>
              <span>{f.contrast.toFixed(2)}</span>
            </label>
            <input
              type="range"
              min={0.5}
              max={1.8}
              step={0.02}
              value={f.contrast}
              onChange={(e) => {
                const contrast = Number(e.target.value);
                onUpdateVideoClipsBatch(selection.ids, (c) => ({
                  ...c,
                  filters: { ...c.filters, contrast }
                }));
              }}
            />
          </div>

          <div className="field-group">
            <label className="field-label">
              <span>Saturation</span>
              <span>{f.saturation.toFixed(2)}</span>
            </label>
            <input
              type="range"
              min={0}
              max={2.2}
              step={0.05}
              value={f.saturation}
              onChange={(e) => {
                const saturation = Number(e.target.value);
                onUpdateVideoClipsBatch(selection.ids, (c) => ({
                  ...c,
                  filters: { ...c.filters, saturation }
                }));
              }}
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
            <input
              type="checkbox"
              checked={Boolean(f.vignette)}
              onChange={(e) => {
                const vignette = e.target.checked;
                onUpdateVideoClipsBatch(selection.ids, (c) => ({
                  ...c,
                  filters: { ...c.filters, vignette }
                }));
              }}
            />
            Cinema Vignette (All Selected)
          </label>
        </div>
      </div>
    );
  }

  // VIDEO CLIP INSPECTOR
  if (selection.type === 'video') {
    const clip = timeline.videoClips.find((c) => c.id === selection.id);
    if (!clip) return null;
    const f = clip.filters || { preset: 'none', brightness: 0, contrast: 1, saturation: 1, vignette: false };

    return (
      <div className="nle-panel nle-panel-right">
        <div className="inspector-head">
          <span>Video Clip</span>
          <div style={{ display: 'flex', gap: 5 }}>
            <button className="btn btn-sm" title="Split at Playhead (C)" onClick={() => onSplitVideoClip(clip.id)}>
              <Scissors size={12} /> Split
            </button>
            <button className="btn btn-sm btn-danger" onClick={() => onDeleteVideoClip(clip.id)}>
              <Trash2 size={12} />
            </button>
          </div>
        </div>
        <div className="inspector-body">
          <div className="field-group">
            <label className="field-label">Clip Name</label>
            <input
              type="text"
              value={clip.name}
              onChange={(e) => onUpdateVideoClip(clip.id, { name: e.target.value })}
            />
          </div>

          <div className="field-group">
            <label className="field-label">Replace Video File (In-Place Swap)</label>
            <select
              value={clip.mediaId}
              onChange={(e) => {
                const chosen = media.find((m) => m.id === e.target.value);
                if (!chosen) return;
                onUpdateVideoClip(clip.id, {
                  mediaId: chosen.id,
                  thumbnailUrl: chosen.thumbnailUrl,
                  sourceDuration: chosen.duration || clip.sourceDuration,
                  trimStart: 0,
                  trimEnd: chosen.duration || clip.sourceDuration,
                  hasAudio: chosen.hasAudio
                });
              }}
            >
              {media
                .filter((m) => m.kind === 'video')
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.duration.toFixed(1)}s)
                  </option>
                ))}
            </select>
          </div>

          <div className="field-row">
            <div className="field-group">
              <label className="field-label">Trim In (s)</label>
              <input
                type="number"
                step={0.1}
                min={0}
                max={Math.max(0, clip.trimEnd - 0.2)}
                value={Number(clip.trimStart.toFixed(2))}
                onChange={(e) => onUpdateVideoClip(clip.id, { trimStart: Math.max(0, Number(e.target.value)) })}
              />
            </div>
            <div className="field-group">
              <label className="field-label">Trim Out (s)</label>
              <input
                type="number"
                step={0.1}
                min={clip.trimStart + 0.2}
                max={clip.sourceDuration}
                value={Number(clip.trimEnd.toFixed(2))}
                onChange={(e) =>
                  onUpdateVideoClip(clip.id, {
                    trimEnd: Math.min(clip.sourceDuration, Math.max(clip.trimStart + 0.2, Number(e.target.value)))
                  })
                }
              />
            </div>
          </div>

          <div className="field-group">
            <label className="field-label">
              <span>Playback Speed</span>
              <span style={{ fontFamily: 'var(--font-mono)' }}>{clip.speed.toFixed(2)}x</span>
            </label>
            <input
              type="range"
              min={0.25}
              max={3}
              step={0.05}
              value={clip.speed}
              onChange={(e) => onUpdateVideoClip(clip.id, { speed: Number(e.target.value) })}
            />
          </div>

          <div className="field-group">
            <label className="field-label">
              <span style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                {clip.muted ? <VolumeX size={13} /> : <Volume2 size={13} />}
                Clip Audio Volume
              </span>
              <span>{clip.muted ? 'Muted' : `${Math.round(clip.volume * 100)}%`}</span>
            </label>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              <input
                type="range"
                min={0}
                max={2}
                step={0.05}
                disabled={clip.muted}
                value={clip.volume}
                onChange={(e) => onUpdateVideoClip(clip.id, { volume: Number(e.target.value) })}
              />
              <button
                className="btn btn-sm"
                onClick={() => onUpdateVideoClip(clip.id, { muted: !clip.muted })}
              >
                {clip.muted ? 'Unmute' : 'Mute'}
              </button>
            </div>
          </div>

          <div className="divider" />
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 600, fontSize: 11.5, color: 'var(--teal)' }}>Crop In / Out &amp; Pan</span>
            {clip.crop && (clip.crop.zoom !== 1 || clip.crop.x !== 0 || clip.crop.y !== 0) && (
              <button
                className="btn btn-sm"
                style={{ padding: '2px 7px', fontSize: 10.5 }}
                onClick={() => onUpdateVideoClip(clip.id, { crop: { zoom: 1, x: 0, y: 0 } })}
              >
                Reset
              </button>
            )}
          </div>

          <div className="field-group">
            <label className="field-label">
              <span>Crop Zoom ({(clip.crop?.zoom ?? 1) >= 1 ? 'In' : 'Out'})</span>
              <span style={{ fontFamily: 'var(--font-mono)' }}>{Math.round((clip.crop?.zoom ?? 1) * 100)}%</span>
            </label>
            <input
              type="range"
              min={0.5}
              max={3}
              step={0.05}
              value={clip.crop?.zoom ?? 1}
              onChange={(e) =>
                onUpdateVideoClip(clip.id, {
                  crop: {
                    zoom: Number(e.target.value),
                    x: clip.crop?.x ?? 0,
                    y: clip.crop?.y ?? 0
                  }
                })
              }
            />
          </div>

          <div className="field-row">
            <div className="field-group">
              <label className="field-label">
                <span>Pan X</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>{clip.crop?.x ?? 0}%</span>
              </label>
              <input
                type="range"
                min={-50}
                max={50}
                step={1}
                value={clip.crop?.x ?? 0}
                onChange={(e) =>
                  onUpdateVideoClip(clip.id, {
                    crop: {
                      zoom: clip.crop?.zoom ?? 1,
                      x: Number(e.target.value),
                      y: clip.crop?.y ?? 0
                    }
                  })
                }
              />
            </div>
            <div className="field-group">
              <label className="field-label">
                <span>Pan Y</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>{clip.crop?.y ?? 0}%</span>
              </label>
              <input
                type="range"
                min={-50}
                max={50}
                step={1}
                value={clip.crop?.y ?? 0}
                onChange={(e) =>
                  onUpdateVideoClip(clip.id, {
                    crop: {
                      zoom: clip.crop?.zoom ?? 1,
                      x: clip.crop?.x ?? 0,
                      y: Number(e.target.value)
                    }
                  })
                }
              />
            </div>
          </div>

          <div className="divider" />
          <div style={{ fontWeight: 600, fontSize: 11.5, color: 'var(--accent)' }}>Color Grading &amp; Look</div>

          <div className="field-group">
            <label className="field-label">Film Preset</label>
            <select
              value={f.preset}
              onChange={(e) =>
                onUpdateVideoClip(clip.id, {
                  filters: { ...f, preset: e.target.value as VideoClip['filters']['preset'] }
                })
              }
            >
              <option value="none">Natural</option>
              <option value="warm35mm">35mm Coastal Warm</option>
              <option value="vintage">Showa Vintage</option>
              <option value="cool">Harbor Cool</option>
              <option value="bw">Classic B&amp;W</option>
            </select>
          </div>

          <div className="field-group">
            <label className="field-label">
              <span>Brightness</span>
              <span>{Math.round(f.brightness * 100)}</span>
            </label>
            <input
              type="range"
              min={-0.4}
              max={0.4}
              step={0.02}
              value={f.brightness}
              onChange={(e) => onUpdateVideoClip(clip.id, { filters: { ...f, brightness: Number(e.target.value) } })}
            />
          </div>

          <div className="field-group">
            <label className="field-label">
              <span>Contrast</span>
              <span>{f.contrast.toFixed(2)}</span>
            </label>
            <input
              type="range"
              min={0.5}
              max={1.8}
              step={0.02}
              value={f.contrast}
              onChange={(e) => onUpdateVideoClip(clip.id, { filters: { ...f, contrast: Number(e.target.value) } })}
            />
          </div>

          <div className="field-group">
            <label className="field-label">
              <span>Saturation</span>
              <span>{f.saturation.toFixed(2)}</span>
            </label>
            <input
              type="range"
              min={0}
              max={2.2}
              step={0.05}
              value={f.saturation}
              onChange={(e) => onUpdateVideoClip(clip.id, { filters: { ...f, saturation: Number(e.target.value) } })}
            />
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 12 }}>
            <input
              type="checkbox"
              checked={Boolean(f.vignette)}
              onChange={(e) => onUpdateVideoClip(clip.id, { filters: { ...f, vignette: e.target.checked } })}
            />
            Cinema Vignette
          </label>

          <button
            className="btn btn-teal btn-sm"
            onClick={() =>
              onUpdateVideoClipsBatch(
                timeline.videoClips.map((c) => c.id),
                (c) => ({ ...c, filters: { ...f }, volume: clip.volume, muted: clip.muted })
              )
            }
          >
            Apply Color &amp; Audio to All {timeline.videoClips.length} Clips
          </button>
        </div>
      </div>
    );
  }

  // TRANSITION INSPECTOR
  if (selection.type === 'transition') {
    const tr = timeline.transitions[selection.afterClipId] || { type: 'none', duration: 0.6 };
    return (
      <div className="nle-panel nle-panel-right">
        <div className="inspector-head">
          <span>Transition Cut</span>
        </div>
        <div className="inspector-body">
          <div className="field-group">
            <label className="field-label">Transition Type</label>
            <select
              value={tr.type}
              onChange={(e) =>
                onUpdateTransition(selection.afterClipId, {
                  type: e.target.value as TransitionType,
                  duration: tr.duration || 0.6
                })
              }
            >
              {TRANSITION_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>

          {tr.type !== 'none' && (
            <div className="field-group">
              <label className="field-label">
                <span>Duration</span>
                <span style={{ fontFamily: 'var(--font-mono)' }}>{tr.duration.toFixed(2)}s</span>
              </label>
              <input
                type="range"
                min={0.2}
                max={2.0}
                step={0.05}
                value={tr.duration}
                onChange={(e) =>
                  onUpdateTransition(selection.afterClipId, {
                    ...tr,
                    duration: Number(e.target.value)
                  })
                }
              />
            </div>
          )}
        </div>
      </div>
    );
  }

  // BROADCAST TITLE / OVERLAY INSPECTOR
  if (selection.type === 'overlay') {
    const ov = timeline.overlays.find((o) => o.id === selection.id);
    if (!ov) return null;
    const tpl = ov.template || (ov.kind === 'title_card' ? 'jp_drama_corner' : ov.kind === 'lower_third' ? 'editorial_chapter' : 'plain');
    return (
      <div className="nle-panel nle-panel-right">
        <div className="inspector-head">
          <span>{ov.kind === 'image' ? 'Image Overlay' : 'Broadcast Title'}</span>
          <button className="btn btn-sm btn-danger" onClick={() => onDeleteOverlay(ov.id)}>
            <Trash2 size={12} />
          </button>
        </div>
        <div className="inspector-body">
          {ov.kind !== 'image' && (
            <>
              <div className="field-group">
                <label className="field-label">TV Typography Style</label>
                <select
                  value={tpl}
                  onChange={(e) => {
                    const nextTpl = e.target.value as NonNullable<OverlayItem['template']>;
                    onUpdateOverlay(ov.id, {
                      template: nextTpl,
                      bgOpacity: nextTpl === 'broadcast_bar' ? 0.52 : 0
                    });
                  }}
                >
                  <option value="jp_drama_corner">NHK / J-Drama Corner (No Box)</option>
                  <option value="jp_vertical">Japanese Vertical Mincho (縦書き)</option>
                  <option value="editorial_chapter">Minimal Corner Chapter</option>
                  <option value="cinema_minimal">Cinema Festival Minimal</option>
                  <option value="broadcast_bar">Broadcast Frosted Bar</option>
                  <option value="plain">Plain Text</option>
                </select>
              </div>

              <div className="field-group">
                <label className="field-label">Quick Corner Placement</label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
                  <button className="btn btn-sm" onClick={() => onUpdateOverlay(ov.id, { x: 5, y: 14, align: 'left' })}>Top-Left</button>
                  <button className="btn btn-sm" onClick={() => onUpdateOverlay(ov.id, { x: 50, y: 14, align: 'center' })}>Top-Mid</button>
                  <button className="btn btn-sm" onClick={() => onUpdateOverlay(ov.id, { x: 95, y: 18, align: 'right' })}>Top-Right</button>
                  <button className="btn btn-sm" onClick={() => onUpdateOverlay(ov.id, { x: 5, y: 82, align: 'left' })}>Bot-Left</button>
                  <button className="btn btn-sm" onClick={() => onUpdateOverlay(ov.id, { x: 50, y: 50, align: 'center' })}>Center</button>
                  <button className="btn btn-sm" onClick={() => onUpdateOverlay(ov.id, { x: 95, y: 82, align: 'right' })}>Bot-Right</button>
                </div>
              </div>

              <div className="field-group">
                <label className="field-label">Eyebrow / Chapter Tag</label>
                <input
                  type="text"
                  placeholder="e.g. SHIO-MACHI DAYS · EP 01"
                  value={ov.eyebrow || ''}
                  onChange={(e) => onUpdateOverlay(ov.id, { eyebrow: e.target.value })}
                />
              </div>

              <div className="field-group">
                <label className="field-label">Main Title</label>
                <input
                  type="text"
                  value={ov.text}
                  onChange={(e) => onUpdateOverlay(ov.id, { text: e.target.value })}
                />
              </div>

              <div className="field-group">
                <label className="field-label">Subtitle / Japanese Title</label>
                <input
                  type="text"
                  placeholder="e.g. 最後のサバ"
                  value={ov.subtext || ''}
                  onChange={(e) => onUpdateOverlay(ov.id, { subtext: e.target.value })}
                />
              </div>
            </>
          )}

          <div className="field-row">
            <div className="field-group">
              <label className="field-label">Start (s)</label>
              <input
                type="number"
                step={0.1}
                min={0}
                value={Number(ov.start.toFixed(2))}
                onChange={(e) => onUpdateOverlay(ov.id, { start: Math.max(0, Number(e.target.value)) })}
              />
            </div>
            <div className="field-group">
              <label className="field-label">End (s)</label>
              <input
                type="number"
                step={0.1}
                min={ov.start + 0.2}
                value={Number(ov.end.toFixed(2))}
                onChange={(e) => onUpdateOverlay(ov.id, { end: Math.max(ov.start + 0.2, Number(e.target.value)) })}
              />
            </div>
          </div>

          <div className="field-row">
            <div className="field-group">
              <label className="field-label">X Pos ({Math.round(ov.x)}%)</label>
              <input type="range" min={3} max={97} value={ov.x} onChange={(e) => onUpdateOverlay(ov.id, { x: Number(e.target.value) })} />
            </div>
            <div className="field-group">
              <label className="field-label">Y Pos ({Math.round(ov.y)}%)</label>
              <input type="range" min={5} max={95} value={ov.y} onChange={(e) => onUpdateOverlay(ov.id, { y: Number(e.target.value) })} />
            </div>
          </div>

          {ov.kind === 'image' ? (
            <div className="field-group">
              <label className="field-label">
                <span>Scale</span>
                <span>{ov.scale}%</span>
              </label>
              <input type="range" min={8} max={90} value={ov.scale} onChange={(e) => onUpdateOverlay(ov.id, { scale: Number(e.target.value) })} />
            </div>
          ) : (
            <>
              <div className="field-group">
                <label className="field-label">Font Family</label>
                <select
                  value={ov.fontFamily || "'Shippori Mincho', 'Cormorant Garamond', Georgia, serif"}
                  onChange={(e) => onUpdateOverlay(ov.id, { fontFamily: e.target.value })}
                >
                  <option value="'Shippori Mincho', 'Cormorant Garamond', Georgia, serif">Shippori Mincho (J-Drama Serif)</option>
                  <option value="'Cormorant Garamond', Georgia, serif">Cormorant Garamond (Cinema Serif)</option>
                  <option value="'Noto Sans JP', 'Inter', sans-serif">Noto Sans JP (Modern Clean)</option>
                  <option value="'Inter', sans-serif">Inter (Editorial Sans)</option>
                </select>
              </div>
              <div className="field-group">
                <label className="field-label">
                  <span>Size</span>
                  <span>{ov.fontSize}px</span>
                </label>
                <input type="range" min={14} max={76} value={ov.fontSize} onChange={(e) => onUpdateOverlay(ov.id, { fontSize: Number(e.target.value) })} />
              </div>
              <div className="field-row">
                <div className="field-group">
                  <label className="field-label">Text Color</label>
                  <input type="color" value={ov.color} onChange={(e) => onUpdateOverlay(ov.id, { color: e.target.value })} />
                </div>
                <div className="field-group">
                  <label className="field-label">Accent Rule</label>
                  <input type="color" value={ov.accentColor || '#FDE68A'} onChange={(e) => onUpdateOverlay(ov.id, { accentColor: e.target.value })} />
                </div>
              </div>
              {tpl === 'broadcast_bar' && (
                <div className="field-group">
                  <label className="field-label">
                    <span>Bar Opacity</span>
                    <span>{Math.round(ov.bgOpacity * 100)}%</span>
                  </label>
                  <input type="range" min={0} max={1} step={0.05} value={ov.bgOpacity} onChange={(e) => onUpdateOverlay(ov.id, { bgOpacity: Number(e.target.value) })} />
                </div>
              )}
            </>
          )}

          <div className="field-group">
            <label className="field-label">
              <span>Opacity</span>
              <span>{Math.round(ov.opacity * 100)}%</span>
            </label>
            <input type="range" min={0.1} max={1} step={0.05} value={ov.opacity} onChange={(e) => onUpdateOverlay(ov.id, { opacity: Number(e.target.value) })} />
          </div>
        </div>
      </div>
    );
  }

  // CAPTION INSPECTOR
  if (selection.type === 'caption') {
    const cap = timeline.captions.find((c) => c.id === selection.id);
    if (!cap) return null;
    const jpVal = cap.jpText ?? (cap.enText ? '' : cap.text);
    const enVal = cap.enText ?? '';

    const updateTexts = (nextJp: string, nextEn: string) => {
      onUpdateCaption(cap.id, {
        jpText: nextJp,
        enText: nextEn,
        text: [nextJp, nextEn].filter(Boolean).join('\n')
      });
    };

    const nudge = (delta: number) => {
      const dur = cap.end - cap.start;
      const ns = Math.max(0, Math.round((cap.start + delta) * 100) / 100);
      onUpdateCaption(cap.id, { start: ns, end: Math.round((ns + dur) * 100) / 100 });
    };

    return (
      <div className="nle-panel nle-panel-right">
        <div className="inspector-head">
          <span>Caption</span>
          <button className="btn btn-sm btn-danger" onClick={() => onDeleteCaption(cap.id)}>
            <Trash2 size={12} />
          </button>
        </div>
        <div className="inspector-body">
          <label
            style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, cursor: 'pointer', fontSize: 12 }}
            title="Locked captions are kept as-is by Re-Sync All and Auto-Sync"
          >
            <span>Lock this caption <span style={{ color: 'var(--text-2)' }}>(kept by Re-Sync)</span></span>
            <input
              type="checkbox"
              checked={Boolean(cap.locked)}
              onChange={(e) => onUpdateCaption(cap.id, { locked: e.target.checked })}
            />
          </label>
          <div className="field-group">
            <label className="field-label">Speaker</label>
            <input
              type="text"
              value={cap.speaker || ''}
              onChange={(e) => onUpdateCaption(cap.id, { speaker: e.target.value })}
            />
          </div>
          <div className="field-group">
            <label className="field-label">Primary (Japanese)</label>
            <textarea
              rows={2}
              value={jpVal}
              onChange={(e) => updateTexts(e.target.value, enVal)}
            />
          </div>
          <div className="field-group">
            <label className="field-label" style={{ color: 'var(--accent)' }}>
              Secondary (English)
            </label>
            <textarea
              rows={2}
              value={enVal}
              onChange={(e) => updateTexts(jpVal, e.target.value)}
            />
          </div>

          <div className="field-row">
            <div className="field-group">
              <label className="field-label">Start (s)</label>
              <input
                type="number"
                step={0.1}
                min={0}
                value={Number(cap.start.toFixed(2))}
                onChange={(e) => onUpdateCaption(cap.id, { start: Math.max(0, Number(e.target.value)) })}
              />
            </div>
            <div className="field-group">
              <label className="field-label">End (s)</label>
              <input
                type="number"
                step={0.1}
                min={cap.start + 0.2}
                value={Number(cap.end.toFixed(2))}
                onChange={(e) => onUpdateCaption(cap.id, { end: Math.max(cap.start + 0.2, Number(e.target.value)) })}
              />
            </div>
          </div>

          {/* Quick timing alignment buttons */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            <button
              className="btn btn-sm"
              onClick={() =>
                onUpdateCaption(cap.id, {
                  start: Math.min(cap.end - 0.2, Math.round(playhead * 100) / 100)
                })
              }
            >
              Snap Start → Playhead
            </button>
            <button
              className="btn btn-sm"
              onClick={() =>
                onUpdateCaption(cap.id, {
                  end: Math.max(cap.start + 0.2, Math.round(playhead * 100) / 100)
                })
              }
            >
              Snap End → Playhead
            </button>
            <button className="btn btn-sm" onClick={() => nudge(-0.2)}>
              Nudge -0.2s
            </button>
            <button className="btn btn-sm" onClick={() => nudge(0.2)}>
              Nudge +0.2s
            </button>
          </div>

          <div className="divider" />
          <div style={{ fontWeight: 600, fontSize: 11.5, color: 'var(--teal)' }}>
            Dual-Language Styling
          </div>
          {renderCaptionStyleControls()}
        </div>
      </div>
    );
  }

  // AUDIO INSPECTOR
  if (selection.type === 'audio') {
    const ac = timeline.audioClips.find((a) => a.id === selection.id);
    if (!ac) return null;
    return (
      <div className="nle-panel nle-panel-right">
        <div className="inspector-head">
          <span>Audio / BGM Clip</span>
          <button className="btn btn-sm btn-danger" onClick={() => onDeleteAudioClip(ac.id)}>
            <Trash2 size={12} />
          </button>
        </div>
        <div className="inspector-body">
          <div className="field-group">
            <label className="field-label">Track Name</label>
            <input type="text" value={ac.name} onChange={(e) => onUpdateAudioClip(ac.id, { name: e.target.value })} />
          </div>
          <div className="field-group">
            <label className="field-label">Timeline Start (s)</label>
            <input
              type="number"
              step={0.1}
              min={0}
              value={Number(ac.start.toFixed(2))}
              onChange={(e) => onUpdateAudioClip(ac.id, { start: Math.max(0, Number(e.target.value)) })}
            />
          </div>
          <div className="field-group">
            <label className="field-label">
              <span>Volume</span>
              <span>{ac.muted ? 'Muted' : `${Math.round(ac.volume * 100)}%`}</span>
            </label>
            <input
              type="range"
              min={0}
              max={1.5}
              step={0.02}
              disabled={ac.muted}
              value={ac.volume}
              onChange={(e) => onUpdateAudioClip(ac.id, { volume: Number(e.target.value) })}
            />
          </div>
          <button className="btn" onClick={() => onUpdateAudioClip(ac.id, { muted: !ac.muted })}>
            {ac.muted ? 'Unmute Track' : 'Mute Track'}
          </button>
        </div>
      </div>
    );
  }

  return null;
};
