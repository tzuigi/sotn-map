import React, { useEffect, useMemo, useState } from 'react';
import { CheckSquare, MapPin, Search, Square } from 'lucide-react';
import { useData } from '../data/DataContext';
import { ItemIcon } from './ItemIcon';
import { EnemyIcon } from './EnemyIcon';
import { GoldText } from './GoldText';
import { formatDropRate } from '../utils/dropCalc';
import type { BalanceMode, ItemData } from '../types';

interface ItemsViewProps {
  luck: number;
  arcana: number;
  balanceMode: BalanceMode;
  checkedItems: Record<string, boolean>;
  onToggleItemChecked: (itemId: string) => void;
  onJumpToRoom: (roomId: string, label?: string) => void;
  onJumpToEnemy: (enemyId: string) => void;
  initialSearch?: string;
}

const CATEGORIES = ['All', 'Weapon', 'Armor', 'Relic', 'Enhancement', 'Item', 'Spell', 'Subweapon', 'Money'];

export const ItemsView: React.FC<ItemsViewProps> = ({
  luck,
  arcana,
  balanceMode,
  checkedItems,
  onToggleItemChecked,
  onJumpToRoom,
  onJumpToEnemy,
  initialSearch = '',
}) => {
  const { areas: AREAS, items: ITEMS, enemyById } = useData();
  const [query, setQuery] = useState(initialSearch);
  const [category, setCategory] = useState('All');
  const [version, setVersion] = useState<'all' | 'Saturn' | 'PS1'>('all');
  const [areaFilter, setAreaFilter] = useState('all');

  useEffect(() => {
    if (initialSearch) setQuery(initialSearch);
  }, [initialSearch]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ITEMS.filter((it) => {
      if (category !== 'All' && it.category !== category) return false;
      if (version !== 'all' && it.version !== version) return false;
      if (areaFilter !== 'all' && !it.locations.some((l) => l.areaId === areaFilter)) return false;
      if (!q) return true;
      return (
        it.name.toLowerCase().includes(q) ||
        (it.altNames?.some((a) => a.toLowerCase().includes(q)) ?? false) ||
        it.subType.toLowerCase().includes(q) ||
        it.notes.toLowerCase().includes(q) ||
        it.droppedBy.some((d) => d.enemyName.toLowerCase().includes(q)) ||
        it.locations.some((l) => l.areaName.toLowerCase().includes(q))
      );
    });
  }, [query, category, version, areaFilter]);

  const formatStat = (label: string, val: number | string | null | undefined) => {
    if (val === null || val === undefined || val === '') return null;
    if (typeof val === 'number') return `${label} ${val > 0 ? '+' : ''}${val}`;
    return `${label} ${val}`;
  };

  const renderStats = (it: ItemData) => {
    const parts: string[] = [];
    if (it.att !== null && it.att !== undefined && it.att !== '') parts.push(`ATT ${it.att}`);
    if (it.def !== null && it.def !== undefined && it.def !== '') parts.push(`DEF ${it.def}`);
    const strS = formatStat('STR', it.str);
    const conS = formatStat('CON', it.con);
    const intS = formatStat('INT', it.int);
    const lckS = formatStat('LCK', it.lck);
    if (strS) parts.push(strS);
    if (conS) parts.push(conS);
    if (intS) parts.push(intS);
    if (lckS) parts.push(lckS);
    if (it.element) parts.push(it.element);
    if (it.price) parts.push(it.price);
    return parts.join(' • ') || '—';
  };

  return (
    <div className="db-view">
      <div className="db-toolbar">
        <div className="search-input-wrap">
          <Search size={14} style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            placeholder="Search weapons, armor, relics, Saturn gear, or dropped by..." inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="db-filters">
          <select className="select-dark" value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c === 'All' ? 'All Categories' : c}
              </option>
            ))}
          </select>

          <select
            className="select-dark"
            value={version}
            onChange={(e) => setVersion(e.target.value as 'all' | 'Saturn' | 'PS1')}
          >
            <option value="all">All Versions</option>
            <option value="Saturn">Saturn / Ultimate Exclusive</option>
            <option value="PS1">Standard PS1</option>
          </select>

          <select className="select-dark" value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)}>
            <option value="all">All 30 Areas</option>
            {AREAS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
            Showing {filtered.length} / {ITEMS.length}
          </span>
        </div>
      </div>

      <div className="table-scroll">
        <table className="data-grid">
          <thead>
            <tr>
              <th style={{ width: 38 }}>Got</th>
              <th>Item / Relic</th>
              <th>Category</th>
              <th>Stats / Effect</th>
              <th>Speed</th>
              <th>Range</th>
              <th>Specials</th>
              <th>Map Locations</th>
              <th>Dropped By (LCK {luck}, Arcana {arcana})</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((it) => {
              const checked = Boolean(checkedItems[it.id]);
              return (
                <tr key={it.id}>
                  <td>
                    <button
                      type="button"
                      className="round-mark"
                      onClick={() => onToggleItemChecked(it.id)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: checked ? 'var(--gold-bright)' : 'var(--text-muted)', padding: 2 }}
                    >
                      {checked ? <CheckSquare size={16} /> : <Square size={16} />}
                    </button>
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 7,
                          fontWeight: 700,
                          color: it.category === 'Relic' ? 'var(--gold-bright)' : it.version !== 'PS1' ? '#fcd34d' : 'var(--text-primary)',
                        }}
                      >
                        <ItemIcon category={it.category} itemId={it.id} size={24} />
                        {it.name}
                      </span>
                      {it.version !== 'PS1' && (
                        <span className="badge badge-saturn">{it.version}</span>
                      )}
                    </div>
                    {it.altNames && it.altNames.length > 0 && (
                      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                        aka {it.altNames.join(', ')}
                      </div>
                    )}
                    {it.specials && (
                      <div style={{ fontSize: 11, color: 'var(--gold)', marginTop: 2 }}>
                        {it.specials}
                      </div>
                    )}
                  </td>
                  <td>
                    <span className="badge badge-muted">{it.category}</span>
                    {it.subType && it.subType !== it.category && (
                      <div style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 3 }}>
                        {it.subType}
                      </div>
                    )}
                  </td>
                  <td style={{ maxWidth: 260 }}>
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-primary)' }}>
                      {renderStats(it)}
                    </div>
                    {it.notes && (
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', marginTop: 2 }}>
                        <GoldText text={it.notes} />
                      </div>
                    )}
                  </td>
                  <td style={{ fontFamily: 'var(--font-mono)', fontSize: 11, whiteSpace: 'nowrap' }}>
                    {it.speed || '—'}
                  </td>
                  <td style={{ fontFamily: 'var(--font-mono)', fontSize: 11, whiteSpace: 'nowrap' }}>
                    {it.range || '—'}
                  </td>
                  <td style={{ fontSize: 11, color: 'var(--text-secondary)', maxWidth: 240 }}>
                    {it.specials || '—'}
                  </td>
                  <td style={{ maxWidth: 260 }}>
                    {it.locations.length > 0 ? (
                      <div className="locate-list">
                        {it.locations.map((loc, idx) => (
                          <button
                            key={`${loc.roomId}-${idx}`}
                            type="button"
                            className="locate-btn locate-btn-coord"
                            onClick={() => onJumpToRoom(loc.roomId, it.name)}
                            title={loc.howToFind || `${loc.areaName} (${loc.x},${loc.y})`}
                          >
                            <MapPin size={13} />
                            <span>
                              {loc.areaName} ({loc.x},{loc.y})
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>Drop / Shop only</span>
                    )}
                  </td>
                  <td style={{ maxWidth: 260 }}>
                    {it.droppedBy.length > 0 ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {it.droppedBy.map((d) => {
                          const en = enemyById.get(d.enemyId);
                          let rateStr: string = d.slot;
                          if (en?.dropRates) {
                            const rVal =
                              d.slot === 'rare'
                                ? balanceMode === 'saturn' && en.dropRates.saturnRareRate !== undefined
                                  ? en.dropRates.saturnRareRate
                                  : en.dropRates.rareRate
                                : en.dropRates.commonRate;
                            const info = formatDropRate(luck, arcana, en.dropRates.baseRate, rVal);
                            rateStr = `${d.slot} • ${info.pctText} (${info.fractionText})`;
                          }
                          return (
                            <div key={`${d.enemyId}-${d.slot}`} style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                              <button
                                type="button"
                                onClick={() => onJumpToEnemy(d.enemyId)}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  padding: 0,
                                  color: d.slot === 'rare' ? 'var(--gold-bright)' : 'var(--cyan)',
                                  fontWeight: 600,
                                  fontSize: 11,
                                  cursor: 'pointer',
                                  display: 'inline-flex',
                                  alignItems: 'center',
                                  gap: 5,
                                }}
                              >
                                <EnemyIcon enemyId={d.enemyId} size={20} boss={en?.isBoss ?? false} />
                                {d.enemyName}
                              </button>
                              <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-muted)' }}>
                                {rateStr}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>—</span>
                    )}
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
