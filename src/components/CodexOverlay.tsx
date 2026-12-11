import { lazy, Suspense, useEffect, type ComponentType } from 'react';
import { BookOpen, Grid, Package, ScrollText, Skull, X } from 'lucide-react';
import type { TrackerApi } from '../hooks/useTracker';
import type { EnemyData } from '../types';

export type CodexTab = 'areas' | 'items' | 'spells' | 'bestiary';

interface CodexOverlayProps {
  open: boolean;
  isMobile: boolean;
  tab: CodexTab;
  seed: string;
  nonce: number;
  onTabChange: (tab: CodexTab) => void;
  onClose: () => void;
  tracker: TrackerApi;
  onJumpToAreaOnMap: (areaId: string) => void;
  onJumpToRoom: (roomId: string, label?: string) => void;
  onLocateEnemyOnMap: (enemy: EnemyData) => void;
  onNavigateToEnemy: (enemyId: string) => void;
  onNavigateToItem: (itemName: string) => void;
}

const AreasView = lazy(() =>
  import('./AreasView').then((module) => ({ default: module.AreasView }))
);
const ItemsView = lazy(() =>
  import('./ItemsView').then((module) => ({ default: module.ItemsView }))
);
const BestiaryView = lazy(() =>
  import('./BestiaryView').then((module) => ({ default: module.BestiaryView }))
);
const SpellsView = lazy(() =>
  import('./SpellsView').then((module) => ({ default: module.SpellsView }))
);

const TABS: { id: CodexTab; label: string; icon: ComponentType<{ size?: number }> }[] = [
  { id: 'areas', label: 'Areas', icon: Grid },
  { id: 'items', label: 'Items', icon: Package },
  { id: 'spells', label: 'Spells', icon: ScrollText },
  { id: 'bestiary', label: 'Bestiary', icon: Skull },
];

export function CodexOverlay({
  open,
  isMobile,
  tab,
  seed,
  nonce,
  onTabChange,
  onClose,
  tracker,
  onJumpToAreaOnMap,
  onJumpToRoom,
  onLocateEnemyOnMap,
  onNavigateToEnemy,
  onNavigateToItem,
}: CodexOverlayProps) {
  const { state } = tracker;

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className={`modal-backdrop codex-backdrop${isMobile ? ' is-mobile' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label="Castle codex"
      onClick={onClose}
    >
      <div className="modal-card codex-card" onClick={(event) => event.stopPropagation()}>
        <div className="codex-head">
          <div className="codex-title">
            <BookOpen size={20} />
            <span>Castle Codex</span>
          </div>
          <div className="codex-tabs" role="tablist" aria-label="Codex sections">
            {TABS.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={tab === id ? 'active' : ''}
                onClick={() => onTabChange(id)}
              >
                <Icon size={16} />
                <span>{label}</span>
              </button>
            ))}
          </div>
          <button type="button" className="icon-btn" aria-label="Close codex" onClick={onClose}>
            <X size={20} />
          </button>
        </div>

        <div className="codex-body">
          <Suspense fallback={<div className="codex-loading">Loading database…</div>}>
            {tab === 'areas' && (
              <AreasView
                key={`areas-${nonce}`}
                visitedRooms={state.visitedRooms}
                checkedAreas={state.checkedAreas}
                onToggleAreaChecked={tracker.toggleAreaChecked}
                onMarkAreaRoomsVisited={tracker.setRoomsVisited}
                onJumpToAreaOnMap={onJumpToAreaOnMap}
              />
            )}
            {tab === 'items' && (
              <ItemsView
                key={`items-${nonce}`}
                luck={state.settings.luck}
                arcana={state.settings.arcana}
                balanceMode={state.settings.balanceMode}
                checkedItems={state.checkedItems}
                onToggleItemChecked={tracker.toggleItemChecked}
                onJumpToRoom={onJumpToRoom}
                onJumpToEnemy={onNavigateToEnemy}
                initialSearch={seed}
              />
            )}
            {tab === 'spells' && (
              <SpellsView key={`spells-${nonce}`} initialSearch={seed} />
            )}
            {tab === 'bestiary' && (
              <BestiaryView
                key={`bestiary-${nonce}`}
                luck={state.settings.luck}
                arcana={state.settings.arcana}
                balanceMode={state.settings.balanceMode}
                checkedEnemies={state.checkedEnemies}
                onToggleEnemyChecked={tracker.toggleEnemyChecked}
                onLocateEnemyOnMap={onLocateEnemyOnMap}
                onJumpToItem={onNavigateToItem}
                initialSearch={seed}
              />
            )}
          </Suspense>
        </div>
      </div>
    </div>
  );
}
