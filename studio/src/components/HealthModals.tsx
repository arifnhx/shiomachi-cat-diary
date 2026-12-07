import React, { useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, XCircle } from 'lucide-react';
import { api } from '../api';

interface CheckResult {
  ok: boolean;
  issues: Array<{ level: 'error' | 'warn' | 'info'; message: string }>;
  summary?: { scriptShots: number; videoFiles: number; timelineClips: number; captions: number };
}

export const CheckModal: React.FC<{ projectId: string; onClose: () => void }> = ({ projectId, onClose }) => {
  const [result, setResult] = useState<CheckResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api.checkProject(projectId).then(setResult).catch((e) => setError(String(e)));
  }, [projectId]);

  const icon = (level: string) =>
    level === 'error' ? <XCircle size={15} color="#fb7185" /> :
    level === 'warn' ? <AlertTriangle size={15} color="#fbbf24" /> :
    <Info size={15} color="#93c5fd" />;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 620 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span>Script &amp; Timeline Check</span>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body" style={{ maxHeight: '60vh', overflowY: 'auto' }}>
          {error && <div style={{ color: '#fda4af' }}>{error}</div>}
          {!result && !error && <div style={{ color: 'var(--text-2)' }}>Checking scripts, files and captions...</div>}
          {result && (
            <>
              {result.summary && (
                <div style={{ fontSize: 11.5, color: 'var(--text-2)', fontFamily: 'var(--font-mono)' }}>
                  {result.summary.scriptShots} script shots · {result.summary.videoFiles} video files ·{' '}
                  {result.summary.timelineClips} timeline clips · {result.summary.captions} captions
                </div>
              )}
              {result.issues.filter((i) => i.level !== 'info').length === 0 && (
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--green)', fontWeight: 600 }}>
                  <CheckCircle2 size={16} /> No problems found.
                </div>
              )}
              {result.issues.map((i, idx) => (
                <div key={idx} style={{ display: 'flex', gap: 9, alignItems: 'flex-start', fontSize: 12.5, lineHeight: 1.45 }}>
                  <span style={{ marginTop: 2 }}>{icon(i.level)}</span>
                  <span>{i.message}</span>
                </div>
              ))}
            </>
          )}
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};

interface BackupItem {
  name: string;
  size: number;
  createdAt: string;
  projects: number;
  clips: number;
  captions: number;
}

export const BackupsModal: React.FC<{ onClose: () => void; onRestored: () => void }> = ({ onClose, onRestored }) => {
  const [items, setItems] = useState<BackupItem[]>([]);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const load = () => api.listBackups().then((r) => setItems(r.backups)).catch((e) => setMsg(String(e)));
  useEffect(() => { load(); }, []);

  const create = async () => {
    setBusy(true);
    try {
      const r = await api.createBackup();
      setItems(r.backups);
      setMsg('Backup created.');
    } finally {
      setBusy(false);
    }
  };

  const restore = async (name: string) => {
    if (!window.confirm(`Restore all projects from this backup?\n\n${name}\n\nYour current state is backed up first.`)) return;
    setBusy(true);
    try {
      await api.restoreBackup(name);
      setMsg('Restored. Reloading...');
      onRestored();
      onClose();
    } catch (e) {
      setMsg(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" style={{ maxWidth: 640 }} onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <span>Project Backups</span>
          <button className="btn btn-ghost btn-sm" onClick={onClose}>✕</button>
        </div>
        <div className="modal-body" style={{ maxHeight: '58vh', overflowY: 'auto' }}>
          <div style={{ fontSize: 11.5, color: 'var(--text-2)', lineHeight: 1.45 }}>
            Snapshots of every project's timeline (cuts, captions, titles, BGM). One is saved automatically at most every 2 minutes while you edit; the newest 60 are kept.
          </div>
          <button className="btn btn-primary" onClick={create} disabled={busy}>Create backup now</button>
          {msg && <div style={{ fontSize: 12, color: 'var(--teal)' }}>{msg}</div>}
          {items.map((b) => (
            <div
              key={b.name}
              style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10,
                padding: '8px 10px', background: 'var(--bg-2)', border: '1px solid var(--border)', borderRadius: 8
              }}
            >
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 12, fontWeight: 600 }}>{new Date(b.createdAt).toLocaleString()}</div>
                <div style={{ fontSize: 11, color: 'var(--text-2)', fontFamily: 'var(--font-mono)' }}>
                  {b.projects} projects · {b.clips} clips · {b.captions} captions · {b.name.replace(/^store-.*Z-/, '').replace('.json', '')}
                </div>
              </div>
              <button className="btn btn-sm" onClick={() => restore(b.name)} disabled={busy}>Restore</button>
            </div>
          ))}
          {items.length === 0 && <div style={{ color: 'var(--text-2)', fontSize: 12 }}>No backups yet.</div>}
        </div>
        <div className="modal-foot">
          <button className="btn" onClick={onClose}>Close</button>
        </div>
      </div>
    </div>
  );
};
