import React, { useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronRight,
  Clapperboard,
  Copy,
  Download,
  Film,
  FolderOpen,
  Image as ImageIcon,
  Plus,
  Sparkles,
  Trash2,
  Video
} from 'lucide-react';
import { api } from '../api';
import type { ClipStage, MediaAsset, Project, WorkspacePayload } from '../types';
import { LoadingOverlay } from './LoadingOverlay';

interface DashboardProps {
  workspace: WorkspacePayload;
  media: MediaAsset[];
  onRefresh: () => Promise<void>;
  onOpenEditor: (project: Project) => void;
}

const STAGES: ClipStage[] = ['scripted', 'storyboarded', 'generated', 'editing', 'done'];
const STAGE_LABELS: Record<ClipStage, string> = {
  scripted: 'Scripted',
  storyboarded: 'Storyboarded',
  generated: 'Generated',
  editing: 'In Edit',
  done: 'Done'
};

export const Dashboard: React.FC<DashboardProps> = ({
  workspace,
  media,
  onRefresh,
  onOpenEditor
}) => {
  const [expandedSegs, setExpandedSegs] = useState<Record<string, boolean>>({ 'ep01-1': true });
  const [openPromptKey, setOpenPromptKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showNewModal, setShowNewModal] = useState(false);
  const [newName, setNewName] = useState('');
  const [newEpCode, setNewEpCode] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [busyDemo, setBusyDemo] = useState(false);
  const [creatingProject, setCreatingProject] = useState(false);

  const allScriptClips = workspace.episodes.flatMap((ep) =>
    ep.segments.flatMap((seg) => seg.clips)
  );
  const doneClipsCount = allScriptClips.filter(
    (c) => workspace.clipStatuses[c.key] === 'done' || workspace.clipStatuses[c.key] === 'generated'
  ).length;
  const totalExports = workspace.projects.reduce((sum, p) => sum + (p.exports?.length || 0), 0);
  const videoAssetsCount = media.filter((m) => m.kind === 'video').length;

  const toggleSeg = (key: string) =>
    setExpandedSegs((prev) => ({ ...prev, [key]: !prev[key] }));

  const cycleStage = async (clipKey: string) => {
    const current = workspace.clipStatuses[clipKey] || 'scripted';
    const next = STAGES[(STAGES.indexOf(current) + 1) % STAGES.length];
    await api.setClipStatus(clipKey, next);
    await onRefresh();
  };

  const setStage = async (clipKey: string, stage: ClipStage) => {
    await api.setClipStatus(clipKey, stage);
    await onRefresh();
  };

  const handleCopy = async (id: string, text: string) => {
    await navigator.clipboard.writeText(text);
    setCopiedKey(id);
    setTimeout(() => setCopiedKey(null), 1600);
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim() || creatingProject) return;
    setCreatingProject(true);
    try {
      const created = await api.createProject({
        name: newName.trim(),
        episodeCode: newEpCode.trim(),
        description: newDesc.trim()
      });
      setNewName('');
      setNewEpCode('');
      setNewDesc('');
      setShowNewModal(false);
      await onRefresh();
      onOpenEditor(created);
    } finally {
      setCreatingProject(false);
    }
  };

  const handleDeleteProject = async (proj: Project) => {
    if (!window.confirm(`Delete project "${proj.name}"?`)) return;
    await api.deleteProject(proj.id);
    await onRefresh();
  };

  const handleGenerateDemo = async () => {
    setBusyDemo(true);
    try {
      await api.generateDemoClips();
      await onRefresh();
    } finally {
      setBusyDemo(false);
    }
  };

  return (
    <div className="dashboard">
      <LoadingOverlay
        open={creatingProject || busyDemo}
        title={creatingProject ? 'Creating New Film Project...' : 'Generating Demo Film Clips...'}
        subtitle="Preparing project timeline, indexing media assets, and loading editor components."
        steps={[
          { label: creatingProject ? 'Initialize project & episode metadata' : 'Render demo video clips', active: true },
          { label: 'Sync workspace & media library', active: true },
          { label: 'Prepare Movie Editor workspace', active: false }
        ]}
      />
      <div className="dash-inner">
        {/* Header */}
        <div className="dash-header">
          <div>
            <h1 className="dash-title">{workspace.workspaceName} — Production Studio</h1>
            <p className="dash-subtitle">
              Track episodes, storyboards, and Google Flow clips, then cut, transition, caption &amp; export locally with FFmpeg.
            </p>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {videoAssetsCount === 0 && (
              <button className="btn btn-teal" onClick={handleGenerateDemo} disabled={busyDemo}>
                <Sparkles size={14} />
                {busyDemo ? 'Generating Demo Clips...' : 'Generate 4 Demo Clips'}
              </button>
            )}
            <button className="btn btn-primary" onClick={() => setShowNewModal(true)}>
              <Plus size={15} />
              New Video Project
            </button>
          </div>
        </div>

        {/* KPI Cards */}
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Active Projects</span>
              <FolderOpen size={14} color="var(--accent)" />
            </div>
            <div className="kpi-value">{workspace.projects.length}</div>
            <div className="kpi-sub">{workspace.episodes.length} synced episode script(s)</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Scripted 15s Clips</span>
              <Clapperboard size={14} color="var(--purple)" />
            </div>
            <div className="kpi-value">
              {doneClipsCount} <span style={{ fontSize: 14, color: 'var(--text-2)' }}>/ {allScriptClips.length}</span>
            </div>
            <div className="kpi-sub">Generated or finished clips</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Local Media Library</span>
              <Video size={14} color="var(--teal)" />
            </div>
            <div className="kpi-value">{videoAssetsCount}</div>
            <div className="kpi-sub">{media.length} total files (video, audio, refs)</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">
              <span>Rendered Movies</span>
              <Film size={14} color="var(--green)" />
            </div>
            <div className="kpi-value">{totalExports}</div>
            <div className="kpi-sub">Saved locally in studio/exports/</div>
          </div>
        </div>

        {/* Projects Grid */}
        <div className="section-card">
          <div className="section-head">
            <div className="section-title">
              <Film size={16} color="var(--accent)" />
              Projects &amp; Timelines
            </div>
            <span style={{ color: 'var(--text-2)', fontSize: 12 }}>
              Click any project to open the full NLE Movie Editor
            </span>
          </div>
          <div className="projects-grid">
            {workspace.projects.map((proj) => {
              const clipCount = proj.timeline?.videoClips?.length || 0;
              const ovCount = proj.timeline?.overlays?.length || 0;
              const capCount = proj.timeline?.captions?.length || 0;
              return (
                <div key={proj.id} className="project-card">
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: 14 }}>{proj.name}</div>
                      <div style={{ color: 'var(--text-2)', fontSize: 11.5, marginTop: 3 }}>
                        {proj.description || 'Local video editing project'}
                      </div>
                    </div>
                    <span className={`pill pill-${proj.status}`}>
                      {proj.status.replace('_', ' ')}
                    </span>
                  </div>

                  <div style={{ display: 'flex', gap: 10, fontSize: 11.5, color: 'var(--text-1)', fontFamily: 'var(--font-mono)' }}>
                    <span>{clipCount} clips</span>
                    <span>•</span>
                    <span>{ovCount} overlays</span>
                    <span>•</span>
                    <span>{capCount} captions</span>
                  </div>

                  {proj.exports && proj.exports.length > 0 && (
                    <div style={{ background: 'var(--bg-0)', padding: '7px 9px', borderRadius: 6, border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                      <span style={{ fontSize: 11, color: 'var(--green)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        Latest: {proj.exports[0].fileName}
                      </span>
                      <a
                        href={proj.exports[0].url}
                        download={proj.exports[0].fileName}
                        className="btn btn-sm"
                        style={{ textDecoration: 'none' }}
                      >
                        <Download size={12} /> MP4
                      </a>
                    </div>
                  )}

                  <div style={{ display: 'flex', gap: 8, marginTop: 'auto', paddingTop: 4 }}>
                    <button
                      className="btn btn-primary"
                      style={{ flex: 1 }}
                      onClick={() => onOpenEditor(proj)}
                    >
                      <Clapperboard size={14} />
                      Open Movie Editor
                    </button>
                    <button
                      className="btn btn-icon btn-danger"
                      title="Delete Project"
                      onClick={() => handleDeleteProject(proj)}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Episode Script & Clip Pipeline Tracker */}
        {workspace.episodes.map((ep) => (
          <div key={ep.episodeCode} className="section-card">
            <div className="section-head">
              <div className="section-title">
                <Clapperboard size={16} color="var(--teal)" />
                <span>
                  {ep.episodeCode.toUpperCase()} — {ep.title}
                </span>
                <span className="pill pill-in_production">
                  {ep.segments.length} Segments • {ep.segments.reduce((s, seg) => s + seg.clips.length, 0)} Clips
                </span>
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-2)' }}>
                {ep.clipFiles.length} video file(s) in <code>episodes/{ep.episodeCode}/clips/</code>
              </div>
            </div>

            <div className="segment-list">
              {ep.segments.map((seg) => {
                const segKey = `${ep.episodeCode}-${seg.segmentNumber}`;
                const isOpen = !!expandedSegs[segKey];
                const segDone = seg.clips.filter(
                  (c) => workspace.clipStatuses[c.key] === 'done'
                ).length;

                return (
                  <div key={segKey} className="segment-block">
                    <div className="segment-head" onClick={() => toggleSeg(segKey)}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                        <strong>Segment {seg.segmentNumber}</strong>
                        <span style={{ color: 'var(--text-1)', fontSize: 12 }}>
                          {seg.description || seg.fileName}
                        </span>
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-2)' }}>
                          {segDone}/{seg.clips.length} done
                        </span>
                      </div>
                    </div>

                    {isOpen && (
                      <table className="clip-table">
                        <thead>
                          <tr>
                            <th style={{ width: 90 }}>Clip</th>
                            <th style={{ width: 110 }}>Time</th>
                            <th>Scene Title</th>
                            <th style={{ width: 110 }}>Dialogue</th>
                            <th style={{ width: 155 }}>Status</th>
                            <th style={{ width: 145 }}>Prompts</th>
                          </tr>
                        </thead>
                        <tbody>
                          {seg.clips.map((clip) => {
                            const status = workspace.clipStatuses[clip.key] || 'scripted';
                            const showPrompts = openPromptKey === clip.key;
                            return (
                              <React.Fragment key={clip.key}>
                                <tr>
                                  <td style={{ fontFamily: 'var(--font-mono)', fontWeight: 600 }}>
                                    Clip {String(clip.clipNumber).padStart(2, '0')}
                                  </td>
                                  <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-2)' }}>
                                    {clip.timeRange}
                                  </td>
                                  <td>
                                    <div style={{ fontWeight: 500 }}>{clip.title}</div>
                                  </td>
                                  <td style={{ color: 'var(--text-2)', fontSize: 11.5 }}>
                                    {clip.dialogues.length} line(s)
                                  </td>
                                  <td>
                                    <select
                                      value={status}
                                      onChange={(e) => setStage(clip.key, e.target.value as ClipStage)}
                                      style={{ width: 135, padding: '4px 7px' }}
                                    >
                                      {STAGES.map((st) => (
                                        <option key={st} value={st}>
                                          {STAGE_LABELS[st]}
                                        </option>
                                      ))}
                                    </select>
                                  </td>
                                  <td>
                                    <button
                                      className="btn btn-sm"
                                      onClick={() => setOpenPromptKey(showPrompts ? null : clip.key)}
                                    >
                                      {showPrompts ? 'Hide Prompts' : 'View Prompts'}
                                    </button>
                                  </td>
                                </tr>
                                {showPrompts && (
                                  <tr>
                                    <td colSpan={6} style={{ padding: 0 }}>
                                      <div className="prompt-drawer">
                                        <div className="prompt-box">
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <strong style={{ fontSize: 12, color: 'var(--purple)' }}>
                                              Storyboard Prompt (Nano Banana 2.1)
                                            </strong>
                                            <button
                                              className="btn btn-sm"
                                              onClick={() => handleCopy(clip.key + '-sb', clip.storyboardPrompt)}
                                            >
                                              {copiedKey === clip.key + '-sb' ? <Check size={12} /> : <Copy size={12} />}
                                              {copiedKey === clip.key + '-sb' ? 'Copied' : 'Copy'}
                                            </button>
                                          </div>
                                          <pre>{clip.storyboardPrompt || 'No storyboard prompt parsed.'}</pre>
                                        </div>
                                        <div className="prompt-box">
                                          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                                            <strong style={{ fontSize: 12, color: 'var(--accent)' }}>
                                              Omni 1.2 Flash Video Prompt (15s · x1)
                                            </strong>
                                            <button
                                              className="btn btn-sm"
                                              onClick={() => handleCopy(clip.key + '-vid', clip.videoPrompt)}
                                            >
                                              {copiedKey === clip.key + '-vid' ? <Check size={12} /> : <Copy size={12} />}
                                              {copiedKey === clip.key + '-vid' ? 'Copied' : 'Copy'}
                                            </button>
                                          </div>
                                          <pre>{clip.videoPrompt || 'No video prompt parsed.'}</pre>
                                        </div>
                                      </div>
                                    </td>
                                  </tr>
                                )}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))}

        {/* Reference Gallery */}
        {workspace.referenceImages.length > 0 && (
          <div className="section-card">
            <div className="section-head">
              <div className="section-title">
                <ImageIcon size={16} color="var(--blue)" />
                Master Reference Sheets ({workspace.referenceImages.length})
              </div>
            </div>
            <div style={{ display: 'flex', gap: 12, padding: 14, flexWrap: 'wrap' }}>
              {workspace.referenceImages.map((ref) => (
                <div
                  key={ref.name}
                  style={{
                    width: 220,
                    background: 'var(--bg-2)',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                    overflow: 'hidden'
                  }}
                >
                  <img
                    src={ref.url}
                    alt={ref.name}
                    style={{ width: '100%', height: 124, objectFit: 'cover', display: 'block' }}
                  />
                  <div style={{ padding: '7px 9px', fontSize: 11.5, fontWeight: 500 }}>
                    {ref.name}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* New Project Modal */}
      {showNewModal && (
        <div className="modal-backdrop" onClick={() => setShowNewModal(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="modal-head">
              <span>Create New Video Project</span>
              <button className="btn btn-ghost btn-sm" onClick={() => setShowNewModal(false)}>✕</button>
            </div>
            <form onSubmit={handleCreateProject}>
              <div className="modal-body">
                <div className="field-group">
                  <label className="field-label">Project Title</label>
                  <input
                    type="text"
                    placeholder="e.g. Ep 02 — The Harbor Festival"
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    required
                    autoFocus
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Episode Code (optional)</label>
                  <input
                    type="text"
                    placeholder="e.g. ep02"
                    value={newEpCode}
                    onChange={(e) => setNewEpCode(e.target.value)}
                  />
                </div>
                <div className="field-group">
                  <label className="field-label">Description / Notes</label>
                  <textarea
                    rows={3}
                    placeholder="Short summary of this cut or episode..."
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-foot">
                <button type="button" className="btn" onClick={() => setShowNewModal(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary">
                  Create &amp; Open Editor
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
