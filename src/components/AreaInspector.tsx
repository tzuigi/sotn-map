import { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Crown,
  Gem,
  MapPin,
  MousePointerClick,
  ShieldAlert,
  Skull,
  Square,
} from 'lucide-react';
import { useData } from '../data/DataContext';
import { EnemyIcon } from './EnemyIcon';
import { ItemIcon } from './ItemIcon';
import { GoldText } from './GoldText';
import { formatDropRate } from '../utils/dropCalc';
import type {
  AreaData,
  BalanceMode,
  EnemyData,
  RoomPickupRef,
  RoomData,
} from '../types';

interface AreaInspectorProps {
  area: AreaData;
  luck: number;
  arcana: number;
  balanceMode: BalanceMode;
  visitedRooms: Record<string, boolean>;
  collectedPickups: Record<string, boolean>;
  checkedEnemies: Record<string, boolean>;
  onMarkAreaRooms: (roomIds: string[], visited: boolean) => void;
  onTogglePickup: (roomId: string, itemId: string) => void;
  onToggleEnemyChecked: (enemyId: string) => void;
  onLocateEnemy: (enemy: EnemyData) => void;
  onLocateItem: (itemId: string) => void;
  onNavigateToItem: (itemId: string) => void;
  onNavigateToEnemy: (enemyId: string) => void;
  onJumpToAreaByName: (areaName: string) => void;
}

const LOOT_ORDER = [
  'Relic',
  'Weapon',
  'Armor',
  'Item',
  'Enhancement',
  'Subweapon',
  'Spell',
  'Money',
];

const COLLAPSED_BY_DEFAULT = ['interactions', 'bosses', 'enemies', 'secrets'] as const;

interface LootEntry extends RoomPickupRef {
  roomId: string;
  x: number;
  y: number;
  pickupIndex: number;
}

