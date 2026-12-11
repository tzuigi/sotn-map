export type CastleSide = 'normal' | 'inverted';
export type MapScope = 'both' | 'normal' | 'inverted';

export type EdgeType = 'open' | 'wall' | 'door' | 'breakable' | 'secret';

export type RoomType =
  | 'normal'
  | 'save'
  | 'warp'
  | 'hall'
  | 'start'
  | 'door'
  | 'boss'
  | 'loading';

export interface AreaInteraction {
  roomId: string;
  x: number;
  y: number;
  castle: CastleSide;
  title: string;
  detail: string;
}

export interface AreaData {
  id: string;
  numericId: number;
  name: string;
  castle: CastleSide;
  isSaturn: boolean;
  color: string;
  savePoints: number;
  heartMaxUps: number;
  lifeMaxUps: number;
  hasWarp: boolean;
  connections: string[];
  description: string;
  notes: string;
  enemyIds: string[];
  interactions?: AreaInteraction[];
}

export interface RoomPickupRef {
  itemId: string;
  name: string;
  category: string;
  howToFind: string;
  version: string;
}

export interface RoomBossRef {
  name: string;
  enemyIds: string[];
}

export type EdgeKey = 'top' | 'bottom' | 'left' | 'right';

export interface RoomData {
  id: string;
  castle: CastleSide;
  x: number;
  y: number;
  gcCoord: [number, number] | null;
  areaId: string;
  roomType: RoomType;
  walls: {
    top: EdgeType;
    bottom: EdgeType;
    left: EdgeType;
    right: EdgeType;
  };
  /** Edges that are breakable walls (hammer markers); the wall type stays door/wall/open. */
  breakables?: EdgeKey[];
  pickups: RoomPickupRef[];
  secrets: string[];
  bosses: RoomBossRef[];
  specificEnemies: string[];
  flags: string[];
  notes: string;
}

export interface EnemyDropRates {
  baseRate: number;
  commonRate: number;
  rareRate: number;
  saturnRareRate?: number;
}

export interface EnemyDropRef {
  itemId: string | null;
  name: string;
}

export interface EnemyData {
  id: string;
  bestiaryNo: number;
  name: string;
  altNames: string[];
  level: string;
  hp: string;
  exp: string;
  version: string;
  isBoss: boolean;
  areas: string[];
  commonDrop: EnemyDropRef | null;
  rareDrop: EnemyDropRef | null;
  dropRates: EnemyDropRates | null;
  strong: string[];
  immune: string[];
  weak: string[];
  absorb: string[];
  description: string;
}

export interface ItemLocationRef {
  roomId: string;
  castle: CastleSide;
  x: number;
  y: number;
  areaId: string;
  areaName: string;
  howToFind: string;
}

export interface ItemDroppedByRef {
  enemyId: string;
  enemyName: string;
  slot: 'common' | 'rare';
}

export interface ItemData {
  id: string;
  name: string;
  altNames?: string[];
  category: string;
  subType: string;
  price?: string;
  att?: number | string | null;
  def?: number | string | null;
  str?: number | string | null;
  con?: number | string | null;
  int?: number | string | null;
  lck?: number | string | null;
  element?: string;
  speed?: string;
  range?: string;
  specials?: string;
  notes: string;
  version: string;
  locations: ItemLocationRef[];
  droppedBy: ItemDroppedByRef[];
}

export interface SpellEntry {
  /** Matches the Spell-category item id in items.json, when applicable. */
  id: string;
  name: string;
  /** Readable directional input, e.g. "← → ↑ ↓ + Attack". */
  input: string;
  /** ASCII fallback for the input, e.g. "Left, Right, Up, Down + Attack". */
  inputPlain: string;
  mp: number | null;
  effect: string;
  obtainedFrom: string;
  /** Character / form notes (e.g. Wolf form only, Sword Familiar required). */
  notes: string;
  /** Caster character (defaults to Alucard for rows without the field). */
  character?: 'alucard' | 'maria';
  /** Maria versions that have this spell: subset of ['saturn', 'psp']. Empty/absent for Alucard. */
  versions?: string[];
  /** True for the Woodland Shield combo spell (Summon Vines) — UI marks it with an asterisk. */
  asterisk?: boolean;
}

export interface MapLayerToggles {
  saveAndWarp: boolean;
  connections: boolean;
  secrets: boolean;
  enhancements: boolean; // Life Max Up, Heart Max Up
  relics: boolean;
  gearAndItems: boolean; // Weapons, Armor, Items, Money
  enemiesAndBosses: boolean;
  saturnHighlights: boolean;
  completionOverlay: boolean;
}

export type BalanceMode = 'saturn' | 'ps1';

export interface TrackerSettings {
  luck: number;
  arcana: number;
  balanceMode: BalanceMode;
  scope: MapScope;
  layers: MapLayerToggles;
  /**
   * Cross-device sync secret ('' = sync off). The user picks any string of
   * 8+ characters and enters the same one on each device; it is sent as the
   * X-Sync-Token header and never stored server-side in plain text (the sync
   * server files state under sha256(token)). Part of TrackerSettings so the
   * whole TrackerState, token included, syncs as one blob.
   */
  syncToken: string;
}

export interface TrackerState {
  visitedRooms: Record<string, boolean>;
  collectedPickups: Record<string, boolean>; // key: `${roomId}::${itemId}`
  defeatedBosses: Record<string, boolean>; // key: enemyId or boss name
  checkedAreas: Record<string, boolean>;
  checkedItems: Record<string, boolean>;
  checkedEnemies: Record<string, boolean>;
  settings: TrackerSettings;
}

/**
 * Default map layer visibility: only the essentials are on so the castle
 * reads cleanly on first load. Everything else is opt-in via the Layers drawer.
 */
export const DEFAULT_LAYERS: MapLayerToggles = {
  saveAndWarp: true,
  connections: true,
  secrets: true,
  enhancements: false,
  relics: false,
  gearAndItems: false,
  enemiesAndBosses: false,
  saturnHighlights: true,
  completionOverlay: false,
};

export const DEFAULT_SETTINGS: TrackerSettings = {
  luck: 10,
  arcana: 0,
  balanceMode: 'saturn',
  scope: 'normal',
  layers: DEFAULT_LAYERS,
  syncToken: '',
};

export const TARGET_PERCENT = 211.8;
