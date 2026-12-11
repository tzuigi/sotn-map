import type {
  AreaData,
  CastleSide,
  EnemyData,
  ItemData,
  RoomData,
  SpellEntry,
} from '../types';

/** One stage-overlay spawn cell for an enemy (roomId matches rooms.json ids). */
export interface SpawnRoom {
  roomId: string;
  stage: string;
  x: number;
  y: number;
  castle: CastleSide;
}

export interface SpawnData {
  /** enemy display name -> spawn rooms (empty when unavailable). */
  byEnemy: Record<string, SpawnRoom[]>;
  /** enemy id (e.g. "enemy-skeleton") -> spawn rooms, when the build provided it. */
  byEnemyId?: Record<string, SpawnRoom[]>;
}

export interface DataBundle {
  areas: AreaData[];
  rooms: RoomData[];
  enemies: EnemyData[];
  items: ItemData[];
  /** itemId -> sprite file name inside public/items/ (empty when unavailable). */
  itemIcons: Record<string, string>;
  /** enemyId -> sprite file name inside public/enemies/ (empty when unavailable). */
  enemyIcons: Record<string, string>;
  /** Disc-derived spawn rooms keyed by enemy name/id (empty when unavailable). */
  spawns: SpawnData;
  /** SotN spells reference table (derived from Spell items when spells.json is unavailable). */
  spells: SpellEntry[];
  /** O(1) entity lookups, built once per session. */
  areaById: Map<string, AreaData>;
  roomById: Map<string, RoomData>;
  enemyById: Map<string, EnemyData>;
  itemById: Map<string, ItemData>;
  roomsByArea: Map<string, RoomData[]>;
  roomsByCoord: Record<CastleSide, Map<string, RoomData>>;
  saturnRoomIds: Set<string>;
  totalRooms: number;
}

const DATA_CACHE = 'sotn-data-v1';

function dataUrl(file: string): string {
  // BASE_URL is './' so this works at a domain root, a GitHub Pages subpath,
  // or a container mount point without rebuilding.
  return new URL(`${import.meta.env.BASE_URL}data/${file}`, document.baseURI).href;
}

async function fetchJson<T>(file: string): Promise<T> {
  const url = dataUrl(file);
  let cache: Cache | null = null;
  try {
    if ('caches' in window) cache = await caches.open(DATA_CACHE);
  } catch {
    cache = null;
  }

  try {
    // Network-first so a new deployment is picked up immediately; the Cache
    // API copy is the offline fallback.
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) throw new Error(`HTTP ${res.status} while loading ${file}`);
    const json = (await res.json()) as T;
    if (cache) {
      try {
        await cache.put(url, new Response(JSON.stringify(json), {
          headers: { 'Content-Type': 'application/json' },
        }));
      } catch {
        /* cache quota / private mode: not fatal */
      }
    }
    return json;
  } catch (err) {
    if (cache) {
      const cached = await cache.match(url);
      if (cached) return (await cached.json()) as T;
    }
    throw err;
  }
}

async function fetchItemIcons(): Promise<Record<string, string>> {
  try {
    const url = new URL(`${import.meta.env.BASE_URL}items/index.json`, document.baseURI).href;
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) return {};
    const json = (await res.json()) as { icons?: Record<string, string> };
    return json.icons ?? {};
  } catch {
    // Sprites are a nicety; the UI falls back to category icons.
    return {};
  }
}

async function fetchEnemyIcons(): Promise<Record<string, string>> {
  try {
    const url = new URL(`${import.meta.env.BASE_URL}enemies/index.json`, document.baseURI).href;
    const res = await fetch(url, { cache: 'no-cache' });
    if (!res.ok) return {};
    const json = (await res.json()) as { icons?: Record<string, string> };
    return json.icons ?? {};
  } catch {
    return {};
  }
}

function normalizeSpawnMap(value: unknown): Record<string, SpawnRoom[]> {
  const out: Record<string, SpawnRoom[]> = {};
  if (!value || typeof value !== 'object') return out;
  for (const [key, rawList] of Object.entries(value as Record<string, unknown>)) {
    if (!key || !Array.isArray(rawList)) continue;
    const rooms: SpawnRoom[] = [];
    for (const raw of rawList) {
      if (!raw || typeof raw !== 'object') continue;
      const entry = raw as Record<string, unknown>;
      if (typeof entry.roomId !== 'string' || entry.roomId.length === 0) continue;
      const castle: CastleSide | null =
        entry.castle === 'inverted' ? 'inverted' : entry.castle === 'normal' ? 'normal' : null;
      if (!castle) continue;
      rooms.push({
        roomId: entry.roomId,
        stage: typeof entry.stage === 'string' ? entry.stage : '',
        x: typeof entry.x === 'number' && Number.isFinite(entry.x) ? entry.x : 0,
        y: typeof entry.y === 'number' && Number.isFinite(entry.y) ? entry.y : 0,
        castle,
      });
    }
    if (rooms.length > 0) out[key] = rooms;
  }
  return out;
}

async function fetchSpawns(): Promise<SpawnData> {
  try {
    const json = (await fetchJson<unknown>('spawns.json')) as {
      byEnemy?: unknown;
      byEnemyId?: unknown;
    } | null;
    if (!json || typeof json !== 'object') return { byEnemy: {} };
    const byEnemy = normalizeSpawnMap(json.byEnemy);
    const byEnemyId = json.byEnemyId ? normalizeSpawnMap(json.byEnemyId) : undefined;
    const spawns: SpawnData = { byEnemy };
    if (byEnemyId && Object.keys(byEnemyId).length > 0) spawns.byEnemyId = byEnemyId;
    return spawns;
  } catch {
    // Spawn data is an enhancement; locating still works without it.
    return { byEnemy: {} };
  }
}

