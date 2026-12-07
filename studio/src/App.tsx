import React, { useCallback, useEffect, useState } from 'react';
import { Clapperboard, LayoutDashboard, RefreshCw } from 'lucide-react';
import { api } from './api';
import { Dashboard } from './components/Dashboard';
import { Editor } from './components/Editor';
import { BackupsModal } from './components/HealthModals';
import { LoadingOverlay } from './components/LoadingOverlay';
import type { MediaAsset, Project, WorkspacePayload } from './types';

export default function App() {
  const [view, setView] = useState<'dashboard' | 'editor'>('dashboard');
  const [workspace, setWorkspace] = useState<WorkspacePayload | null>(null);
  const [media, setMedia] = useState<MediaAsset[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showBackups, setShowBackups] = useState(false);
  const [syncing, setSyncing] = useState(false);

  const refreshAll = useCallback(async () => {
    setSyncing(true);
    try {
      const [ws, m] = await Promise.all([api.getWorkspace(), api.getMedia()]);
      setWorkspace(ws);
      setMedia(m.media);
      setError(null);
      if (!activeProjectId && ws.projects.length > 0) {
        setActiveProjectId(ws.projects[0].id);
      }
      await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
    } catch (err) {
      setError(String(err));
    } finally {
      setSyncing(false);
    }
  }, [activeProjectId]);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const activeProject: Project | undefined =
    workspace?.projects.find((p) => p.id === activeProjectId) || workspace?.projects[0];

  const handleOpenEditor = (proj: Project) => {
    setActiveProjectId(proj.id);
    setView('editor');
  };

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">
            <Clapperboard size={16} />
          </div>
          <span>Shio-machi Studio</span>
          <span className="pill pill-in_production" style={{ fontSize: 10 }}>
            LOCAL PRO NLE
          </span>
        </div>

        <nav className="nav-tabs">
          <button
            className={`nav-tab ${view === 'dashboard' ? 'active' : ''}`}
            onClick={() => setView('dashboard')}
          >
            <LayoutDashboard size={14} />
            Project Dashboard
          </button>
          <button
            className={`nav-tab ${view === 'editor' ? 'active' : ''}`}
            disabled={!activeProject}
            onClick={() => setView('editor')}
          >
            <Clapperboard size={14} />
            Movie Editor
          </button>
        </nav>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button className="btn btn-sm" onClick={() => setShowBackups(true)} title="Back up or restore all projects">
            Backups
          </button>
          <button className="btn btn-sm" onClick={refreshAll} disabled={syncing} title="Rescan workspace files & clips">
            <RefreshCw size={12} className={syncing ? 'studio-spin' : ''} /> {syncing ? 'Syncing...' : 'Sync Workspace'}
          </button>
        </div>
      </header>

      {showBackups && (
        <BackupsModal onClose={() => setShowBackups(false)} onRestored={() => window.location.reload()} />
      )}

      <LoadingOverlay
        open={!error && (!workspace || syncing)}
        title={!workspace ? 'Loading Shio-machi Studio...' : 'Synchronizing Workspace...'}
        subtitle="Scanning episode scripts, indexing film clips, and verifying timeline & subtitle components."
        steps={[
          { label: 'Scan episode scripts & segments', active: !workspace || syncing, done: Boolean(workspace) && !syncing },
          { label: 'Index local media library & thumbnails', active: !workspace || syncing, done: media.length > 0 && !syncing },
          { label: 'Mount editor & timeline components', active: syncing, done: Boolean(workspace) && !syncing }
        ]}
      />

      {error ? (
        <div style={{ padding: 30, color: '#fda4af' }}>
          <strong>Failed to connect to local Studio API:</strong> {error}
        </div>
      ) : !workspace ? (
        <div style={{ flex: 1 }} />
      ) : view === 'dashboard' ? (
        <Dashboard
          workspace={workspace}
          media={media}
          onRefresh={refreshAll}
          onOpenEditor={handleOpenEditor}
        />
      ) : activeProject ? (
        <Editor
          project={activeProject}
          media={media}
          onRefreshAll={refreshAll}
          onBackToDashboard={() => {
            refreshAll();
            setView('dashboard');
          }}
        />
      ) : null}
    </div>
  );
}
