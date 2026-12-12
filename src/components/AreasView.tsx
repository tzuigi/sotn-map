import React, { useMemo, useState } from 'react';
import { CheckSquare, MapPin, Search, Square } from 'lucide-react';
import { useData } from '../data/DataContext';
import type { AreaData } from '../types';

interface AreasViewProps {
  visitedRooms: Record<string, boolean>;
  onMarkAreaRoomsVisited: (roomIds: string[], visited: boolean) => void;
  onJumpToAreaOnMap: (areaId: string) => void;
}

type SortKey = 'numericId' | 'name' | 'savePoints' | 'heartMaxUps' | 'lifeMaxUps' | 'progress' | 'progression';

// Default list order: castle first (Normal, then Inverted), then
// first-playthrough walkthrough order within the castle — the same order
// the map chevrons use (CastleCanvas progressionByRoom), so the Saturn
// areas sit with their castle peers instead of sinking to the end by
// numericId (Underground Garden/Cursed Prison among Normal areas,
// Hell Garden/Soul Prison among Inverted ones).
const PROGRESSION_ORDER: Record<string, string[]> = {
  normal: [
    'entrance', 'alchemy-laboratory', 'underground-garden', 'marble-gallery',
    'cursed-prison', 'outer-wall', 'long-library', 'royal-chapel',
    'olroxs-quarters', 'colosseum', 'clock-tower', 'underground-caverns',
    'abandoned-mine', 'catacombs', 'castle-keep',
  ],
  inverted: [
    'reverse-keep', 'reverse-clock-tower', 'reverse-outer-wall', 'forbidden-library',
    'anti-chapel', 'death-wings-lair', 'reverse-colosseum', 'reverse-caverns',
    'soul-prison', 'necromancy-laboratory', 'reverse-entrance', 'hell-garden',
    'cave', 'floating-catacombs', 'black-marble-gallery',
  ],
};

const progressionRank = (a: AreaData): number => {
  const castleRank = a.castle === 'normal' ? 0 : 1;
  const order = PROGRESSION_ORDER[a.castle] ?? [];
  const idx = order.indexOf(a.id);
  return castleRank * 1000 + (idx >= 0 ? idx : 900 + a.numericId);
};