function normalizeSpells(value: unknown): SpellEntry[] {
  if (!Array.isArray(value)) return [];
  const out: SpellEntry[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const entry = raw as Record<string, unknown>;
    const name = typeof entry.name === 'string' ? entry.name.trim() : '';
    if (!name) continue;
    const str = (key: string) => (typeof entry[key] === 'string' ? entry[key] : '');
    const mp =
      typeof entry.mp === 'number' && Number.isFinite(entry.mp) ? entry.mp : null;
    out.push({
      id: typeof entry.id === 'string' && entry.id ? entry.id : name,
      name,
      input: str('input'),
      inputPlain: str('inputPlain'),
      mp,
      effect: str('effect'),
      obtainedFrom: str('obtainedFrom'),
      notes: str('notes'),
      character: entry.character === 'maria' ? 'maria' : 'alucard',
      versions: Array.isArray(entry.versions)
        ? entry.versions.filter((v): v is string => typeof v === 'string')
        : [],
      asterisk: entry.asterisk === true,
    });
  }
  return out;
}

/** Fallback when spells.json is missing: derive rows from Spell-category items. */
function deriveSpellsFromItems(items: ItemData[]): SpellEntry[] {
  return items
    .filter((item) => item.category === 'Spell')
    .map((item) => {
      const mpMatch = /MP\s*(\d+)/i.exec(item.subType ?? '');
      return {
        id: item.id,
        name: item.name,
        input: '',
        inputPlain: '',
        mp: mpMatch ? Number(mpMatch[1]) : null,
        effect: item.notes ?? '',
        obtainedFrom: item.price ? `Master Librarian shop — ${item.price}` : '',
        notes: '',
        character: 'alucard' as const,
        versions: [],
        asterisk: false,
      };
    });
}

async function fetchSpells(): Promise<SpellEntry[]> {
  try {
    const json = await fetchJson<unknown>('spells.json');
    return normalizeSpells(json);
  } catch {
    // Spell reference data is an enhancement; the Items tab still works without it.
    return [];
  }
}

function buildIndexes(
  areas: AreaData[],
  rooms: RoomData[],
  enemies: EnemyData[],
  items: ItemData[],
  itemIcons: Record<string, string>,
  enemyIcons: Record<string, string>,
  spawns: SpawnData,
  spells: SpellEntry[]
): DataBundle {
  const areaById = new Map(areas.map((a) => [a.id, a]));
  const roomById = new Map(rooms.map((r) => [r.id, r]));
  const enemyById = new Map(enemies.map((e) => [e.id, e]));
  const itemById = new Map(items.map((i) => [i.id, i]));

  const roomsByArea = new Map<string, RoomData[]>();
  const roomsByCoord: Record<CastleSide, Map<string, RoomData>> = {
    normal: new Map(),
    inverted: new Map(),
  };
  const saturnRoomIds = new Set<string>();

  for (const room of rooms) {
    const list = roomsByArea.get(room.areaId);
    if (list) list.push(room);
    else roomsByArea.set(room.areaId, [room]);

    roomsByCoord[room.castle].set(`${room.x},${room.y}`, room);

    const area = areaById.get(room.areaId);
    if (area?.isSaturn || room.flags.includes('saturn_mod')) {
      saturnRoomIds.add(room.id);
    }
  }

  return {
    areas,
    rooms,
    enemies,
    items,
    itemIcons,
    areaById,
    roomById,
    enemyById,
    itemById,
    roomsByArea,
    roomsByCoord,
    saturnRoomIds,
    totalRooms: rooms.length,
    enemyIcons,
    spawns,
    spells,
  };
}

let bundlePromise: Promise<DataBundle> | null = null;

export function loadData(): Promise<DataBundle> {
  if (!bundlePromise) {
    bundlePromise = (async () => {
      const [areas, rooms, enemies, items, itemIcons, enemyIcons, spawns, fetchedSpells] =
        await Promise.all([
          fetchJson<AreaData[]>('areas.json'),
          fetchJson<RoomData[]>('rooms.json'),
          fetchJson<EnemyData[]>('enemies.json'),
          fetchJson<ItemData[]>('items.json'),
          fetchItemIcons(),
          fetchEnemyIcons(),
          fetchSpawns(),
          fetchSpells(),
        ]);

      if (!Array.isArray(areas) || areas.length !== 30) {
        throw new Error(`Expected 30 areas, received ${areas?.length ?? 0}`);
      }
      if (!Array.isArray(rooms) || rooms.length < 1900) {
        throw new Error(`Expected the castle room grid, received ${rooms?.length ?? 0} rooms`);
      }
      if (!Array.isArray(enemies) || enemies.length < 100) {
        throw new Error(`Expected the bestiary, received ${enemies?.length ?? 0} enemies`);
      }
      if (!Array.isArray(items) || items.length < 100) {
        throw new Error(`Expected the item database, received ${items?.length ?? 0} items`);
      }

      const spells =
        fetchedSpells.length > 0 ? fetchedSpells : deriveSpellsFromItems(items);

      return buildIndexes(areas, rooms, enemies, items, itemIcons, enemyIcons, spawns, spells);
    })().catch((err) => {
      // Allow a retry after a transient network failure.
      bundlePromise = null;
      throw err;
    });
  }
  return bundlePromise;
}

export function resetDataCache(): void {
  bundlePromise = null;
}
