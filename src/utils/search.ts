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
}

export function buildSearchIndex(data: DataBundle): SearchEntry[] {
  const entries: SearchEntry[] = [];

  for (const area of data.areas) {
    entries.push({
      kind: 'area',
      id: area.id,
      label: area.name,
      sub: `${area.castle === 'normal' ? 'Normal' : 'Inverted'} Castle${area.isSaturn ? ' · Saturn' : ''}`,
      haystack: [
        area.name,
        area.id,
        area.notes,
        ...area.connections,
      ].join(' ').toLowerCase(),
      areaId: area.id,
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
    });
  }

  return entries;
}

export function runSearch(
  index: SearchEntry[],
  query: string,
  limitPerKind = 5
): SearchEntry[] {
  const q = query.trim().toLowerCase();
  if (q.length < 1) return [];

  const starts: SearchEntry[] = [];
  const contains: SearchEntry[] = [];
  for (const entry of index) {
    if (entry.label.toLowerCase().startsWith(q)) starts.push(entry);
    else if (entry.haystack.includes(q)) contains.push(entry);
  }

  const counts = new Map<SearchKind, number>();
  const results: SearchEntry[] = [];
  for (const entry of [...starts, ...contains]) {
    const count = counts.get(entry.kind) ?? 0;
    if (count >= limitPerKind) continue;
    counts.set(entry.kind, count + 1);
    results.push(entry);
  }
  return results;
}