export function AreaInspector({
  area,
  luck,
  arcana,
  balanceMode,
  visitedRooms,
  collectedPickups,
  checkedEnemies,
  onMarkAreaRooms,
  onTogglePickup,
  onToggleEnemyChecked,
  onLocateEnemy,
  onLocateItem,
  onNavigateToItem,
  onNavigateToEnemy,
  onJumpToAreaByName,
}: AreaInspectorProps) {
  const { roomsByArea, enemyById, itemById } = useData();
  const [lootOpen, setLootOpen] = useState(false);
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [closedSections, setClosedSections] = useState<Set<string>>(
    () => new Set(COLLAPSED_BY_DEFAULT)
  );
  const [descriptionExpanded, setDescriptionExpanded] = useState(false);

  useEffect(() => {
    setDescriptionExpanded(false);
    setLootOpen(false);
    setOpenGroups(new Set());
    setClosedSections(new Set(COLLAPSED_BY_DEFAULT));
  }, [area.id]);

  const rooms = useMemo(() => roomsByArea.get(area.id) ?? [], [area.id, roomsByArea]);

  const toggleSection = (key: string) => {
    setClosedSections((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleGroup = (category: string) => {
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  };

  const visitedCount = rooms.filter((room) => visitedRooms[room.id]).length;
  const allVisited = rooms.length > 0 && visitedCount === rooms.length;

  const loot = useMemo(() => {
    const entries: LootEntry[] = [];
    for (const room of rooms) {
      for (let pickupIndex = 0; pickupIndex < room.pickups.length; pickupIndex += 1) {
        const pickup = room.pickups[pickupIndex];
        entries.push({ ...pickup, roomId: room.id, x: room.x, y: room.y, pickupIndex });
      }
    }
    return entries;
  }, [rooms]);

  const lootGroups = useMemo(() => {
    const byCategory = new Map<string, LootEntry[]>();
    for (const entry of loot) {
      const list = byCategory.get(entry.category) ?? [];
      list.push(entry);
      byCategory.set(entry.category, list);
    }
    return [...byCategory.entries()].sort(
      (a, b) => LOOT_ORDER.indexOf(a[0]) - LOOT_ORDER.indexOf(b[0])
    );
  }, [loot]);

  const enemies = useMemo(() => {
    const ids = new Set<string>(area.enemyIds);
    for (const room of rooms) {
      for (const id of room.specificEnemies) ids.add(id);
      for (const boss of room.bosses) {
        for (const id of boss.enemyIds) ids.add(id);
      }
    }
    return [...ids]
      .map((id) => enemyById.get(id))
      .filter((enemy): enemy is EnemyData => Boolean(enemy));
  }, [area.enemyIds, enemyById, rooms]);

  const bosses = enemies.filter((enemy) => enemy.isBoss);
  const regularEnemies = enemies.filter((enemy) => !enemy.isBoss);

  const secrets = useMemo(
    () =>
      rooms.flatMap((room: RoomData) =>
        room.secrets.map((text) => ({ room, text }))
      ),
    [rooms]
  );

  const renderEnemy = (enemy: EnemyData) => {
    const rareRate =
      balanceMode === 'saturn' && enemy.dropRates?.saturnRareRate !== undefined
        ? enemy.dropRates.saturnRareRate
        : enemy.dropRates?.rareRate ?? 0;
    const common =
      enemy.commonDrop && enemy.dropRates
        ? formatDropRate(luck, arcana, enemy.dropRates.baseRate, enemy.dropRates.commonRate)
        : null;
    const rare =
      enemy.rareDrop && enemy.dropRates
        ? formatDropRate(luck, arcana, enemy.dropRates.baseRate, rareRate)
        : null;
    const checked = Boolean(checkedEnemies[enemy.id]);

    return (
      <div key={enemy.id} className="card-box area-enemy-card">
        <div className="area-enemy-top">
          <div className="area-enemy-title">
            <EnemyIcon enemyId={enemy.id} size={20} boss={enemy.isBoss} />
            <button type="button" className="entity-link" onClick={() => onNavigateToEnemy(enemy.id)}>
              {enemy.name}
            </button>
            {enemy.version !== 'PS1' && (
              <span className="badge badge-saturn">{enemy.version}</span>
            )}
            {enemy.isBoss && <span className="badge badge-crimson">Boss</span>}
          </div>
          <div className="area-enemy-actions">
            <button
              type="button"
              className="locate-btn"
              onClick={() => onLocateEnemy(enemy)}
              title="Locate this enemy on the map"
              aria-label={`Locate ${enemy.name} on the map`}
            >
              <MapPin size={18} />
            </button>
            <button
              type="button"
              className={`round-mark${checked ? ' is-done' : ''}`}
              onClick={() => onToggleEnemyChecked(enemy.id)}
              title="Toggle bestiary checklist"
            >
              {checked ? <CheckSquare size={20} /> : <Square size={20} />}
            </button>
          </div>
        </div>

        <div className="area-enemy-stats">
          <span>LV {enemy.level}</span>
          <span>HP {enemy.hp}</span>
          <span>EXP {enemy.exp || 0}</span>
        </div>

        {(enemy.weak.length > 0 || enemy.immune.length > 0 || enemy.strong.length > 0 || enemy.absorb.length > 0) && (
          <div className="area-enemy-flags">
            {enemy.weak.length > 0 && <span className="badge badge-crimson">Weak: {enemy.weak.join(', ')}</span>}
            {enemy.immune.length > 0 && <span className="badge badge-muted">Immune: {enemy.immune.join(', ')}</span>}
            {enemy.strong.length > 0 && <span className="badge badge-cyan">Strong: {enemy.strong.join(', ')}</span>}
            {enemy.absorb.length > 0 && <span className="badge badge-purple">Absorb: {enemy.absorb.join(', ')}</span>}
          </div>
        )}

        {(enemy.commonDrop || enemy.rareDrop) && (
          <div className="area-drop-grid">
            <div>
              <div className="area-drop-label">Common drop</div>
              {enemy.commonDrop ? (
                <>
                  <button
                    type="button"
                    className="entity-link drop-link"
                    onClick={() => enemy.commonDrop?.itemId && onNavigateToItem(enemy.commonDrop.itemId)}
                  >
                    <ItemIcon
                      category={
                        (enemy.commonDrop.itemId
                          ? itemById.get(enemy.commonDrop.itemId)?.category
                          : undefined) ?? 'Item'
                      }
                      itemId={enemy.commonDrop.itemId ?? undefined}
                      size={20}
                    />
                    {enemy.commonDrop.name}
                  </button>
                  {common && <div className="area-drop-rate">{common.pctText} ({common.fractionText})</div>}
                </>
              ) : (
                <span className="area-drop-none">—</span>
              )}
            </div>
            <div>
              <div className="area-drop-label">Rare drop</div>
              {enemy.rareDrop ? (
                <>
                  <button
                    type="button"
                    className="entity-link entity-link-gold drop-link"
                    onClick={() => enemy.rareDrop?.itemId && onNavigateToItem(enemy.rareDrop.itemId)}
                  >
                    <ItemIcon
                      category={
                        (enemy.rareDrop.itemId
                          ? itemById.get(enemy.rareDrop.itemId)?.category
                          : undefined) ?? 'Item'
                      }
                      itemId={enemy.rareDrop.itemId ?? undefined}
                      size={20}
                    />
                    {enemy.rareDrop.name}
                  </button>
                  {rare && <div className="area-drop-rate">{rare.pctText} ({rare.fractionText})</div>}
                </>
              ) : (
                <span className="area-drop-none">—</span>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="area-inspector">
      <div className="card-box area-hero">
        <div className="area-hero-top">
          <div className="area-hero-title">
            <div className="area-hero-kicker">
              {area.castle === 'normal' ? 'Normal Castle' : 'Inverted Castle'}
              {area.isSaturn ? ' · Saturn / Ultimate' : ''}
            </div>
            <h2>{area.name}</h2>
          </div>
          <button
            type="button"
            className={`round-mark${allVisited ? ' is-done' : ''}`}
            title={allVisited ? 'Clear area visited' : 'Mark area visited'}
            aria-label={allVisited ? 'Clear area visited' : 'Mark area visited'}
            onClick={() => onMarkAreaRooms(rooms.map((room) => room.id), !allVisited)}
          >
            {allVisited ? <CheckSquare size={22} /> : <Square size={22} />}
          </button>
        </div>

        {area.description && (
          <button
            type="button"
            className={`area-walkthrough${descriptionExpanded ? ' is-expanded' : ''}`}
            aria-expanded={descriptionExpanded}
            title={descriptionExpanded ? 'Collapse description' : 'Expand description'}
            onClick={() => setDescriptionExpanded((value) => !value)}
          >
            <span className="area-walkthrough-text">
              <GoldText text={area.description} />
            </span>
          </button>
        )}


        {area.connections.length > 0 && (
          <div className="area-connections">
            <span>Connections:</span>
            {area.connections.map((connection) => (
              <button
                key={connection}
                type="button"
                className="coord-link"
                onClick={() => onJumpToAreaByName(connection)}
              >
                {connection}
              </button>
            ))}
          </div>
        )}
      </div>

      {(area.interactions?.length ?? 0) > 0 && (
        <div>
          <button
            type="button"
            className="section-heading section-heading-button"
            aria-expanded={!closedSections.has('interactions')}
            onClick={() => toggleSection('interactions')}
          >
            <span className="section-heading-left">
              {closedSections.has('interactions') ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              <MousePointerClick size={14} />
              Interactions &amp; interesting things ({area.interactions!.length})
            </span>
          </button>
          {!closedSections.has('interactions') && (
            <div className="area-interaction-list">
              {area.interactions!.map((interaction, index) => (
                <div key={`${interaction.roomId}-${index}`} className="card-box area-interaction">
                  <span className="area-interaction-coord">({interaction.x}, {interaction.y})</span>
                  <span>
                    <span className="area-interaction-title">
                      <GoldText text={interaction.title} />
                    </span>
                    {interaction.detail ? (
                      <>
                        {' — '}
                        <GoldText text={interaction.detail} />
                      </>
                    ) : (
                      ''
                    )}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      <div>
        <button
          type="button"
          className="section-heading section-heading-button"
          aria-expanded={lootOpen}
          onClick={() => setLootOpen((value) => !value)}
        >
          <span className="section-heading-left">
            {lootOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
            <Gem size={14} />
            Found items in this area ({loot.length})
          </span>
        </button>
        {lootOpen && (
          lootGroups.length === 0 ? (
            <div className="card-box area-empty">No fixed pickups recorded in this area.</div>
          ) : (
            <div className="loot-groups">
              {lootGroups.map(([category, entries]) => (
                <div key={category} className="loot-group">
                  <button
                    type="button"
                    className="loot-group-title"
                    aria-expanded={openGroups.has(category)}
                    onClick={() => toggleGroup(category)}
                  >
                    {openGroups.has(category) ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    {category} <span>({entries.length})</span>
                  </button>
                  {openGroups.has(category) &&
                    entries.map((entry) => {
                      const trackerKey = `${entry.roomId}::${entry.itemId}`;
                      const collected = Boolean(collectedPickups[trackerKey]);
                      const rowKey = `${trackerKey}::${entry.pickupIndex}`;
                      return (
                        <div key={rowKey} className="loot-row">
                          <button
                            type="button"
                            className={`loot-row-main${collected ? ' is-collected' : ''}`}
                            onClick={() => entry.itemId && onNavigateToItem(entry.itemId)}
                          >
                            <span className="loot-name">
                              <ItemIcon category={entry.category} itemId={entry.itemId} size={22} />
                              {entry.name}
                              {entry.version !== 'PS1' && (
                                <span className="badge badge-saturn">{entry.version}</span>
                              )}
                            </span>
                            <span className="loot-meta">
                              ({entry.x}, {entry.y})
                              {entry.howToFind ? (
                                <>
                                  {' · '}
                                  <GoldText text={entry.howToFind} />
                                </>
                              ) : (
                                ''
                              )}
                            </span>
                          </button>
                          <button
                            type="button"
                            className="locate-btn"
                            onClick={() => entry.itemId && onLocateItem(entry.itemId)}
                            title="Locate on the map"
                            aria-label={`Locate ${entry.name} on the map`}
                          >
                            <MapPin size={18} />
                          </button>
                          <button
                            type="button"
                            className={`round-mark${collected ? ' is-done' : ''}`}
                            onClick={() => onTogglePickup(entry.roomId, entry.itemId)}
                            title="Toggle collected"
                          >
                            {collected ? <CheckSquare size={20} /> : <Square size={20} />}
                          </button>
                        </div>
                      );
                    })}
                </div>
              ))}
            </div>
          )
        )}
      </div>

      {bosses.length > 0 && (
        <div>
          <button
            type="button"
            className="section-heading section-heading-button"
            style={{ color: '#f87171' }}
            aria-expanded={!closedSections.has('bosses')}
            onClick={() => toggleSection('bosses')}
          >
            <span className="section-heading-left">
              {closedSections.has('bosses') ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              <Crown size={14} />
              Bosses ({bosses.length})
            </span>
          </button>
          {!closedSections.has('bosses') && (
            <div className="area-enemy-list">{bosses.map(renderEnemy)}</div>
          )}
        </div>
      )}

      <div>
        <button
          type="button"
          className="section-heading section-heading-button"
          aria-expanded={!closedSections.has('enemies')}
          onClick={() => toggleSection('enemies')}
        >
          <span className="section-heading-left">
            {closedSections.has('enemies') ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
            <Skull size={14} />
            Enemies in this area ({regularEnemies.length})
          </span>
          <span className="section-heading-right">LCK {luck} · Arcana {arcana}</span>
        </button>
        {!closedSections.has('enemies') &&
          (regularEnemies.length === 0 ? (
            <div className="card-box area-empty">No regular enemies recorded in this area.</div>
          ) : (
            <div className="area-enemy-list">{regularEnemies.map(renderEnemy)}</div>
          ))}
      </div>

      {secrets.length > 0 && (
        <div>
          <button
            type="button"
            className="section-heading section-heading-button"
            style={{ color: '#f472b6' }}
            aria-expanded={!closedSections.has('secrets')}
            onClick={() => toggleSection('secrets')}
          >
            <span className="section-heading-left">
              {closedSections.has('secrets') ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
              <ShieldAlert size={14} />
              Secrets & Breakables ({secrets.length})
            </span>
          </button>
          {!closedSections.has('secrets') && (
            <div className="area-secret-list">
              {secrets.map(({ room, text }, index) => (
                <div key={`${room.id}-${index}`} className="card-box area-secret">
                  <span className="area-secret-coord">({room.x}, {room.y})</span>
                  <span>
                    <GoldText text={text} />
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