export const AreasView: React.FC<AreasViewProps> = ({
  visitedRooms,
  onMarkAreaRoomsVisited,
  onJumpToAreaOnMap,
}) => {
  const { areas: AREAS, rooms: ROOMS } = useData();
  const [query, setQuery] = useState('');
  const [castleFilter, setCastleFilter] = useState<'all' | 'normal' | 'inverted'>('all');
  const [versionFilter, setVersionFilter] = useState<'all' | 'saturn' | 'ps1'>('all');
  const [sortKey, setSortKey] = useState<SortKey>('progression');
  const [sortAsc, setSortAsc] = useState(true);

  const areaRoomStats = useMemo(() => {
    const map: Record<string, { total: number; visited: number; roomIds: string[] }> = {};
    for (const a of AREAS) {
      map[a.id] = { total: 0, visited: 0, roomIds: [] };
    }
    for (const r of ROOMS) {
      if (map[r.areaId]) {
        map[r.areaId].total += 1;
        map[r.areaId].roomIds.push(r.id);
        if (visitedRooms[r.id]) map[r.areaId].visited += 1;
      }
    }
    return map;
  }, [visitedRooms]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = AREAS.filter((a) => {
      if (castleFilter !== 'all' && a.castle !== castleFilter) return false;
      if (versionFilter === 'saturn' && !a.isSaturn) return false;
      if (versionFilter === 'ps1' && a.isSaturn) return false;
      if (!q) return true;
      return (
        a.name.toLowerCase().includes(q) ||
        a.connections.some((c) => c.toLowerCase().includes(q))
      );
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'progression') cmp = progressionRank(a) - progressionRank(b);
      else if (sortKey === 'numericId') cmp = a.numericId - b.numericId;
      else if (sortKey === 'name') cmp = a.name.localeCompare(b.name);
      else if (sortKey === 'savePoints') cmp = a.savePoints - b.savePoints;
      else if (sortKey === 'heartMaxUps') cmp = a.heartMaxUps - b.heartMaxUps;
      else if (sortKey === 'lifeMaxUps') cmp = a.lifeMaxUps - b.lifeMaxUps;
      else if (sortKey === 'progress') {
        const pa = areaRoomStats[a.id].total ? areaRoomStats[a.id].visited / areaRoomStats[a.id].total : 0;
        const pb = areaRoomStats[b.id].total ? areaRoomStats[b.id].visited / areaRoomStats[b.id].total : 0;
        cmp = pa - pb;
      }
      return sortAsc ? cmp : -cmp;
    });
    return list;
  }, [query, castleFilter, versionFilter, sortKey, sortAsc, areaRoomStats]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) setSortAsc((v) => !v);
    else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const renderAreaByNameLink = (connName: string) => {
    const target = AREAS.find((x) => x.name.toLowerCase() === connName.toLowerCase());
    if (!target) return <span>{connName}</span>;
    return (
      <button
        key={connName}
        type="button"
        className="coord-link"
        style={{ fontFamily: 'var(--font-sans)', marginRight: 4, marginBottom: 3 }}
        onClick={() => onJumpToAreaOnMap(target.id)}
      >
        {connName}
      </button>
    );
  };

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, a) => ({
        saves: acc.saves + a.savePoints,
        hearts: acc.hearts + a.heartMaxUps,
        lifes: acc.lifes + a.lifeMaxUps,
        warps: acc.warps + (a.hasWarp ? 1 : 0),
      }),
      { saves: 0, hearts: 0, lifes: 0, warps: 0 }
    );
  }, [filtered]);

  return (
    <div className="db-view">
      <div className="db-toolbar">
        <div className="search-input-wrap">
          <Search size={14} style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            placeholder="Filter 30 areas by name or connection..." inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="db-filters">
          <select
            className="select-dark"
            value={castleFilter}
            onChange={(e) => setCastleFilter(e.target.value as 'all' | 'normal' | 'inverted')}
          >
            <option value="all">Both Castles</option>
            <option value="normal">Normal Castle</option>
            <option value="inverted">Inverted Castle</option>
          </select>

          <select
            className="select-dark"
            value={versionFilter}
            onChange={(e) => setVersionFilter(e.target.value as 'all' | 'saturn' | 'ps1')}
          >
            <option value="all">All Versions</option>
            <option value="saturn">Saturn Exclusive (4)</option>
            <option value="ps1">Standard PS1 (26)</option>
          </select>

          <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
            Saves: {totals.saves} • Hearts: {totals.hearts} • Life: {totals.lifes} • Warps: {totals.warps}
          </span>
        </div>
      </div>

      <div className="table-scroll">
        <table className="data-grid">
          <thead>
            <tr>
              <th style={{ width: 38 }}>Done</th>
              <th onClick={() => handleSort('name')}>Area Name</th>
              <th>Castle / Version</th>
              <th onClick={() => handleSort('savePoints')}>Save Points</th>
              <th onClick={() => handleSort('heartMaxUps')}>Heart Max Ups</th>
              <th onClick={() => handleSort('lifeMaxUps')}>Life Max Ups</th>
              <th>Warp</th>
              <th onClick={() => handleSort('progress')}>Map Rooms</th>
              <th>Area Connections</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((a: AreaData) => {
              const st = areaRoomStats[a.id];
              const pct = st.total > 0 ? Math.round((st.visited / st.total) * 100) : 0;
              const allVisited = st.total > 0 && st.visited >= st.total;
              return (
                <tr key={a.id}>
                  <td>
                    <button
                      type="button"
                      className={`round-mark${allVisited ? ' is-done' : ''}`}
                      onClick={() => onMarkAreaRoomsVisited(st.roomIds, !allVisited)}
                      title={allVisited ? 'Clear area visited' : 'Mark area visited'}
                      aria-label={allVisited ? 'Clear area visited' : 'Mark area visited'}
                    >
                      {allVisited ? <CheckSquare size={20} /> : <Square size={20} />}
                    </button>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                      <span
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: 2,
                          background: a.color,
                          flexShrink: 0,
                        }}
                      />
                      <div>
                        <button
                          type="button"
                          onClick={() => onJumpToAreaOnMap(a.id)}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            color: 'var(--text-primary)',
                            fontWeight: 700,
                            fontSize: 13,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          {a.name}
                        </button>
                      </div>
                      <button
                        type="button"
                        className="locate-btn"
                        onClick={() => onJumpToAreaOnMap(a.id)}
                        title="Show on map"
                        aria-label={`Locate ${a.name} on the map`}
                      >
                        <MapPin size={18} />
                      </button>
                    </div>
                  </td>
                  <td>
                    <div className="area-version-pills">
                      <span className={`badge ${a.castle === 'normal' ? 'badge-cyan' : 'badge-purple'}`}>
                        {a.castle}
                      </span>
                      {a.isSaturn && <span className="badge badge-saturn">Saturn</span>}
                    </div>
                  </td>
                  <td style={{ fontFamily: 'var(--font-mono)' }}>{a.savePoints || '—'}</td>
                  <td style={{ fontFamily: 'var(--font-mono)', color: a.heartMaxUps ? '#38bdf8' : 'var(--text-muted)' }}>
                    {a.heartMaxUps || '—'}
                  </td>
                  <td style={{ fontFamily: 'var(--font-mono)', color: a.lifeMaxUps ? '#f87171' : 'var(--text-muted)' }}>
                    {a.lifeMaxUps || '—'}
                  </td>
                  <td>
                    <span className={`badge ${a.hasWarp ? 'badge-gold' : 'badge-muted'}`}>
                      {a.hasWarp ? 'Yes' : 'No'}
                    </span>
                  </td>
                  <td>
                    <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>
                      {st.visited}/{st.total} ({pct}%)
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', flexWrap: 'wrap', maxWidth: 300 }}>
                      {a.connections.map((c) => renderAreaByNameLink(c))}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};
