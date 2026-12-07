import React, { useRef, useState } from 'react';
import {
  Download,
  Film,
  Image as ImageIcon,
  Layers,
  Music,
  Plus,
  Sliders,
  Sparkles,
  Subtitles,
  Type,
  Upload,
  Wand2
} from 'lucide-react';
import { api } from '../api';
import { LoadingOverlay } from './LoadingOverlay';
import type {
  CaptionItem,
  CaptionStyle,
  ClipFilters,
  MediaAsset,
  OverlayItem,
  TimelineState,
  TransitionType
} from '../types';
import { formatShortSec } from '../utils/timelineMath';

type BinTab = 'media' | 'music' | 'transitions' | 'overlays' | 'captions' | 'filters';

interface MediaBinProps {
  projectId: string;
  media: MediaAsset[];
  timeline: TimelineState;
  playhead: number;
  selectedVideoClipId: string | null;
  onRefreshMedia: () => Promise<void>;
  onAddVideoClip: (asset: MediaAsset) => void;
  onAddAudioClip: (asset: MediaAsset) => void;
  onAddImageOverlay: (asset: MediaAsset) => void;
  onAddOverlay: (ov: OverlayItem) => void;
  onApplyTransitionAll: (type: TransitionType, duration: number) => void;
  onApplyFilterPreset: (preset: ClipFilters['preset']) => void;
  onAddCaption: (cap: CaptionItem) => void;
  onImportCaptions: (caps: CaptionItem[]) => void;
  onUpdateCaptionStyle: (patch: Partial<CaptionStyle>) => void;
  onSelectCaption: (id: string) => void;
}

const TRANSITION_LIST: Array<{ type: TransitionType; label: string; desc: string }> = [
  { type: 'none', label: 'Hard Cut', desc: 'Instant cinema cut' },
  { type: 'fade', label: 'Cross Dissolve', desc: 'Smooth opacity blend' },
  { type: 'fadeblack', label: 'Fade to Black', desc: 'Dip through black' },
  { type: 'dissolve', label: 'Film Dissolve', desc: 'Soft 35mm dissolve' },
  { type: 'wipeleft', label: 'Wipe Left', desc: 'Classic horizontal wipe' },
  { type: 'wiperight', label: 'Wipe Right', desc: 'Reverse wipe' },
  { type: 'slideleft', label: 'Slide Left', desc: 'Dynamic push slide' },
  { type: 'slideup', label: 'Slide Up', desc: 'Vertical reveal' },
  { type: 'circleopen', label: 'Iris Open', desc: 'Retro cinema iris' },
  { type: 'smoothleft', label: 'Smooth Sweep', desc: 'Feathered sweep' },
  { type: 'zoomin', label: 'Zoom In', desc: 'Punchy zoom transition' }
];

const FILTER_PRESETS: Array<{ preset: ClipFilters['preset']; label: string; swatch: string }> = [
  { preset: 'none', label: 'Original / Natural', swatch: 'linear-gradient(135deg,#334155,#64748b)' },
  { preset: 'warm35mm', label: '35mm Coastal Warm', swatch: 'linear-gradient(135deg,#b45309,#f59e0b)' },
  { preset: 'vintage', label: 'Showa Vintage Sepia', swatch: 'linear-gradient(135deg,#78350f,#d6b08c)' },
  { preset: 'cool', label: 'Harbor Morning Cool', swatch: 'linear-gradient(135deg,#0f766e,#38bdf8)' },
  { preset: 'bw', label: 'Classic B&W Film', swatch: 'linear-gradient(135deg,#111827,#9ca3af)' }
];

