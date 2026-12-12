import React, { useEffect, useMemo, useState } from 'react';
import { CheckSquare, MapPin, Search, Square } from 'lucide-react';
import { useData } from '../data/DataContext';
import { EnemyIcon } from './EnemyIcon';
import { ItemIcon } from './ItemIcon';
import { GoldText } from './GoldText';
import { formatDropRate } from '../utils/dropCalc';
import type { BalanceMode, EnemyData } from '../types';

interface BestiaryViewProps {
  luck: number;
  arcana: number;
  balanceMode: BalanceMode;
  checkedEnemies: Record<string, boolean>;
  onToggleEnemyChecked: (enemyId: string) => void;
  onLocateEnemyOnMap: (enemy: EnemyData) => void;
  onJumpToItem: (itemName: string) => void;
  initialSearch?: string;
}

export const BestiaryView: React.FC<BestiaryViewProps> = ({
  luck,
  arcana,
  balanceMode,
  checkedEnemies,
  onToggleEnemyChecked,
  onLocateEnemyOnMap,
  onJumpToItem,
  initialSearch = '',
}) => {
  const { areas: AREAS, areaById, enemies: ENEMIES, itemById } = useData();
  const [query, setQuery] = useState(initialSearch);
  const [areaFilter, setAreaFilter] = useState('all');
  const [versionFilter, setVersionFilter] = useState<'all' | 'saturn' | 'ps1' | 'boss'>('all');
  const [onlyWithDrops, setOnlyWithDrops] = useState(false);

  useEffect(() => {
    if (initialSearch) setQuery(initialSearch);
  }, [initialSearch]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return ENEMIES.filter((e) => {
      if (areaFilter !== 'all' && !e.areas.includes(areaFilter)) return false;
      if (versionFilter === 'saturn' && e.version === 'PS1') return false;
      if (versionFilter === 'ps1' && e.version !== 'PS1') return false;
      if (versionFilter === 'boss' && !e.isBoss) return false;
      if (onlyWithDrops && !e.commonDrop && !e.rareDrop) return false;
      if (!q) return true;
      return (
        e.name.toLowerCase().includes(q) ||
        e.altNames.some((a) => a.toLowerCase().includes(q)) ||
        (e.commonDrop?.name.toLowerCase().includes(q) ?? false) ||
        (e.rareDrop?.name.toLowerCase().includes(q) ?? false) ||
        e.weak.some((w) => w.toLowerCase().includes(q)) ||
        e.areas.some((aid) => (areaById.get(aid)?.name ?? '').toLowerCase().includes(q))
      );
    });
  }, [query, areaFilter, versionFilter, onlyWithDrops]);

  return (
    <div className="db-view">
      <div className="db-toolbar">
        <div className="search-input-wrap">
          <Search size={14} style={{ color: 'var(--text-muted)' }} />
          <input
            type="text"
            placeholder="Search enemies (e.g. Chupacabra, Ifrit, Crissaegrim, Fire Warg)..." inputMode="search" enterKeyHint="search" autoComplete="off" autoCorrect="off" autoCapitalize="off" spellCheck={false}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="db-filters">
          <select className="select-dark" value={areaFilter} onChange={(e) => setAreaFilter(e.target.value)}>
            <option value="all">All 30 Areas</option>
            {AREAS.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>

          <select
            className="select-dark"
            value={versionFilter}
            onChange={(e) => setVersionFilter(e.target.value as 'all' | 'saturn' | 'ps1' | 'boss')}
          >
            <option value="all">All Enemies</option>
            <option value="saturn">Saturn / PSP / Cut</option>
            <option value="ps1">Standard PS1</option>
            <option value="boss">Bosses Only</option>
          </select>

          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={onlyWithDrops}
              onChange={(e) => setOnlyWithDrops(e.target.checked)}
            />
            Has Drops Only
          </label>

          <span style={{ fontSize: 11, fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
            {filtered.length} entries • LCK {luck}, Arcana {arcana} ({balanceMode === 'saturn' ? 'Saturn' : 'PS1'} Balance)
          </span>
        </div>
      </div>

      <div className="table-scroll">
        <table className="data-grid">
          <thead>
            <tr>
              <th style={{ width: 38 }}>Log</th>
              <th>#</th>
              <th>Enemy Name</th>
              <th>Stats (LV / HP / EXP)</th>
              <th>Common Drop & Rate</th>
              <th>Rare Drop & Rate</th>
              <th>Weak / Immune / Absorb</th>
              <th>Areas</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((e) => {
              const checked = Boolean(checkedEnemies[e.id]);
              const rareRateVal =
                balanceMode === 'saturn' && e.dropRates?.saturnRareRate !== undefined
                  ? e.dropRates.saturnRareRate
                  : e.dropRates?.rareRate ?? 0;

              const commonCalc =
                e.commonDrop && e.dropRates
                  ? formatDropRate(luck, arcana, e.dropRates.baseRate, e.dropRates.commonRate)
                  : null;
              const rareCalc =
                e.rareDrop && e.dropRates
                  ? formatDropRate(luck, arcana, e.dropRates.baseRate, rareRateVal)
                  : null;

              return (
                <tr key={e.id}>
                  <td>
                    <button
                      type="button"
                      className="round-mark"
                      onClick={() => onToggleEnemyChecked(e.id)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: checked ? 'var(--gold-bright)' : 'var(--text-muted)', padding: 2 }}
                    >
                      {checked ? <CheckSquare size={16} /> : <Square size={16} />}
                    </button>
                  </td>
                  <td style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-muted)', fontSize: 11 }}>
                    {String(e.bestiaryNo).padStart(3, '0')}
                  </td>
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                      <EnemyIcon enemyId={e.id} size={22} boss={e.isBoss} />
                      <span style={{ fontWeight: 700, color: e.version !== 'PS1' ? '#fcd34d' : 'var(--text-primary)' }}>
                        {e.name}
                      </span>
                      {e.isBoss && <span className="badge badge-crimson">Boss</span>}
                      {e.version !== 'PS1' && <span className="badge badge-saturn">{e.version}</span>}
                    </div>
                    {e.altNames.length > 0 && (
                      <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                        aka {e.altNames.join(', ')}
                      </div>
                    )}
                    {e.description && (
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', maxWidth: 220, marginTop: 2 }}>
                        <GoldText text={e.description} />
                      </div>
                    )}
                  </td>
                  <td style={{ fontFamily: 'var(--font-mono)', fontSize: 11, whiteSpace: 'nowrap' }}>
                    <div>LV {e.level}</div>
                    <div style={{ color: '#f87171' }}>HP {e.hp}</div>
                    <div style={{ color: 'var(--text-muted)' }}>EXP {e.exp || '0'}</div>
                  </td>
                  <td>
                    {e.commonDrop ? (
                      <div>
                        <button
                          type="button"
                          onClick={() => onJumpToItem(e.commonDrop!.name)}
                          style={{ background: 'none', border: 'none', padding: 0, color: 'var(--cyan)', fontWeight: 600, fontSize: 12, cursor: 'pointer', textAlign: 'left' }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <ItemIcon
                              category={
                                (e.commonDrop.itemId
                                  ? itemById.get(e.commonDrop.itemId)?.category
                                  : undefined) ?? 'Item'
                              }
                              itemId={e.commonDrop.itemId ?? undefined}
                              size={20}
                            />
                            {e.commonDrop.name}
                          </span>
                        </button>
                        {commonCalc && (
                          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-secondary)' }}>
                            {commonCalc.pctText} <span style={{ color: 'var(--text-muted)' }}>({commonCalc.fractionText})</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>—</span>
                    )}
                  </td>
                  <td>
                    {e.rareDrop ? (
                      <div>
                        <button
                          type="button"
                          onClick={() => onJumpToItem(e.rareDrop!.name)}
                          style={{ background: 'none', border: 'none', padding: 0, color: 'var(--gold-bright)', fontWeight: 600, fontSize: 12, cursor: 'pointer', textAlign: 'left' }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <ItemIcon
                              category={
                                (e.rareDrop.itemId
                                  ? itemById.get(e.rareDrop.itemId)?.category
                                  : undefined) ?? 'Item'
                              }
                              itemId={e.rareDrop.itemId ?? undefined}
                              size={20}
                            />
                            {e.rareDrop.name}
                          </span>
                        </button>
                        {rareCalc && (
                          <div style={{ fontFamily: 'var(--font-mono)', fontSize: 11, color: 'var(--text-secondary)' }}>
                            {rareCalc.pctText} <span style={{ color: 'var(--text-muted)' }}>({rareCalc.fractionText})</span>
                          </div>
                        )}
                      </div>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>—</span>
                    )}
                  </td>
                  <td style={{ maxWidth: 200 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 3 }}>
                      {e.weak.map((w) => (
                        <span key={`w-${w}`} className="badge badge-crimson">Weak: {w}</span>
                      ))}
                      {e.immune.map((im) => (
                        <span key={`i-${im}`} className="badge badge-muted">Imm: {im}</span>
                      ))}
                      {e.strong.map((s) => (
                        <span key={`s-${s}`} className="badge badge-cyan">Str: {s}</span>
                      ))}
                      {e.absorb.map((ab) => (
                        <span key={`a-${ab}`} className="badge badge-purple">Abs: {ab}</span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <div className="locate-cell">
                      {e.areas.length > 0 ? (
                        <>
                          <span className="locate-cell-text">
                            {e.areas.map((aid) => areaById.get(aid)?.name ?? aid).join(', ')}
                          </span>
                          <button
                            type="button"
                            className="locate-btn"
                            onClick={() => onLocateEnemyOnMap(e)}
                            title="Locate this enemy on the map"
                            aria-label={`Locate ${e.name} on the map`}
                          >
                            <MapPin size={18} />
                          </button>
                        </>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>Intro / Event</span>
                      )}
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
