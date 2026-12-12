import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Download, RefreshCw, RotateCcw, Upload, X } from 'lucide-react';
import type { TrackerApi } from '../hooks/useTracker';
import { useData } from '../data/DataContext';
import {
  formatSyncStatusLabel,
  isValidSyncToken,
  MIN_SYNC_TOKEN_LENGTH,
} from '../data/sync';
import type { BalanceMode } from '../types';
import type { ToastKind } from './Toast';

interface CompletionModalProps {
  open: boolean;
  isMobile: boolean;
  onClose: () => void;
  tracker: TrackerApi;
  visitedCount: number;
  totalRooms: number;
  completionPct: number;
  toast: (message: string, kind?: ToastKind) => void;
}

export function CompletionModal({
  open,
  isMobile,
  onClose,
  tracker,
  visitedCount,
  totalRooms,
  completionPct,
  toast,
}: CompletionModalProps) {
  const [text, setText] = useState('');
  const [status, setStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [syncDraft, setSyncDraft] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const { state, updateSettings, exportJson, importJson, resetAll, syncStatus, syncNow, setSyncToken } =
    tracker;
  const { areas: AREAS, roomsByArea } = useData();
  // An area counts as done when every room in it is visited — the same
  // definition the Areas codex Done button now writes (no separate
  // checkedAreas checklist anymore).
  const completedAreas = AREAS.filter((area) => {
    const rooms = roomsByArea.get(area.id) ?? [];
    return rooms.length > 0 && rooms.every((room) => Boolean(state.visitedRooms[room.id]));
  }).length;
  const savedSyncToken = (state.settings.syncToken ?? '').trim();
  const draftSyncToken = syncDraft.trim();
  const draftIsSaved = draftSyncToken === savedSyncToken;
  const draftInvalid = draftSyncToken.length > 0 && !isValidSyncToken(draftSyncToken);
  const syncConfigured = isValidSyncToken(savedSyncToken);
  const syncBusy = syncStatus.kind === 'syncing';

  useEffect(() => {
    if (!open) {
      setStatus(null);
      setText('');
      return;
    }
    // Start from the saved token each time the modal opens; while open it
    // only changes when the token itself is saved/cleared (draft === saved).
    setSyncDraft(state.settings.syncToken ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, state.settings.syncToken]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleDownload = () => {
    const blob = new Blob([exportJson()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `sotn-ultimate-211.8-progress-${new Date().toISOString().slice(0, 10)}.json`;
    anchor.click();
    URL.revokeObjectURL(url);
    setStatus({ ok: true, message: 'Backup downloaded.' });
    toast('Backup downloaded.', 'success');
  };

  const handleFileImport = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      setText(content);
      const result = importJson(content);
      setStatus(result);
      toast(result.message, result.ok ? 'success' : 'error');
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const handleImportText = () => {
    const result = importJson(text);
    setStatus(result);
    toast(result.message, result.ok ? 'success' : 'error');
  };

  const handleSaveSyncToken = () => {
    void setSyncToken(draftSyncToken);
  };

  const handleDisconnectSync = () => {
    setSyncDraft('');
    void setSyncToken('');
    toast('Sync disconnected on this device.', 'info');
  };

  const stats = [
    { label: 'Map', value: `${completionPct.toFixed(1)}%` },
    { label: 'Rooms', value: `${visitedCount}/${totalRooms}` },
    { label: 'Bosses', value: String(Object.keys(state.defeatedBosses).length) },
    { label: 'Pickups', value: String(Object.keys(state.collectedPickups).length) },
    { label: 'Enemies', value: String(Object.keys(state.checkedEnemies).length) },
    { label: 'Areas', value: `${completedAreas}/${AREAS.length}` },
  ];

  return (
    <div
      className={`modal-backdrop${isMobile ? ' is-mobile' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Progress and settings"
      onClick={onClose}
    >
      <div className="modal-card completion-card" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <div>
            <h2>Progress & Settings</h2>
            <p>Track the 211.8% castle. Everything saves automatically.</p>
          </div>
          <button type="button" className="icon-btn" aria-label="Close progress" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="completion-stats">
          {stats.map((stat) => (
            <div key={stat.label} className="stat-box">
              <span>{stat.label}</span>
              <strong>{stat.value}</strong>
            </div>
          ))}
        </div>

        <section className="modal-section">
          <h3>Drop-rate modifiers</h3>
          <div className="settings-row">
            <label htmlFor="luck-input">LCK</label>
            <input
              id="luck-input"
              type="number"
              min={-10}
              max={255}
              value={state.settings.luck}
              onChange={(event) => {
                const value = Number(event.target.value);
                if (!Number.isNaN(value)) {
                  updateSettings({ luck: Math.max(-10, Math.min(255, Math.trunc(value))) });
                }
              }}
            />
            <span className="settings-divider" />
            <label>Arcana</label>
            <div className="segmented">
              {[0, 1, 2].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={state.settings.arcana === value ? 'active' : ''}
                  onClick={() => updateSettings({ arcana: value })}
                >
                  {value}
                </button>
              ))}
            </div>
          </div>
          <div className="settings-row">
            <label>Balance</label>
            <div className="segmented">
              {(['saturn', 'ps1'] as BalanceMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  className={state.settings.balanceMode === mode ? 'active' : ''}
                  onClick={() => updateSettings({ balanceMode: mode })}
                >
                  {mode === 'saturn' ? 'Saturn' : 'PS1'}
                </button>
              ))}
            </div>
          </div>
        </section>

        <section className="modal-section">
          <h3>Cross-device sync</h3>
          <p className="sync-hint">
            Enter the same secret token on your phone and laptop and progress syncs
            automatically in the background (last change wins). Works offline;
            changes queue until you are back online.
          </p>
          <div className="settings-row">
            <label htmlFor="sync-token-input">Sync token</label>
            <input
              id="sync-token-input"
              className="sync-token-input"
              type="password"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="off"
              spellCheck={false}
              value={syncDraft}
              placeholder={`At least ${MIN_SYNC_TOKEN_LENGTH} characters`}
              onChange={(event) => setSyncDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !draftIsSaved && !draftInvalid) {
                  handleSaveSyncToken();
                }
              }}
            />
          </div>
          <div
            className={`sync-status${
              syncStatus.kind === 'error' ? ' is-error' : syncStatus.kind === 'synced' ? ' is-ok' : ''
            }`}
            role="status"
            aria-live="polite"
          >
            {syncStatus.kind === 'not-configured' && !syncConfigured
              ? 'Not configured'
              : formatSyncStatusLabel(syncStatus)}
            {draftInvalid ? ` — token needs at least ${MIN_SYNC_TOKEN_LENGTH} characters` : ''}
            {!draftIsSaved && !draftInvalid && draftSyncToken.length > 0
              ? ' — unsaved token changes'
              : ''}
          </div>
          <div className="backup-actions">
            <button
              type="button"
              className="btn-gold"
              disabled={draftIsSaved || draftInvalid || syncBusy}
              onClick={handleSaveSyncToken}
            >
              {syncConfigured ? 'Save token & sync' : 'Connect sync'}
            </button>
            <button
              type="button"
              className="btn-ghost"
              disabled={!syncConfigured || syncBusy}
              onClick={() => void syncNow()}
            >
              <RefreshCw size={16} />
              Sync now
            </button>
            <button
              type="button"
              className="btn-danger"
              disabled={syncBusy || (!savedSyncToken && !draftSyncToken)}
              onClick={handleDisconnectSync}
            >
              Disconnect
            </button>
          </div>
        </section>

        <section className="modal-section">
          <h3>Backup & transfer</h3>
          <div className="backup-actions">
            <button type="button" className="btn-gold" onClick={handleDownload}>
              <Download size={16} />
              Download JSON
            </button>
            <button type="button" className="btn-ghost" onClick={() => setText(exportJson())}>
              Show current
            </button>
            <button type="button" className="btn-ghost" onClick={() => fileRef.current?.click()}>
              <Upload size={16} />
              Upload file
            </button>
            <input
              ref={fileRef}
              type="file"
              accept=".json,application/json"
              hidden
              onChange={handleFileImport}
            />
          </div>
          <textarea
            rows={isMobile ? 4 : 6}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder="Paste a backup JSON here to restore…"
            aria-label="Backup JSON"
          />
          {status && (
            <div className={`backup-status ${status.ok ? 'is-ok' : 'is-error'}`}>
              {status.message}
            </div>
          )}
          <div className="backup-footer">
            <button
              type="button"
              className="btn-danger"
              onClick={() => {
                if (window.confirm('Clear all tracked rooms, pickups, bosses, and checklists?')) {
                  resetAll();
                  toast('All progress reset.', 'info');
                }
              }}
            >
              <RotateCcw size={16} />
              Reset progress
            </button>
            <button
              type="button"
              className="btn-gold"
              disabled={!text.trim()}
              onClick={handleImportText}
            >
              <Upload size={16} />
              Import pasted JSON
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
