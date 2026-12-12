import React from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  CheckSquare,
  Crown,
  Gem,
  MapPin,
  ShieldAlert,
  Sparkles,
  Square,
} from 'lucide-react';
import { useData } from '../data/DataContext';
import { EnemyIcon } from './EnemyIcon';
import { GoldText } from './GoldText';
import { ItemIcon } from './ItemIcon';
import { formatDropRate } from '../utils/dropCalc';
import type { BalanceMode, EnemyData, RoomData } from '../types';

interface RoomInspectorProps {
  room: RoomData | null;
  luck: number;
  arcana: number;
  balanceMode: BalanceMode;
  visitedRooms: Record<string, boolean>;
  collectedPickups: Record<string, boolean>;
  defeatedBosses: Record<string, boolean>;
  onToggleVisited: (roomId: string) => void;
  onTogglePickup: (roomId: string, itemId: string) => void;
  onToggleBoss: (bossKey: string) => void;
  onSelectRoom: (roomId: string) => void;
  onLocateItem: (itemId: string) => void;
  onNavigateToItem: (itemId: string) => void;
  onNavigateToEnemy: (enemyId: string) => void;
  onHighlightEnemy: (enemy: EnemyData) => void;
}

export const RoomInspector: React.FC<RoomInspectorProps> = ({
  room,
  luck,
  arcana,
  balanceMode,
  visitedRooms,
  collectedPickups,
  defeatedBosses,
  onToggleVisited,
  onTogglePickup,
  onToggleBoss,
  onSelectRoom,
  onLocateItem,
  onNavigateToItem,
  onNavigateToEnemy,
  onHighlightEnemy,
}) => {
  const { areaById, enemyById, roomById, itemById } = useData();

  if (!room) {
    return (
      <div className="room-inspector">
        <div className="room-inspector-body" style={{ justifyContent: 'center', alignItems: 'center', textAlign: 'center', color: 'var(--text-muted)' }}>
          <Sparkles size={28} style={{ color: 'var(--gold)', opacity: 0.65 }} />
          <div style={{ maxWidth: 260, fontSize: 12, lineHeight: 1.6 }}>
            Tap any room on the Normal or Inverted Castle to view coordinates, connections, pickups, secrets, and enemy drop tables.
          </div>
        </div>
      </div>
    );
  }

  const area = areaById.get(room.areaId);
  const isVisited = Boolean(visitedRooms[room.id]);
  const prefix = room.castle === 'normal' ? 'N' : 'I';

  const neighbors = [
    { dir: 'North', icon: ArrowUp, edge: room.walls.top, target: roomById.get(`${prefix}-${room.x}-${room.y - 1}`) },
    { dir: 'South', icon: ArrowDown, edge: room.walls.bottom, target: roomById.get(`${prefix}-${room.x}-${room.y + 1}`) },
    { dir: 'West', icon: ArrowLeft, edge: room.walls.left, target: roomById.get(`${prefix}-${room.x - 1}-${room.y}`) },
    { dir: 'East', icon: ArrowRight, edge: room.walls.right, target: roomById.get(`${prefix}-${room.x + 1}-${room.y}`) },
  ];

  const isSafeRoom =
    room.roomType === 'save' ||
    room.roomType === 'warp' ||
    room.roomType === 'loading';

  const specificEnemyObjs = room.specificEnemies
    .map((id) => enemyById.get(id))
    .filter((e): e is EnemyData => Boolean(e));

  const areaEnemyObjs = !isSafeRoom && area
    ? area.enemyIds
        .map((id) => enemyById.get(id))
        .filter((e): e is EnemyData => {
          if (!e) return false;
          return !e.isBoss && !room.specificEnemies.includes(e.id);
        })
    : [];

  const renderEnemyCard = (en: EnemyData, isConfirmedRoomSpawn: boolean) => {
    const rareRate =
      balanceMode === 'saturn' && en.dropRates?.saturnRareRate !== undefined
        ? en.dropRates.saturnRareRate
        : en.dropRates?.rareRate ?? 0;
    const commonDropInfo =
      en.commonDrop && en.dropRates
        ? formatDropRate(luck, arcana, en.dropRates.baseRate, en.dropRates.commonRate)
        : null;
    const rareDropInfo =
      en.rareDrop && en.dropRates
        ? formatDropRate(luck, arcana, en.dropRates.baseRate, rareRate)
        : null;

    return (
      <div
        key={en.id}
        className="card-box"
        style={{ padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: 6 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
            <EnemyIcon enemyId={en.id} size={18} boss={en.isBoss} />
            <button
              type="button"
              onClick={() => onNavigateToEnemy(en.id)}
              style={{
                background: 'none',
                border: 'none',
                padding: 0,
                color: 'var(--text-primary)',
                fontWeight: 700,
                fontSize: 12,
                cursor: 'pointer',
                textAlign: 'left',
              }}
              title="Open in Bestiary"
            >
              {en.name}
            </button>
            {en.version !== 'PS1' && (
              <span className="badge badge-saturn" style={{ fontSize: 9 }}>
                {en.version}
              </span>
            )}
            {isConfirmedRoomSpawn && (
              <span className="badge badge-gold" style={{ fontSize: 9 }}>
                Room Spawn
              </span>
            )}
          </div>
          <button
            type="button"
            className="locate-btn"
            onClick={() => onHighlightEnemy(en)}
            title="Locate this enemy on the map"
            aria-label={`Locate ${en.name} on the map`}
          >
            <MapPin size={18} />
          </button>
        </div>

        <div
          style={{
            display: 'flex',
            gap: 10,
            fontSize: 11,
            fontFamily: 'var(--font-mono)',
            color: 'var(--text-secondary)',
          }}
        >
          <span>LV {en.level}</span>
          <span>HP {en.hp}</span>
          <span>EXP {en.exp || '0'}</span>
        </div>

        {(en.weak.length > 0 || en.immune.length > 0 || en.strong.length > 0 || en.absorb.length > 0) && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, fontSize: 10 }}>
            {en.weak.length > 0 && (
              <span className="badge badge-crimson">Weak: {en.weak.join(', ')}</span>
            )}
            {en.immune.length > 0 && (
              <span className="badge badge-muted">Immune: {en.immune.join(', ')}</span>
            )}
            {en.strong.length > 0 && (
              <span className="badge badge-cyan">Strong: {en.strong.join(', ')}</span>
            )}
            {en.absorb.length > 0 && (
              <span className="badge badge-purple">Absorb: {en.absorb.join(', ')}</span>
            )}
          </div>
        )}

        {(en.commonDrop || en.rareDrop) && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 6,
              marginTop: 2,
              paddingTop: 6,
              borderTop: '1px solid var(--border-subtle)',
              fontSize: 11,
            }}
          >
            <div>
              <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Common Drop</div>
              {en.commonDrop ? (
                <div>
                  <button
                    type="button"
                    onClick={() => en.commonDrop?.itemId && onNavigateToItem(en.commonDrop.itemId)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: 'var(--cyan)',
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: en.commonDrop.itemId ? 'pointer' : 'default',
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <ItemIcon
                        category={
                          (en.commonDrop.itemId
                            ? itemById.get(en.commonDrop.itemId)?.category
                            : undefined) ?? 'Item'
                        }
                        itemId={en.commonDrop.itemId ?? undefined}
                        size={18}
                      />
                      {en.commonDrop.name}
                    </span>
                  </button>
                  {commonDropInfo && (
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-secondary)' }}>
                      {commonDropInfo.pctText} ({commonDropInfo.fractionText})
                    </div>
                  )}
                </div>
              ) : (
                <span style={{ color: 'var(--text-muted)' }}>—</span>
              )}
            </div>

            <div>
              <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>Rare Drop</div>
              {en.rareDrop ? (
                <div>
                  <button
                    type="button"
                    onClick={() => en.rareDrop?.itemId && onNavigateToItem(en.rareDrop.itemId)}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      color: 'var(--gold-bright)',
                      fontSize: 11,
                      fontWeight: 600,
                      cursor: en.rareDrop.itemId ? 'pointer' : 'default',
                      textAlign: 'left',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                      <ItemIcon
                        category={
                          (en.rareDrop.itemId
                            ? itemById.get(en.rareDrop.itemId)?.category
                            : undefined) ?? 'Item'
                        }
                        itemId={en.rareDrop.itemId ?? undefined}
                        size={18}
                      />
                      {en.rareDrop.name}
                    </span>
                  </button>
                  {rareDropInfo && (
                    <div style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-secondary)' }}>
                      {rareDropInfo.pctText} ({rareDropInfo.fractionText})
                    </div>
                  )}
                </div>
              ) : (
                <span style={{ color: 'var(--text-muted)' }}>—</span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="room-inspector">
      {/* Header */}
      <div className="room-inspector-header">
        <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 8 }}>
          <div>
            <div style={{ fontSize: 11, color: 'var(--text-secondary)', textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              {room.castle === 'normal' ? 'Normal Castle' : 'Inverted Castle'}
            </div>
            <h2
              style={{
                margin: '2px 0 0 0',
                fontFamily: 'var(--font-sans)',
                fontWeight: 700,
                fontSize: 16,
                color: area?.isSaturn ? '#fcd34d' : 'var(--gold-bright)',
              }}
            >
              {area ? area.name : 'Area Connection Hallway'}
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onToggleVisited(room.id)}
            className={`round-mark${isVisited ? ' is-done' : ''}`}
            title={isVisited ? 'Clear visited' : 'Mark Visited'}
            aria-label={isVisited ? 'Clear visited' : 'Mark Visited'}
          >
            {isVisited ? <CheckSquare size={22} /> : <Square size={22} />}
          </button>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5, marginTop: 8 }}>
          <span className="badge badge-cyan" style={{ fontFamily: 'var(--font-mono)' }}>
            GRID ({room.x}, {room.y})
          </span>
          {room.gcCoord && (
            <span className="badge badge-muted" style={{ fontFamily: 'var(--font-mono)' }}>
              GC ({room.gcCoord[0]}, {room.gcCoord[1]})
            </span>
          )}
          <span className="badge badge-muted">{room.roomType}</span>
          {(area?.isSaturn || room.flags.includes('saturn_mod')) && (
            <span className="badge badge-saturn">Saturn / Ultimate</span>
          )}
          {room.flags.includes('us_extra_06') && (
            <span className="badge badge-gold">US +0.6%</span>
          )}
          {(room.secrets.length > 0 || room.flags.includes('secret')) && (
            <span className="badge badge-purple">Secret / Breakable</span>
          )}
        </div>
      </div>

      {/* Body */}
      <div className="room-inspector-body">
        {room.notes && (
          <div className="card-box" style={{ fontSize: 12, lineHeight: 1.5, color: 'var(--text-secondary)', borderColor: 'rgba(212, 175, 55, 0.25)' }}>
            <GoldText text={room.notes} />
          </div>
        )}

        {/* Room Connections */}
        <div>
          <h4 className="section-heading">Room Exits & Connections</h4>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
            {neighbors.map(({ dir, icon: Icon, edge, target }) => (
              <button
                key={dir}
                type="button"
                disabled={!target || edge === 'wall'}
                onClick={() => target && onSelectRoom(target.id)}
                className="btn-ghost"
                style={{
                  justifyContent: 'space-between',
                  opacity: !target || edge === 'wall' ? 0.45 : 1,
                  cursor: target && edge !== 'wall' ? 'pointer' : 'default',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                  <Icon size={12} />
                  <span>{dir}</span>
                </span>
                <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: edge === 'door' ? 'var(--gold-bright)' : 'var(--text-muted)' }}>
                  {target && edge !== 'wall' ? `(${target.x},${target.y}) ${edge}` : edge}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Secrets / Breakable Walls */}
        {room.secrets.length > 0 && (
          <div>
            <h4 className="section-heading" style={{ color: '#f472b6' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <ShieldAlert size={12} />
                Breakable Walls & Secrets
              </span>
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {room.secrets.map((sec, i) => (
                <div
                  key={i}
                  className="card-box"
                  style={{
                    fontSize: 12,
                    color: '#fbcfe8',
                    borderColor: 'rgba(244, 114, 182, 0.35)',
                    background: 'rgba(244, 114, 182, 0.08)',
                  }}
                >
                  <GoldText text={sec} />
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Bosses */}
        {room.bosses.length > 0 && (
          <div>
            <h4 className="section-heading" style={{ color: '#f87171' }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Crown size={12} />
                Boss Encounter
              </span>
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {room.bosses.map((b) => {
                const defeated = Boolean(defeatedBosses[b.name]);
                return (
                  <div key={b.name} style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    <div
                      className="card-box"
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        borderColor: 'rgba(239, 68, 68, 0.4)',
                        background: 'var(--crimson-soft)',
                      }}
                    >
                      <span style={{ fontWeight: 700, fontSize: 13, color: '#fecaca' }}>{b.name}</span>
                      <button
                        type="button"
                        onClick={() => onToggleBoss(b.name)}
                        className={`round-mark${defeated ? ' is-done' : ''}`}
                        title={defeated ? 'Clear defeated' : 'Mark Defeated'}
                        aria-label={defeated ? 'Clear defeated' : 'Mark Defeated'}
                      >
                        {defeated ? <CheckSquare size={20} /> : <Square size={20} />}
                      </button>
                    </div>
                    {b.enemyIds.map((eid) => {
                      const enemy = enemyById.get(eid);
                      return enemy ? renderEnemyCard(enemy, true) : null;
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Fixed Item Pickups */}
        {room.pickups.length > 0 && (
          <div>
            <h4 className="section-heading">
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
                <Gem size={12} />
                Room Pickups ({room.pickups.length})
              </span>
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {room.pickups.map((p, pickupIndex) => {
                const collected = Boolean(collectedPickups[`${room.id}::${p.itemId}`]);
                return (
                  <div
                    key={`${room.id}::${p.itemId}::${pickupIndex}`}
                    className="card-box"
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                      opacity: collected ? 0.72 : 1,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
                        <button
                          type="button"
                          onClick={() => onNavigateToItem(p.itemId)}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            color: p.category === 'Relic' ? 'var(--gold-bright)' : 'var(--text-primary)',
                            fontWeight: 700,
                            fontSize: 12,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <ItemIcon category={p.category} itemId={p.itemId} size={20} />
                            {p.name}
                          </span>
                        </button>
                        <span className="badge badge-muted">{p.category}</span>
                        {p.version !== 'PS1' && (
                          <span className="badge badge-saturn">{p.version}</span>
                        )}
                      </div>
                      <button
                        type="button"
                        className="locate-btn"
                        onClick={() => onLocateItem(p.itemId)}
                        title="Locate on the map"
                        aria-label={`Locate ${p.name} on the map`}
                      >
                        <MapPin size={18} />
                      </button>
                      <button
                        type="button"
                        onClick={() => onTogglePickup(room.id, p.itemId)}
                        className={`round-mark${collected ? ' is-done' : ''}`}
                        title={collected ? 'Mark not collected' : 'Mark collected'}
                        aria-label={collected ? 'Mark not collected' : 'Mark collected'}
                      >
                        {collected ? <CheckSquare size={20} /> : <Square size={20} />}
                      </button>
                    </div>
                    {p.howToFind && (
                      <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
                        <GoldText text={p.howToFind} />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Enemies & Drop Tables */}
        <div>
          <h4 className="section-heading">
            <span>
              {isSafeRoom
                ? 'Safe Room'
                : specificEnemyObjs.length > 0
                ? `Room Enemies (${specificEnemyObjs.length})`
                : `Area Enemies (${areaEnemyObjs.length})`}
            </span>
            <span style={{ fontFamily: 'var(--font-mono)', fontSize: 10, color: 'var(--text-muted)' }}>
              LCK {luck} • Arcana {arcana}
            </span>
          </h4>

          {isSafeRoom ? (
            <div className="card-box" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              {room.roomType === 'save'
                ? 'Save Point — Safe room. Refills HP & Hearts and saves progress.'
                : room.roomType === 'warp'
                ? 'Warp Room — Teleports between unlocked Warp Rooms in this castle.'
                : 'Loading Corridor — Stage transition hallway.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {specificEnemyObjs.map((en) => renderEnemyCard(en, true))}
              {areaEnemyObjs.length > 0 && (
                <>
                  {specificEnemyObjs.length > 0 && (
                    <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
                      Other {area?.name} Enemies:
                    </div>
                  )}
                  {areaEnemyObjs.map((en) => renderEnemyCard(en, false))}
                </>
              )}
              {specificEnemyObjs.length === 0 && areaEnemyObjs.length === 0 && (
                <div className="card-box" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  No enemy spawns recorded in this hallway.
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
