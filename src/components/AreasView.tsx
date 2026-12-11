import React, { useMemo, useState } from 'react';
import { CheckSquare, MapPin, Search, Square } from 'lucide-react';
import { useData } from '../data/DataContext';
import type { AreaData } from '../types';

interface AreasViewProps {
  visitedRooms: Record<string, boolean>;
  checkedAreas: Record<string, boolean>;
  onToggleAreaChecked: (areaId: string) => void;
  onMarkAreaRoomsVisited: (roomIds: string[], visited: boolean) => void;
  onJumpToAreaOnMap: (areaId: string) => void;
}

type SortKey = 'numericId' | 'name' | 'savePoints' | 'heartMaxUps' | 'lifeMaxUps' | 'progress';

export const AreasView: React.FC<AreasViewProps> = ({
  visitedRooms,
  checkedAreas,
  onToggleAreaChecked,
  onMarkAreaRoomsVisited,
  onJumpToAreaOnMap,
}) => {
  const { areas: AREAS, rooms: ROOMS } = useData();
  const [query, setQuery] = useState('');
  const [castleFilter, setCastleFilter] = useState<'all' | 'normal' | 'inverted'>('all');
  const [versionFilter, setVersionFilter] = useState<'all' | 'saturn' | 'ps1'>('all');
  const [sortKey, setSortKey] = useState<SortKey>('numericId');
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
        a.connections.some((c) => c.toLowerCase().includes(q)) ||
        a.notes.toLowerCase().includes(q)
      );
    });

    list.sort((a, b) => {
      let cmp = 0;
      if (sortKey === 'numericId') cmp = a.numericId - b.numericId;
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
            placeholder="Filter 30 areas by name or connection..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <select
            className="select-dark"
            value={castleFilter}
            onChange={(e) => setCastleFilter(e.target.value as 'all' | 'normal' | 'inverted')}
          >
            <option value="all">Both Castles (30 Areas)</option>
            <option value="normal">Normal Castle (15 Areas)</option>
            <option value="inverted">Inverted Castle (15 Areas)</option>
          </select>

          <select
            className="select-dark"
            value={versionFilter}
            onChange={(e) => setVersionFilter(e.target.value as 'all' | 'saturn' | 'ps1')}
          >
            <option value="all">All Versions (PS1 + Saturn)</option>
            <option value="saturn">Sega Saturn Exclusive (4)</option>
            <option value="ps1">Standard PS1 Areas (26)</option>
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
              const isChecked = Boolean(checkedAreas[a.id]);
              return (
                <tr key={a.id}>
                  <td>
                    <button
                      type="button"
                      className="round-mark"
                      onClick={() => onToggleAreaChecked(a.id)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: isChecked ? 'var(--gold-bright)' : 'var(--text-muted)', padding: 2 }}
                      title="Toggle area checklist"
                    >
                      {isChecked ? <CheckSquare size={16} /> : <Square size={16} />}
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
                            color: a.isSaturn ? '#34d399' : 'var(--text-primary)',
                            fontWeight: 700,
                            fontSize: 13,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          {a.name}
                        </button>
                        {a.notes && (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)', maxWidth: 320, marginTop: 2 }}>
                            {a.notes}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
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
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontFamily: 'var(--font-mono)', fontSize: 11 }}>
                        {st.visited}/{st.total} ({pct}%)
                      </span>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ padding: '2px 6px', fontSize: 10 }}
                        onClick={() => onMarkAreaRoomsVisited(st.roomIds, st.visited < st.total)}
                      >
                        {st.visited < st.total ? 'Fill' : 'Clear'}
                      </button>
                      <button
                        type="button"
                        className="btn-ghost"
                        style={{ padding: '2px 6px', fontSize: 10 }}
                        onClick={() => onJumpToAreaOnMap(a.id)}
                        title="Show on map"
                      >
                        <MapPin size={11} />
                      </button>
                    </div>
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
