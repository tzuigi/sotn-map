import { Library, MapPin } from 'lucide-react';
import { useData } from '../data/DataContext';
import type { AreaData, MapLayerToggles } from '../types';
import { InspectorSheet } from './InspectorSheet';

interface LayersDrawerProps {
  open: boolean;
  isMobile: boolean;
  onClose: () => void;
  layers: MapLayerToggles;
  onToggleLayer: (key: keyof MapLayerToggles) => void;
  areas: AreaData[];
  visitedRooms: Record<string, boolean>;
  onJumpToArea: (areaId: string) => void;
  onOpenCodex: () => void;
}

const LAYER_ITEMS: {
  key: keyof MapLayerToggles;
  label: string;
  color: string;
}[] = [
  { key: 'secrets', label: 'Secrets & Breakables', color: '#f472b6' },
  { key: 'enhancements', label: 'Life & Heart Max Ups', color: '#ef4444' },
  { key: 'relics', label: 'Relics & Familiars', color: '#facc15' },
  { key: 'gearAndItems', label: 'Weapons, Armor & Items', color: '#e2e8f0' },
  { key: 'enemiesAndBosses', label: 'Bosses & Enemy Spawns', color: '#fb7185' },
  { key: 'completionOverlay', label: 'Completion Overlay', color: '#d4af37' },
];

export function LayersDrawer({
  open,
  isMobile,
  onClose,
  layers,
  onToggleLayer,
  areas,
  visitedRooms,
  onJumpToArea,
  onOpenCodex,
}: LayersDrawerProps) {
  const { roomsByArea } = useData();

  const progressFor = (areaId: string) => {
    const rooms = roomsByArea.get(areaId) ?? [];
    let done = 0;
    for (const room of rooms) if (visitedRooms[room.id]) done += 1;
    return { done, total: rooms.length };
  };

  const renderArea = (area: AreaData) => {
    const { done, total } = progressFor(area.id);
    return (
      <button
        key={area.id}
        type="button"
        className="area-jump"
        onClick={() => onJumpToArea(area.id)}
      >
        <span className="area-jump-dot" style={{ background: area.color }} />
        <span className={`area-jump-name${area.isSaturn ? ' is-saturn' : ''}`}>
          {area.name}
        </span>
        <span className="area-jump-count">
          {done}/{total}
        </span>
        <MapPin size={15} className="area-jump-pin" />
      </button>
    );
  };

  const normalAreas = areas.filter((area) => area.castle === 'normal');
  const invertedAreas = areas.filter((area) => area.castle === 'inverted');

  return (
    <InspectorSheet
      open={open}
      title="Layers & Areas"
      isMobile={isMobile}
      side="left"
      onClose={onClose}
    >
      <section className="drawer-section">
        <h3 className="drawer-title">Map layers</h3>
        <div className="layer-list">
          {LAYER_ITEMS.map((item) => {
            const on = layers[item.key];
            return (
              <button
                key={item.key}
                type="button"
                className={`layer-toggle${on ? ' is-on' : ''}`}
                aria-pressed={on}
                onClick={() => onToggleLayer(item.key)}
              >
                <span className="layer-toggle-left">
                  <span
                    className="layer-dot"
                    style={{ background: on ? item.color : '#334155' }}
                  />
                  <span>{item.label}</span>
                </span>
                <span className="layer-state">{on ? 'ON' : 'OFF'}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="drawer-section">
        <h3 className="drawer-title">Normal Castle ({normalAreas.length})</h3>
        <div className="area-jump-list">{normalAreas.map(renderArea)}</div>
      </section>

      <section className="drawer-section">
        <h3 className="drawer-title">Inverted Castle ({invertedAreas.length})</h3>
        <div className="area-jump-list">{invertedAreas.map(renderArea)}</div>
      </section>

      <button type="button" className="drawer-codex-btn" onClick={onOpenCodex}>
        <Library size={18} />
        Open full codex
      </button>
    </InspectorSheet>
  );
}
