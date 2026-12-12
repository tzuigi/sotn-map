import type { DataBundle } from '../data/loadData';

export type SearchKind = 'area' | 'room' | 'enemy' | 'item';

export interface SearchEntry {
  kind: SearchKind;
  id: string;
  label: string;
  sub: string;
  haystack: string;
  roomId?: string;
  areaId?: string;
  enemyId?: string;
  itemId?: string;
  /** Items this entry directly relates to (drops / pickups / located here). */
  relatedItemIds?: string[];
  /** Enemies this entry directly relates to (droppers / residents). */
  relatedEnemyIds?: string[];
}

export function buildSearchIndex(data: DataBundle): SearchEntry[] {
  const entries: SearchEntry[] = [];

  // Area -> items/enemies located there, for related-result ranking.
  const itemsByArea = new Map<string, Set<string>>();
  for (const item of data.items) {
    for (const loc of item.locations) {
      const set = itemsByArea.get(loc.areaId) ?? new Set<string>();
      set.add(item.id);
      itemsByArea.set(loc.areaId, set);
    }
  }

  for (const area of data.areas) {
    entries.push({
      kind: 'area',
      id: area.id,
      label: area.name,
      sub: `${area.castle === 'normal' ? 'Normal' : 'Inverted'} Castle${area.isSaturn ? ' · Saturn' : ''}`,
      haystack: [
        area.name,
        area.id,
        ...area.connections,
      ].join(' ').toLowerCase(),
      areaId: area.id,
      relatedItemIds: [...(itemsByArea.get(area.id) ?? [])],
      relatedEnemyIds: [...area.enemyIds],
    });
  }

  for (const room of data.rooms) {
    const area = data.areaById.get(room.areaId);
    const areaName = area?.name ?? 'Connection';
    const pickups = room.pickups.map((p) => p.name).join(' ');
    const enemies = room.specificEnemies
      .map((id) => data.enemyById.get(id)?.name ?? '')
      .join(' ');
    entries.push({
      kind: 'room',
      id: room.id,
      label: `${areaName} (${room.x}, ${room.y})`,
      sub: `${room.castle === 'normal' ? 'Normal' : 'Inverted'} · ${room.roomType}`,
      haystack: [
        areaName,
        room.id,
        `${room.x},${room.y}`,
        room.roomType,
        room.notes,
        pickups,
        enemies,
        room.secrets.join(' '),
      ].join(' ').toLowerCase(),
      roomId: room.id,
      areaId: room.areaId,
      relatedItemIds: room.pickups.map((p) => p.itemId),
      relatedEnemyIds: [...room.specificEnemies],
    });
  }

  for (const enemy of data.enemies) {
    const areaNames = enemy.areas
      .map((id) => data.areaById.get(id)?.name ?? '')
      .join(' ');
    entries.push({
      kind: 'enemy',
      id: enemy.id,
      label: enemy.name,
      sub: `Bestiary #${String(enemy.bestiaryNo).padStart(3, '0')} · Lv ${enemy.level}${enemy.isBoss ? ' · Boss' : ''}`,
      haystack: [
        enemy.name,
        ...enemy.altNames,
        enemy.version,
        areaNames,
        enemy.commonDrop?.name ?? '',
        enemy.rareDrop?.name ?? '',
        enemy.weak.join(' '),
        enemy.immune.join(' '),
        enemy.description,
      ].join(' ').toLowerCase(),
      enemyId: enemy.id,
      relatedItemIds: [enemy.commonDrop?.itemId, enemy.rareDrop?.itemId].filter(
        (id): id is string => Boolean(id),
      ),
    });
  }

  for (const item of data.items) {
    const areas = item.locations.map((l) => l.areaName).join(' ');
    const droppedBy = item.droppedBy.map((d) => d.enemyName).join(' ');
    entries.push({
      kind: 'item',
      id: item.id,
      label: item.name,
      sub: `${item.category} · ${item.subType}${item.version === 'Saturn' ? ' · Saturn' : ''}`,
      haystack: [
        item.name,
        ...(item.altNames ?? []),
        item.category,
        item.subType,
        item.notes,
        item.specials ?? '',
        areas,
        droppedBy,
      ].join(' ').toLowerCase(),
      itemId: item.id,
      relatedEnemyIds: item.droppedBy.map((d) => d.enemyId),
    });
  }

  return entries;
}

// Ranking tiers (lower is better):
//   0 exact label match            ("potion" -> Potion)
//   1 label starts with the query  ("gold"   -> Gold Circlet)
//   2 a word in the label starts with the query (or every query word
//     is a word-prefix of the label) ("ring" -> Gold Ring)
//   3 label contains the query     ("bat"    -> Soul of Bat is tier 2;
//                                  "letter"  -> Letter ... substring)
//   4 related to a tier 0-3 name match (enemies dropping a matched
//     item, rooms containing it, areas holding it, items a matched
//     enemy drops, ...)
//   5 text mention only (notes/secrets/haystack contains the query)
const TIER_NAME_MAX = 3;

function nameTier(label: string, q: string, qTokens: string[]): number {
  const l = label.toLowerCase();
  if (l === q) return 0;
  if (l.startsWith(q)) return 1;
  const words = l.split(/[^a-z0-9]+/).filter(Boolean);
  if (words.some((w) => w.startsWith(q))) return 2;
  if (qTokens.length > 1 && qTokens.every((t) => words.some((w) => w.startsWith(t)))) {
    return 2;
  }
  if (l.includes(q)) return 3;
  return Infinity;
}

export function runSearch(
  index: SearchEntry[],
  query: string,
  limitPerKind = 5
): SearchEntry[] {
  const q = query.trim().toLowerCase();
  if (q.length < 1) return [];
  const qTokens = q.split(/\s+/).filter(Boolean);

  const nameMatchedItemIds = new Set<string>();
  const nameMatchedEnemyIds = new Set<string>();
  const scored: { entry: SearchEntry; tier: number; order: number }[] = [];

  index.forEach((entry, order) => {
    const tier = nameTier(entry.label, q, qTokens);
    if (tier <= TIER_NAME_MAX) {
      if (entry.itemId) nameMatchedItemIds.add(entry.itemId);
      if (entry.enemyId) nameMatchedEnemyIds.add(entry.enemyId);
    }
    scored.push({ entry, tier, order });
  });

  const relatedToNameMatch = (entry: SearchEntry): boolean =>
    (entry.relatedItemIds ?? []).some((id) => nameMatchedItemIds.has(id)) ||
    (entry.relatedEnemyIds ?? []).some((id) => nameMatchedEnemyIds.has(id));

  const ranked = scored
    .map(({ entry, tier, order }) => {
      let t = tier;
      if (t === Infinity) {
        if (relatedToNameMatch(entry)) t = 4;
        else if (entry.haystack.includes(q)) t = 5;
        else return null;
      }
      return { entry, tier: t, order };
    })
    .filter((x): x is { entry: SearchEntry; tier: number; order: number } => x !== null)
    .sort((a, b) => a.tier - b.tier || a.order - b.order);

  const counts = new Map<SearchKind, number>();
  const results: SearchEntry[] = [];
  for (const { entry, tier } of ranked) {
    const cap = tier <= TIER_NAME_MAX ? Math.max(limitPerKind, 10) : limitPerKind;
    const count = counts.get(entry.kind) ?? 0;
    if (count >= cap) continue;
    counts.set(entry.kind, count + 1);
    results.push(entry);
    if (results.length >= 40) break;
  }
  return results;
}