export const MediaBin: React.FC<MediaBinProps> = ({
  projectId,
  media,
  timeline,
  playhead,
  selectedVideoClipId,
  onRefreshMedia,
  onAddVideoClip,
  onAddAudioClip,
  onAddImageOverlay,
  onAddOverlay,
  onApplyTransitionAll,
  onApplyFilterPreset,
  onAddCaption,
  onImportCaptions,
  onUpdateCaptionStyle,
  onSelectCaption
}) => {
  const [tab, setTab] = useState<BinTab>('media');
  const [uploading, setUploading] = useState(false);
  const [syncingAudio, setSyncingAudio] = useState(false);
  const [musicMode, setMusicMode] = useState<'acestep' | 'offline' | 'lyria'>('acestep');
  const [musicMood, setMusicMood] = useState<'coastal_guitar' | 'playful_stroll' | 'sunset_piano'>('coastal_guitar');
  const [musicDuration, setMusicDuration] = useState(45);
  const [musicBpm, setMusicBpm] = useState(96);
  const [lyriaModel, setLyriaModel] = useState<'lyria-3-clip-preview' | 'lyria-3.5'>('lyria-3-clip-preview');
  const [musicPrompt, setMusicPrompt] = useState(
    'Warm calming Japanese coastal acoustic guitar instrumental, gentle fingerpicking, cozy slice-of-life drama, no vocals, soft studio warmth'
  );
  const [geminiKey, setGeminiKey] = useState('');
  const [generatingMusic, setGeneratingMusic] = useState(false);
  const [musicMsg, setMusicMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleGenerateMusic = async () => {
    setGeneratingMusic(true);
    setMusicMsg(
      musicMode === 'acestep'
        ? 'Generating on local RTX 5070 with ACE-Step 1.5 (first run downloads model weights ~6 GB)...'
        : null
    );
    try {
      const res = await api.generateMusic({
        mode: musicMode,
        prompt: musicPrompt,
        lyrics: '[inst]',
        model: lyriaModel,
        mood: musicMood,
        duration: musicDuration,
        bpm: musicBpm,
        apiKey: geminiKey || undefined
      });
      await onRefreshMedia();
      if (res.asset) {
        onAddAudioClip(res.asset);
        setMusicMsg(`Generated & added "${res.asset.name}" to A1 Audio!`);
      }
    } catch (err) {
      setMusicMsg(`Error: ${String(err)}`);
    } finally {
      setGeneratingMusic(false);
    }
  };

  const handleSyncToAudio = async () => {
    setSyncingAudio(true);
    try {
      const res = await api.syncCaptionsToAudio(projectId, timeline);
      onImportCaptions(res.captions);
    } catch (err) {
      alert(String(err));
    } finally {
      setSyncingAudio(false);
    }
  };

  const handleUpload = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      await api.uploadMedia(files);
      await onRefreshMedia();
    } finally {
      setUploading(false);
    }
  };

  const handleGenerateDemo = async () => {
    setUploading(true);
    try {
      await api.generateDemoClips();
      await onRefreshMedia();
    } finally {
      setUploading(false);
    }
  };

  const createPresetOverlay = (
    template: NonNullable<OverlayItem['template']>,
    kind: OverlayItem['kind'] = 'title_card'
  ) => {
    const start = Math.round(playhead * 10) / 10;
    const isChapter = template === 'editorial_chapter';
    const isVert = template === 'jp_vertical';
    const isBar = template === 'broadcast_bar';
    const base: OverlayItem = {
      id: `ov-${Date.now()}`,
      kind,
      template,
      label:
        template === 'jp_drama_corner'
          ? 'NHK Drama Corner'
          : template === 'jp_vertical'
          ? 'Vertical Mincho'
          : template === 'editorial_chapter'
          ? 'Chapter Corner'
          : template === 'cinema_minimal'
          ? 'Cinema Minimal'
          : 'Broadcast Lower-Third',
      eyebrow:
        isChapter
          ? 'CHAPTER 02'
          : isVert
          ? '塩町デイズ'
          : 'SHIO-MACHI DAYS  •  EP 01',
      text:
        isChapter
          ? 'Into Shio-machi'
          : isBar
          ? 'Grandpa Kenzo  •  Harbor Fisherman'
          : 'The Last Mackerel Piece',
      subtext:
        template === 'jp_drama_corner' || isVert || template === 'cinema_minimal'
          ? '最後のサバ'
          : '',
      start,
      end: start + 4.5,
      x: isVert ? 94 : isBar ? 5 : template === 'cinema_minimal' ? 50 : 5,
      y: isVert ? 24 : isBar ? 84 : isChapter ? 11 : template === 'cinema_minimal' ? 50 : 16,
      align: isVert ? 'right' : template === 'cinema_minimal' ? 'center' : 'left',
      scale: 25,
      fontFamily: "'Shippori Mincho', 'Cormorant Garamond', Georgia, serif",
      fontSize: isChapter ? 24 : isBar ? 26 : 38,
      color: '#FFFDF7',
      accentColor: '#FDE68A',
      bgColor: '#090d14',
      bgOpacity: isBar ? 0.52 : 0,
      opacity: 1,
      animation: 'fade'
    };
    onAddOverlay(base);
  };

  const handleImportFromScript = async () => {
    setSyncingAudio(true);
    try {
      const res = await api.importScriptCaptions(projectId, 'both');
      onImportCaptions(res.captions);
    } catch (err) {
      alert(String(err));
    } finally {
      setSyncingAudio(false);
    }
  };

  return (
    <div className="nle-panel nle-panel-left">
      <LoadingOverlay
        open={uploading}
        title="Adding New Film Assets..."
        subtitle="Uploading files, probing durations & audio streams, and generating thumbnails."
        steps={[
          { label: 'Upload film & audio files', active: uploading },
          { label: 'Probe metadata & generate thumbnails', active: uploading },
          { label: 'Refresh Media Bin & timeline components', active: uploading }
        ]}
      />
      <div className="bin-tabs" style={{ gridTemplateColumns: 'repeat(6, 1fr)' }}>
        <button className={`bin-tab ${tab === 'media' ? 'active' : ''}`} onClick={() => setTab('media')}>
          <Film size={14} />
          Media
        </button>
        <button className={`bin-tab ${tab === 'music' ? 'active' : ''}`} onClick={() => setTab('music')}>
          <Music size={14} />
          BGM
        </button>
        <button className={`bin-tab ${tab === 'transitions' ? 'active' : ''}`} onClick={() => setTab('transitions')}>
          <Wand2 size={14} />
          Trans.
        </button>
        <button className={`bin-tab ${tab === 'overlays' ? 'active' : ''}`} onClick={() => setTab('overlays')}>
          <Type size={14} />
          Titles
        </button>
        <button className={`bin-tab ${tab === 'captions' ? 'active' : ''}`} onClick={() => setTab('captions')}>
          <Subtitles size={14} />
          Subs
        </button>
        <button className={`bin-tab ${tab === 'filters' ? 'active' : ''}`} onClick={() => setTab('filters')}>
          <Sliders size={14} />
          Color
        </button>
      </div>

      <div className="bin-body">
        {/* MEDIA TAB */}
        {tab === 'media' && (
          <>
            <div style={{ display: 'flex', gap: 6 }}>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                accept="video/*,audio/*,image/*"
                style={{ display: 'none' }}
                onChange={(e) => handleUpload(e.target.files)}
              />
              <button
                className="btn btn-primary"
                style={{ flex: 1 }}
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
              >
                <Upload size={13} />
                {uploading ? 'Uploading...' : 'Import Media'}
              </button>
              <button
                className="btn"
                title="Generate 4 demo clips via FFmpeg"
                disabled={uploading}
                onClick={handleGenerateDemo}
              >
                <Sparkles size={13} />
                Demo
              </button>
            </div>

            {media.length === 0 ? (
              <div style={{ textAlign: 'center', padding: '24px 10px', color: 'var(--text-2)', fontSize: 12 }}>
                No clips found yet. Click <strong>Import Media</strong> or <strong>Demo</strong> to generate sample clips.
              </div>
            ) : (
              <div className="media-grid">
                {media.map((m) => (
                  <div
                    key={m.id}
                    className="media-card"
                    onClick={() => {
                      if (m.kind === 'video') onAddVideoClip(m);
                      else if (m.kind === 'audio') onAddAudioClip(m);
                      else if (m.kind === 'image') onAddImageOverlay(m);
                    }}
                    title={`Click to add ${m.name} to timeline`}
                  >
                    <div className="media-thumb">
                      {m.thumbnailUrl ? (
                        <img src={m.thumbnailUrl} alt={m.name} />
                      ) : m.kind === 'audio' ? (
                        <Music size={24} color="var(--green)" />
                      ) : (
                        <ImageIcon size={24} color="var(--text-2)" />
                      )}
                      {m.kind !== 'image' && (
                        <span className="media-dur">{formatShortSec(m.duration)}</span>
                      )}
                    </div>
                    <div className="media-info">
                      <div className="media-name">{m.name}</div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: 'var(--text-2)' }}>
                        <span>{m.kind.toUpperCase()}</span>
                        <span style={{ color: 'var(--accent)' }}>+ Add</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </>
        )}

        {/* MUSIC / BGM GENERATOR TAB */}
        {tab === 'music' && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 4, background: 'var(--bg-0)', padding: 3, borderRadius: 8, border: '1px solid var(--border)' }}>
              <button
                className={`btn btn-sm ${musicMode === 'acestep' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setMusicMode('acestep')}
                title="100% Local AI Music on your RTX 5070 GPU"
              >
                ACE-Step
              </button>
              <button
                className={`btn btn-sm ${musicMode === 'offline' ? 'btn-teal' : 'btn-ghost'}`}
                onClick={() => setMusicMode('offline')}
                title="Instant procedural synth"
              >
                Synth
              </button>
              <button
                className={`btn btn-sm ${musicMode === 'lyria' ? 'btn-primary' : 'btn-ghost'}`}
                onClick={() => setMusicMode('lyria')}
                title="Cloud Google Lyria 3.5 AI"
              >
                Lyria AI
              </button>
            </div>

            {musicMode === 'acestep' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-2)', lineHeight: 1.4 }}>
                  <strong style={{ color: 'var(--accent)' }}>ACE-Step 1.5 Local GPU</strong> — studio-quality instrumental BGM running 100% offline on your RTX 5070 (free, no API credits).
                </div>
                <div className="field-group">
                  <label className="field-label">Quick Shio-machi Presets</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {[
                      {
                        label: 'Acoustic Morning',
                        p: 'warm Japanese coastal acoustic guitar instrumental, gentle fingerpicking, cozy slice-of-life drama, peaceful morning harbor, organic, studio quality'
                      },
                      {
                        label: 'Playful Cats',
                        p: 'quirky lighthearted Japanese comedy slice-of-life BGM, playful ukulele, pizzicato strings, soft marimba, cheerful, instrumental'
                      },
                      {
                        label: 'Sunset Harbor',
                        p: 'nostalgic warm Japanese sunset felt piano and soft nylon acoustic guitar, emotional coastal town evening, calming instrumental'
                      }
                    ].map((pr) => (
                      <button
                        key={pr.label}
                        className="btn btn-sm"
                        onClick={() => setMusicPrompt(pr.p)}
                      >
                        {pr.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field-group">
                  <label className="field-label">Style &amp; Instruments Prompt</label>
                  <textarea
                    rows={3}
                    value={musicPrompt}
                    onChange={(e) => setMusicPrompt(e.target.value)}
                  />
                </div>
                <div className="field-row">
                  <div className="field-group">
                    <label className="field-label">
                      <span>Length</span>
                      <span style={{ fontFamily: 'var(--font-mono)' }}>{musicDuration}s</span>
                    </label>
                    <input
                      type="range"
                      min={15}
                      max={180}
                      step={15}
                      value={musicDuration}
                      onChange={(e) => setMusicDuration(Number(e.target.value))}
                    />
                  </div>
                  <div className="field-group">
                    <label className="field-label">
                      <span>Tempo</span>
                      <span style={{ fontFamily: 'var(--font-mono)' }}>{musicBpm} BPM</span>
                    </label>
                    <input
                      type="range"
                      min={70}
                      max={140}
                      step={2}
                      value={musicBpm}
                      onChange={(e) => setMusicBpm(Number(e.target.value))}
                    />
                  </div>
                </div>
              </div>
            ) : musicMode === 'offline' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-2)', lineHeight: 1.4 }}>
                  Generate warm, copyright-free Japanese coastal BGM offline in seconds (no API key needed).
                </div>
                <div className="field-group">
                  <label className="field-label">Mood Preset</label>
                  <select value={musicMood} onChange={(e) => setMusicMood(e.target.value as typeof musicMood)}>
                    <option value="coastal_guitar">Warm Coastal Acoustic Guitar</option>
                    <option value="playful_stroll">Playful Cat Stroll (Upbeat)</option>
                    <option value="sunset_piano">Harbor Sunset Cozy Piano</option>
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label">
                    <span>Duration</span>
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{musicDuration}s</span>
                  </label>
                  <input
                    type="range"
                    min={15}
                    max={240}
                    step={15}
                    value={musicDuration}
                    onChange={(e) => setMusicDuration(Number(e.target.value))}
                  />
                </div>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
                <div style={{ fontSize: 11.5, color: 'var(--text-2)', lineHeight: 1.4 }}>
                  Generate studio-grade AI music using <strong>Google Lyria 3.5</strong> via your Gemini API key.
                </div>
                <div className="field-group">
                  <label className="field-label">Lyria Model</label>
                  <select value={lyriaModel} onChange={(e) => setLyriaModel(e.target.value as typeof lyriaModel)}>
                    <option value="lyria-3-clip-preview">Lyria 3 Clip (30s fast)</option>
                    <option value="lyria-3.5">Lyria 3.5 (Full Song)</option>
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label">Quick Shio-machi Presets</label>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                    {[
                      {
                        label: 'Acoustic Morning',
                        p: 'Warm calming Japanese coastal acoustic guitar instrumental, gentle fingerpicking, cozy slice-of-life drama, no vocals'
                      },
                      {
                        label: 'Playful Cats',
                        p: 'Lighthearted quirky Japanese slice-of-life comedy BGM, playful ukulele, soft pizzicato strings and marimba, cheerful, instrumental only'
                      },
                      {
                        label: 'Sunset Harbor',
                        p: 'Nostalgic warm Japanese sunset piano and soft acoustic guitar instrumental, peaceful coastal town evening, heartwarming, no vocals'
                      }
                    ].map((pr) => (
                      <button
                        key={pr.label}
                        className="btn btn-sm"
                        onClick={() => setMusicPrompt(pr.p)}
                      >
                        {pr.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field-group">
                  <label className="field-label">Music Prompt</label>
                  <textarea
                    rows={3}
                    value={musicPrompt}
                    onChange={(e) => setMusicPrompt(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Gemini API Key (saved locally)</label>
                  <input
                    type="password"
                    placeholder="AIza... (or uses GEMINI_API_KEY env)"
                    value={geminiKey}
                    onChange={(e) => setGeminiKey(e.target.value)}
                  />
                </div>
              </div>
            )}

            <button
              className="btn btn-primary"
              disabled={generatingMusic}
              onClick={handleGenerateMusic}
            >
              <Sparkles size={14} />
              {generatingMusic ? 'Composing BGM...' : 'Generate & Add to A1 Audio'}
            </button>

            {musicMsg && (
              <div
                style={{
                  fontSize: 11.5,
                  padding: '8px 10px',
                  borderRadius: 7,
                  background: musicMsg.startsWith('Error') ? 'rgba(244,63,94,0.14)' : 'rgba(20,184,166,0.14)',
                  color: musicMsg.startsWith('Error') ? '#fda4af' : '#5eead4'
                }}
              >
                {musicMsg}
              </div>
            )}

            {media.filter((m) => m.kind === 'audio').length > 0 && (
              <>
                <div className="divider" />
                <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-2)' }}>
                  AUDIO LIBRARY ({media.filter((m) => m.kind === 'audio').length})
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {media
                    .filter((m) => m.kind === 'audio')
                    .map((a) => (
                      <div
                        key={a.id}
                        onClick={() => onAddAudioClip(a)}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          gap: 8,
                          padding: '7px 9px',
                          background: 'var(--bg-2)',
                          border: '1px solid var(--border)',
                          borderRadius: 7,
                          cursor: 'pointer'
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', gap: 7, overflow: 'hidden' }}>
                          <Music size={13} color="var(--green)" />
                          <span style={{ fontSize: 11.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {a.name}
                          </span>
                        </div>
                        <span style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--accent)', flexShrink: 0 }}>
                          {formatShortSec(a.duration)} +
                        </span>
                      </div>
                    ))}
                </div>
              </>
            )}
          </>
        )}

        {/* TRANSITIONS TAB */}
        {tab === 'transitions' && (
          <>
            <div style={{ fontSize: 11.5, color: 'var(--text-2)', lineHeight: 1.4 }}>
              Click a transition badge between two video clips on the timeline to edit it individually, or click any card below to apply across all cuts.
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {TRANSITION_LIST.map((t) => (
                <button
                  key={t.type}
                  className="btn"
                  style={{
                    flexDirection: 'column',
                    alignItems: 'flex-start',
                    padding: '9px 10px',
                    height: 'auto',
                    textAlign: 'left',
                    whiteSpace: 'normal'
                  }}
                  onClick={() => onApplyTransitionAll(t.type, t.type === 'none' ? 0 : 0.6)}
                >
                  <strong style={{ fontSize: 12, color: 'var(--text-0)' }}>{t.label}</strong>
                  <span style={{ fontSize: 10.5, color: 'var(--text-2)' }}>{t.desc}</span>
                </button>
              ))}
            </div>
          </>
        )}

        {/* BROADCAST TITLES & OVERLAYS TAB */}
        {tab === 'overlays' && (
          <>
            <div style={{ fontSize: 11.5, color: 'var(--text-2)', lineHeight: 1.4 }}>
              TV-broadcast typography titles placed cleanly in corners (at {formatShortSec(playhead)}). Drag on the monitor or pick a corner in the Inspector.
            </div>
            <button className="btn" style={{ justifyContent: 'flex-start', padding: 9 }} onClick={() => createPresetOverlay('jp_drama_corner', 'title_card')}>
              <Type size={15} color="var(--accent)" />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 600 }}>NHK / J-Drama Corner Title</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-2)' }}>Editorial serif + gold rule, no box</div>
              </div>
            </button>
            <button className="btn" style={{ justifyContent: 'flex-start', padding: 9 }} onClick={() => createPresetOverlay('jp_vertical', 'title_card')}>
              <Sparkles size={15} color="#fda4af" />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 600 }}>Japanese Vertical Mincho (縦書き)</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-2)' }}>Top-right vertical cinema title</div>
              </div>
            </button>
            <button className="btn" style={{ justifyContent: 'flex-start', padding: 9 }} onClick={() => createPresetOverlay('editorial_chapter', 'lower_third')}>
              <Layers size={15} color="var(--teal)" />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 600 }}>Minimal Corner Chapter</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-2)' }}>Slim vertical gold bar + chapter label</div>
              </div>
            </button>
            <button className="btn" style={{ justifyContent: 'flex-start', padding: 9 }} onClick={() => createPresetOverlay('cinema_minimal', 'title_card')}>
              <Plus size={15} color="var(--blue)" />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 600 }}>Cinema Festival Minimal</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-2)' }}>Wide-tracked clean serif, no box</div>
              </div>
            </button>
            <button className="btn" style={{ justifyContent: 'flex-start', padding: 9 }} onClick={() => createPresetOverlay('broadcast_bar', 'lower_third')}>
              <Layers size={15} color="var(--purple)" />
              <div style={{ textAlign: 'left' }}>
                <div style={{ fontWeight: 600 }}>Broadcast Lower-Third</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-2)' }}>Frosted accent bar for cast / location</div>
              </div>
            </button>

            <div className="divider" />
            <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-2)' }}>IMAGE OVERLAYS</div>
            <div className="media-grid">
              {media.filter((m) => m.kind === 'image').map((img) => (
                <div key={img.id} className="media-card" onClick={() => onAddImageOverlay(img)}>
                  <div className="media-thumb">
                    <img src={img.url} alt={img.name} />
                  </div>
                  <div className="media-info">
                    <div className="media-name">{img.name}</div>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}

        {/* CAPTIONS TAB */}
        {tab === 'captions' && (
          <>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, background: 'var(--bg-2)', padding: 10, borderRadius: 8, border: '1px solid var(--border)' }}>
              <div style={{ fontSize: 11, fontWeight: 600, color: 'var(--teal)' }}>
                Language Visibility (Separate Boxes)
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={timeline.captionStyle.primary?.visible !== false}
                    onChange={(e) =>
                      onUpdateCaptionStyle({
                        primary: { ...timeline.captionStyle.primary, visible: e.target.checked }
                      })
                    }
                  />
                  Japanese (1st)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer', color: 'var(--accent)' }}>
                  <input
                    type="checkbox"
                    checked={timeline.captionStyle.secondary?.visible !== false}
                    onChange={(e) =>
                      onUpdateCaptionStyle({
                        secondary: { ...timeline.captionStyle.secondary, visible: e.target.checked }
                      })
                    }
                  />
                  English (2nd)
                </label>
              </div>
              <button
                className="btn btn-teal btn-sm"
                onClick={handleSyncToAudio}
                disabled={syncingAudio || timeline.captions.length === 0}
                title="Analyze each clip's audio with FFmpeg and snap captions to spoken dialogue"
              >
                <Sparkles size={13} />
                {syncingAudio ? 'Syncing to Audio...' : 'Auto-Sync Captions to Audio'}
              </button>
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <button
                className="btn btn-primary"
                style={{ flex: 1 }}
                onClick={() =>
                  onAddCaption({
                    id: `cap-${Date.now()}`,
                    start: Math.round(playhead * 10) / 10,
                    end: Math.round((playhead + 3) * 10) / 10,
                    speaker: 'Mikan',
                    jpText: '新しい字幕',
                    enText: 'New subtitle line',
                    text: '新しい字幕\nNew subtitle line'
                  })
                }
              >
                <Plus size={13} /> Add
              </button>
              <button
                className="btn"
                title="Re-import dialogue from episode scripts"
                disabled={syncingAudio}
                onClick={handleImportFromScript}
              >
                Script
              </button>
              <button
                className="btn"
                title="Download .SRT subtitle file"
                disabled={timeline.captions.length === 0}
                onClick={() => api.exportSrt(projectId, timeline.captions, timeline.captionStyle)}
              >
                <Download size={13} /> .SRT
              </button>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {timeline.captions.length === 0 ? (
                <div style={{ color: 'var(--text-2)', fontSize: 11.5, textAlign: 'center', padding: 14 }}>
                  No captions yet. Add one manually or import directly from your episode markdown scripts.
                </div>
              ) : (
                timeline.captions
                  .slice()
                  .sort((a, b) => a.start - b.start)
                  .map((c) => (
                    <div
                      key={c.id}
                      onClick={() => onSelectCaption(c.id)}
                      style={{
                        background: 'var(--bg-2)',
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        padding: '7px 9px',
                        cursor: 'pointer'
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10.5, fontFamily: 'var(--font-mono)', color: 'var(--teal)' }}>
                        <span>{formatShortSec(c.start)} → {formatShortSec(c.end)}</span>
                        <span>{c.speaker || ''}</span>
                      </div>
                      <div style={{ fontSize: 11.5, marginTop: 3, whiteSpace: 'pre-wrap' }}>{c.text}</div>
                    </div>
                  ))
              )}
            </div>
          </>
        )}

        {/* FILTERS / COLOR TAB */}
        {tab === 'filters' && (
          <>
            <div style={{ fontSize: 11.5, color: 'var(--text-2)' }}>
              {selectedVideoClipId
                ? 'Click a cinematic LUT / look to apply to the selected video clip.'
                : 'Select a video clip on the timeline (or click below to apply to all clips).'}
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {FILTER_PRESETS.map((fp) => (
                <button
                  key={fp.preset}
                  className="btn"
                  style={{ justifyContent: 'flex-start', padding: 8, gap: 10 }}
                  onClick={() => onApplyFilterPreset(fp.preset)}
                >
                  <span
                    style={{
                      width: 34,
                      height: 22,
                      borderRadius: 4,
                      background: fp.swatch,
                      border: '1px solid rgba(255,255,255,0.2)',
                      flexShrink: 0
                    }}
                  />
                  <span>{fp.label}</span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};
