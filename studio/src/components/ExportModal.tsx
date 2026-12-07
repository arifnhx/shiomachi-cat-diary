import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, Film, FolderOutput, Loader2, Scissors } from 'lucide-react';
import { api } from '../api';
import type { Project, RenderJob, TimelineState } from '../types';

interface ExportModalProps {
  project: Project;
  timeline: TimelineState;
  onClose: () => void;
  onExportComplete: () => Promise<void>;
}

type ExportTab = 'mp4' | 'capcut';

type CapCutExportResult = Awaited<ReturnType<typeof api.exportCapCut>>;

export const ExportModal: React.FC<ExportModalProps> = ({
  project,
  timeline,
  onClose,
  onExportComplete
}) => {
  const [tab, setTab] = useState<ExportTab>('mp4');
  const [resolution, setResolution] = useState(
    timeline.aspectRatio === '9:16'
      ? '1080x1920'
      : timeline.aspectRatio === '1:1'
      ? '1080x1080'
      : '1920x1080'
  );
  const [crf, setCrf] = useState(18);
  const [filename, setFilename] = useState(project.name);
  const [job, setJob] = useState<RenderJob | null>(null);
  const [error, setError] = useState<string | null>(null);

  // CapCut state
  const [capcutStatus, setCapcutStatus] = useState<{
    detected: boolean;
    draftsRoot: string;
  } | null>(null);
  const [capcutTarget, setCapcutTarget] = useState<'capcut' | 'exports'>('capcut');
  const [includeCaptions, setIncludeCaptions] = useState(true);
  const [includeOverlays, setIncludeOverlays] = useState(true);
  const [includeAudio, setIncludeAudio] = useState(true);
  const [capcutExporting, setCapcutExporting] = useState(false);
  const [capcutResult, setCapcutResult] = useState<CapCutExportResult | null>(null);

  useEffect(() => {
    api
      .getCapCutStatus()
      .then((s) => {
        setCapcutStatus(s);
        if (!s.detected) setCapcutTarget('exports');
      })
      .catch(() => {
        setCapcutStatus({ detected: false, draftsRoot: '' });
        setCapcutTarget('exports');
      });
  }, []);

  useEffect(() => {
    if (!job || job.status !== 'rendering') return;
    const timer = setInterval(async () => {
      try {
        const latest = await api.getJob(job.id);
        setJob(latest);
        if (latest.status === 'done') {
          clearInterval(timer);
          await onExportComplete();
        } else if (latest.status === 'error') {
          clearInterval(timer);
          setError(latest.error || 'FFmpeg render failed');
        }
      } catch (err) {
        clearInterval(timer);
        setError(String(err));
      }
    }, 600);
    return () => clearInterval(timer);
  }, [job, onExportComplete]);

  const handleStartMp4 = async () => {
    setError(null);
    try {
      const started = await api.startExport(project.id, {
        timeline,
        resolution,
        crf,
        filename
      });
      setJob(started);
    } catch (err) {
      setError(String(err));
    }
  };

  const handleExportCapCut = async () => {
    setError(null);
    setCapcutExporting(true);
    try {
      const result = await api.exportCapCut(project.id, {
        timeline,
        draftName: filename,
        resolution,
        target: capcutTarget,
        includeCaptions,
        includeOverlays,
        includeAudio
      });
      setCapcutResult(result);
    } catch (err) {
      setError(String(err));
    } finally {
      setCapcutExporting(false);
    }
  };

  const isBusy = job?.status === 'rendering' || capcutExporting;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            {tab === 'capcut' ? (
              <Scissors size={16} color="var(--accent)" />
            ) : (
              <Film size={16} color="var(--accent)" />
            )}
            {tab === 'capcut'
              ? 'Export to CapCut Desktop Project'
              : 'Export Movie (Local FFmpeg Render)'}
          </span>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>
            ✕
          </button>
        </div>

        {/* Mode switcher */}
        <div
          style={{
            display: 'flex',
            gap: 6,
            padding: '10px 16px 0',
            borderBottom: '1px solid var(--border)'
          }}
        >
          <button
            className={`btn btn-sm ${tab === 'mp4' ? 'btn-primary' : 'btn-ghost'}`}
            style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}
            disabled={isBusy}
            onClick={() => {
              setTab('mp4');
              setError(null);
            }}
          >
            <Film size={13} /> Render MP4
          </button>
          <button
            className={`btn btn-sm ${tab === 'capcut' ? 'btn-primary' : 'btn-ghost'}`}
            style={{ borderBottomLeftRadius: 0, borderBottomRightRadius: 0 }}
            disabled={isBusy}
            onClick={() => {
              setTab('capcut');
              setError(null);
            }}
          >
            <Scissors size={13} /> CapCut Draft Project
          </button>
        </div>

        <div className="modal-body">
          {tab === 'mp4' ? (
            !job ? (
              <>
                <div className="field-group">
                  <label className="field-label">Output Filename</label>
                  <input
                    type="text"
                    value={filename}
                    onChange={(e) => setFilename(e.target.value)}
                  />
                </div>
                <div className="field-row">
                  <div className="field-group">
                    <label className="field-label">Resolution</label>
                    <select value={resolution} onChange={(e) => setResolution(e.target.value)}>
                      <option value="1280x720">720p HD (1280×720)</option>
                      <option value="1920x1080">1080p Full HD (1920×1080)</option>
                      <option value="1080x1920">1080×1920 Vertical (Shorts)</option>
                      <option value="1080x1080">1080×1080 Square</option>
                    </select>
                  </div>
                  <div className="field-group">
                    <label className="field-label">Quality (H.264 CRF)</label>
                    <select value={crf} onChange={(e) => setCrf(Number(e.target.value))}>
                      <option value={16}>Master High (CRF 16)</option>
                      <option value={18}>YouTube Cinema (CRF 18)</option>
                      <option value={22}>Fast Web (CRF 22)</option>
                    </select>
                  </div>
                </div>
                <div
                  style={{
                    fontSize: 11.5,
                    color: 'var(--text-2)',
                    background: 'var(--bg-0)',
                    padding: 10,
                    borderRadius: 6,
                    border: '1px solid var(--border)'
                  }}
                >
                  Includes: <strong>{timeline.videoClips.length} video clip(s)</strong>,{' '}
                  <strong>
                    {Object.values(timeline.transitions).filter((t) => t.type !== 'none').length}{' '}
                    transition(s)
                  </strong>
                  , <strong>{timeline.overlays.length} overlay(s)</strong>,{' '}
                  <strong>{timeline.captions.length} burned-in caption(s)</strong>, and{' '}
                  <strong>{timeline.audioClips.length} audio track(s)</strong>.
                </div>
              </>
            ) : job.status === 'rendering' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12, padding: '8px 0' }}>
                <div
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 600 }}>
                    <Loader2 size={16} color="var(--accent)" />
                    Rendering with FFmpeg...
                  </span>
                  <span
                    style={{
                      fontFamily: 'var(--font-mono)',
                      fontWeight: 700,
                      color: 'var(--accent)'
                    }}
                  >
                    {job.progress}%
                  </span>
                </div>
                <div className="progress-bar">
                  <div className="progress-fill" style={{ width: `${job.progress}%` }} />
                </div>
                <div style={{ fontSize: 11.5, color: 'var(--text-2)' }}>
                  Encoding video transitions, color grades, overlays, and ASS subtitles into MP4...
                </div>
              </div>
            ) : job.status === 'done' && job.outputUrl ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    color: 'var(--green)',
                    fontWeight: 600
                  }}
                >
                  <CheckCircle2 size={18} />
                  Export Complete! Saved to studio/exports/{job.fileName}
                </div>
                <video
                  src={job.outputUrl}
                  controls
                  style={{ width: '100%', borderRadius: 8, background: '#000', maxHeight: 240 }}
                />
              </div>
            ) : null
          ) : !capcutResult ? (
            <>
              <div className="field-group">
                <label className="field-label">CapCut Project Name</label>
                <input
                  type="text"
                  value={filename}
                  onChange={(e) => setFilename(e.target.value)}
                />
              </div>

              <div className="field-row">
                <div className="field-group">
                  <label className="field-label">Canvas Resolution</label>
                  <select value={resolution} onChange={(e) => setResolution(e.target.value)}>
                    <option value="1920x1080">1080p Full HD (1920×1080)</option>
                    <option value="1280x720">720p HD (1280×720)</option>
                    <option value="1080x1920">1080×1920 Vertical (Shorts)</option>
                    <option value="1080x1080">1080×1080 Square</option>
                  </select>
                </div>
                <div className="field-group">
                  <label className="field-label">Destination</label>
                  <select
                    value={capcutTarget}
                    onChange={(e) => setCapcutTarget(e.target.value as 'capcut' | 'exports')}
                  >
                    <option value="capcut" disabled={!capcutStatus?.detected}>
                      {capcutStatus?.detected
                        ? 'CapCut Desktop Drafts (Direct)'
                        : 'CapCut Desktop (Not Detected)'}
                    </option>
                    <option value="exports">Studio Exports Folder (studio/exports/capcut)</option>
                  </select>
                </div>
              </div>

              <div
                style={{
                  display: 'flex',
                  gap: 14,
                  flexWrap: 'wrap',
                  fontSize: 12,
                  color: 'var(--text-1)',
                  padding: '4px 0'
                }}
              >
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={includeAudio}
                    onChange={(e) => setIncludeAudio(e.target.checked)}
                  />
                  BGM / Audio ({timeline.audioClips.length})
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={includeCaptions}
                    onChange={(e) => setIncludeCaptions(e.target.checked)}
                  />
                  Editable Captions ({timeline.captions.length})
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={includeOverlays}
                    onChange={(e) => setIncludeOverlays(e.target.checked)}
                  />
                  Title Overlays ({timeline.overlays.length})
                </label>
              </div>

              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--text-2)',
                  background: 'var(--bg-0)',
                  padding: 10,
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  lineHeight: 1.5
                }}
              >
                Creates a native editable CapCut Desktop draft with{' '}
                <strong>{timeline.videoClips.length} separate video clip(s)</strong> (preserving
                trims, speeds, volumes &amp; crops), separate audio &amp; JP/EN text tracks, plus
                bonus <code>.srt</code> subtitle files inside <code>subtitles/</code>.
                <br />
                <span style={{ opacity: 0.85 }}>
                  Tip: Close &amp; reopen CapCut Desktop after exporting so the new project appears
                  at the top of your Home screen.
                </span>
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  color: 'var(--green)',
                  fontWeight: 600
                }}
              >
                <CheckCircle2 size={18} />
                CapCut Draft Created: {capcutResult.draftName}
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--text-2)',
                  background: 'var(--bg-0)',
                  padding: 10,
                  borderRadius: 6,
                  border: '1px solid var(--border)',
                  lineHeight: 1.55
                }}
              >
                <div>
                  <strong>Saved to:</strong>{' '}
                  <code style={{ wordBreak: 'break-all' }}>{capcutResult.draftDir}</code>
                </div>
                <div style={{ marginTop: 6 }}>
                  <strong>Timeline:</strong> {capcutResult.stats.videoClips} video clip(s),{' '}
                  {capcutResult.stats.audioClips} audio clip(s), {capcutResult.stats.captions}{' '}
                  caption segment(s), {capcutResult.stats.overlays} overlay(s) across{' '}
                  {capcutResult.stats.tracks} track(s) ({capcutResult.duration}s @{' '}
                  {capcutResult.resolution}).
                </div>
                {capcutResult.stats.srtFiles > 0 && (
                  <div style={{ marginTop: 4 }}>
                    <strong>Bonus SRTs:</strong> {capcutResult.stats.srtFiles} file(s) saved in{' '}
                    <code>subtitles/</code>.
                  </div>
                )}
                {capcutResult.registeredInCapCut && (
                  <div style={{ marginTop: 6, color: 'var(--green)' }}>
                    Registered in CapCut Desktop. Reopen CapCut to see it at the top of your
                    projects list!
                  </div>
                )}
              </div>
              {capcutResult.warnings.length > 0 && (
                <div
                  style={{
                    fontSize: 11.5,
                    color: '#fcd34d',
                    background: 'rgba(245,158,11,0.12)',
                    padding: 10,
                    borderRadius: 6
                  }}
                >
                  <strong>Notes:</strong>
                  <ul style={{ margin: '4px 0 0 16px', padding: 0 }}>
                    {capcutResult.warnings.map((w, i) => (
                      <li key={i}>{w}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}

          {error && (
            <div
              style={{
                color: '#fda4af',
                background: 'rgba(244,63,94,0.12)',
                padding: 10,
                borderRadius: 6,
                fontSize: 12
              }}
            >
              {error}
            </div>
          )}
        </div>

        <div className="modal-foot">
          <button className="btn" onClick={onClose}>
            {job?.status === 'done' || capcutResult ? 'Close' : 'Cancel'}
          </button>

          {tab === 'mp4' && !job && (
            <button
              className="btn btn-primary"
              disabled={timeline.videoClips.length === 0}
              onClick={handleStartMp4}
            >
              <Film size={14} /> Start Render
            </button>
          )}
          {tab === 'mp4' && job?.status === 'done' && job.outputUrl && (
            <a
              href={job.outputUrl}
              download={job.fileName}
              className="btn btn-primary"
              style={{ textDecoration: 'none' }}
            >
              <Download size={14} /> Download MP4
            </a>
          )}

          {tab === 'capcut' && !capcutResult && (
            <button
              className="btn btn-primary"
              disabled={timeline.videoClips.length === 0 || capcutExporting}
              onClick={handleExportCapCut}
            >
              {capcutExporting ? (
                <>
                  <Loader2 size={14} /> Exporting...
                </>
              ) : (
                <>
                  <FolderOutput size={14} /> Export CapCut Project
                </>
              )}
            </button>
          )}
          {tab === 'capcut' && capcutResult && (
            <button className="btn btn-primary" onClick={() => setCapcutResult(null)}>
              Export Another
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
