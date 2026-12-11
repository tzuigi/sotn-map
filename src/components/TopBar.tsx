import { useState } from 'react';
import {
  Castle,
  CheckSquare,
  Columns2,
  FlipVertical2,
  Layers,
  Menu,
  MousePointer2,
  Search,
  Settings,
  X,
} from 'lucide-react';
import type { MapScope } from '../types';

interface TopBarProps {
  isMobile: boolean;
  scope: MapScope;
  onScopeChange: (scope: MapScope) => void;
  completionPct: number;
  visitedCount: number;
  totalRooms: number;
  onOpenSearch: () => void;
  onOpenCompletion: () => void;
  markMode?: boolean;
  onToggleMarkMode?: () => void;
  onOpenLayers?: () => void;
  /** One-line cross-device sync status (see data/sync.ts); full controls live in the settings modal. */
  syncLabel?: string;
  syncTone?: 'ok' | 'error' | 'idle';
}

const SCOPES: { value: MapScope; label: string; icon: typeof Castle }[] = [
  { value: 'normal', label: 'Normal', icon: Castle },
  { value: 'inverted', label: 'Inverted', icon: FlipVertical2 },
  { value: 'both', label: 'Both', icon: Columns2 },
];

export function TopBar({
  isMobile,
  scope,
  onScopeChange,
  completionPct,
  visitedCount,
  totalRooms,
  onOpenSearch,
  onOpenCompletion,
  markMode = false,
  onToggleMarkMode,
  onOpenLayers,
  syncLabel,
  syncTone = 'idle',
}: TopBarProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  if (isMobile) {
    const closeMenu = () => setMenuOpen(false);
    return (
      <header className="topbar topbar-mobile">
        <div className="topbar-mobile-row">
          <button
            type="button"
            className="hamburger-btn"
            aria-label={menuOpen ? 'Close menu' : 'Open menu'}
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((value) => !value)}
          >
            {menuOpen ? <X size={20} /> : <Menu size={20} />}
          </button>
          <button
            type="button"
            className="hamburger-btn"
            onClick={() => {
              closeMenu();
              onOpenSearch();
            }}
            aria-label="Search rooms, enemies, and items"
          >
            <Search size={19} />
          </button>
        </div>

        {menuOpen && (
          <>
            <div className="mobile-menu-backdrop" onClick={closeMenu} aria-hidden="true" />
            <nav className="mobile-menu" aria-label="Map controls">
              <button
                type="button"
                className="mobile-menu-item"
                onClick={() => {
                  closeMenu();
                  onOpenLayers?.();
                }}
              >
                <Layers size={18} />
                <span>Layers &amp; Areas</span>
              </button>

              <button
                type="button"
                className="mobile-menu-item"
                aria-pressed={markMode}
                onClick={() => onToggleMarkMode?.()}
              >
                {markMode ? <CheckSquare size={18} /> : <MousePointer2 size={18} />}
                <span>{markMode ? 'Marking — tap to stop' : 'Inspect — tap to mark rooms'}</span>
              </button>

              <div className="mobile-menu-label">Castle</div>
              <div className="mobile-menu-scopes" role="group" aria-label="Castle scope">
                {SCOPES.map(({ value, label, icon: Icon }) => (
                  <button
                    key={value}
                    type="button"
                    className={scope === value ? 'active' : ''}
                    aria-pressed={scope === value}
                    onClick={() => onScopeChange(value)}
                  >
                    <Icon size={16} />
                    <span>{label}</span>
                  </button>
                ))}
              </div>

              <button
                type="button"
                className="mobile-menu-item"
                onClick={() => {
                  closeMenu();
                  onOpenCompletion();
                }}
                aria-label={`Open settings and progress. ${completionPct.toFixed(1)} percent complete.`}
              >
                <Settings size={18} />
                <span>Settings &amp; Completion</span>
                <span className="mobile-menu-pct">{completionPct.toFixed(1)}%</span>
                <span className="mobile-menu-meta">
                  {visitedCount}/{totalRooms}
                </span>
              </button>

              <div className={`mobile-menu-sync is-${syncTone}`} role="status">
                Sync: {syncLabel ?? 'Not configured'}
              </div>
            </nav>
          </>
        )}
      </header>
    );
  }

  return (
    <header className="topbar">
      <button
        type="button"
        className="search-trigger"
        onClick={onOpenSearch}
        aria-label="Search rooms, enemies, items, and drops"
      >
        <Search size={19} />
        <span>Search rooms, enemies, items, drops…</span>
      </button>

      <div className="castle-switch" role="group" aria-label="Castle scope">
        {SCOPES.map(({ value, label, icon: Icon }) => (
          <button
            key={value}
            type="button"
            className={scope === value ? 'active' : ''}
            aria-pressed={scope === value}
            onClick={() => onScopeChange(value)}
            title={`${label} castle`}
          >
            <Icon size={15} />
            <span>{label}</span>
          </button>
        ))}
      </div>

      <button
        type="button"
        className="completion-pill"
        onClick={onOpenCompletion}
        aria-label={`Open progress and settings. ${completionPct.toFixed(1)} percent complete.${syncLabel ? ` Sync: ${syncLabel}.` : ''}`}
      >
        <span
          className={`completion-sync-dot is-${syncTone}`}
          title={syncLabel ? `Sync: ${syncLabel}` : undefined}
          aria-hidden="true"
        />
        <span className="completion-pct">{completionPct.toFixed(1)}%</span>
        <span className="completion-meta">
          {visitedCount}/{totalRooms}
        </span>
      </button>
    </header>
  );
}
