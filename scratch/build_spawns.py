"""Build public/data/spawns.json from the extracted stage overlays.

Reads scratch/disc_st/*.BIN (extracted by scratch/extract_disc_st.py) and the
cached per-stage EntityID enums in scratch/spawn_enums/*.h, then resolves every
placed enemy to an app room cell.

Stage overlay notes (PS1, little-endian):
  - word[4] = RoomHeader* (8 bytes each; terminated by x_start == 0x40 / 64)
  - word[7] = LayoutEntity** (entity layout pointer table). Some rebuilt
    overlays leave this null; in that case the table is discovered by scanning
    for a run of pointers that target layout lists starting with the 0xFFFE
    sentinel.
  - LayoutEntity = 10 bytes: posX s16, posY s16, entityId u16,
    entityRoomIndex u16, params u16. entityId & 0x3FF is the real entity id
    (CreateEntityFromLayout), 0x8000 = disabled, 0xA000 = force-create.
  - Entity positions are pixels relative to the room origin; one map cell is
    256x256 px.
"""

import glob
import json
import os
import re
import struct

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ST_DIR = os.path.join(ROOT, 'scratch', 'disc_st')
ENUM_DIR = os.path.join(ROOT, 'scratch', 'spawn_enums')
UPDATES_DIR = os.path.join(ROOT, 'scratch', 'spawn_entity_updates')
DATA_DIR = os.path.join(ROOT, 'public', 'data')
OUT = os.path.join(DATA_DIR, 'spawns.json')

BASE_RAM = 0x80180000
CELL = 256
MAX_ROOMS = 400
SENTINEL_START = b'\xfe\xff\xfe\xff'
SENTINEL_END = b'\xff\xff\xff\xff'

# Stage -> castle side. Every inverted stage in this disc starts with "R".
def castle_for_stage(stage):
    if stage in ('TE3', 'TE4'):
        return 'inverted'  # Hell Garden (TE3) and Soul Prison (TE4)
    return 'inverted' if stage.startswith('R') else 'normal'


def is_test_stage(stage):
    # TE1..TE4 are the Ultimate hack's Saturn-area stages. Their entity IDs
    # are resolved from the Ultimate mod's own e_init.c EntityUpdates tables
    # (cached in scratch/spawn_enums_te/), so they are treated as normal
    # stages now. ST0 is the prologue (separate castle) and DRA has no rooms.
    return stage == 'TE5' or stage in ('ST0', 'DRA', 'SEL')


def norm(text):
    text = text.lower().replace('&', ' and ')
    text = text.replace("'", '').replace('\u2019', '')
    text = re.sub(r'[^a-z0-9]+', ' ', text)
    return re.sub(r'\s+', ' ', text).strip()


# A few decomp symbols whose nickname differs from the app's display name.
# Deliberately conservative: anything not listed and not an exact normalised
# match stays raw in byEntityId.
ALIASES = {
    'JACKO_BONES': 'Jack O\'Bones',
    'JACK_O_BONES': 'Jack O\'Bones',
    'ARCHER_MAN': 'Archer',
    'BONE_ARK_SKELETON': None,  # sub-entity of Bone Ark, not an enemy itself
    'CLOAKED_KNIGHT': 'Cloaked knight',
    'GHOST_ENEMY': 'Ghost',
    'SPITTLEBONE': 'Spittle Bone',
    'TINMAN': 'Tin man',
    'MERMAN': 'Merman (Orange)',
    'MERMAN2': 'Merman (Red)',
    'AXE_KNIGHT': 'Axe Knight (Green)',
    'WEREWOLF': 'Werewolf (Green)',
    'BOSS_MARIA': 'Maria Renard',  # PSP/Saturn boss; CEN stage entity
    # Ultimate Saturn-area stages (TE1..TE4) EntityMod* functions.
    'MOD_SK_BREEDER': 'Skel. Breeder',
    'MOD_SK_BREEDER_BEAST': 'Skeleton Beast',
    'MOD_LEAPER_SPAWNER': 'Water Leaper',
    'MOD_GARDENER': 'Gardener',
    'MOD_TREE': 'Human Face Tree',
    'MOD_MAN_EATER': 'Man Eater',
    'MOD_BOSS_CONTROLLER': 'Skeleton Leader',
    'MOD_SPECTER': 'Specter',
    'MOD_WISP_SPAWNER': "Will O' Wisp",
    'MOD_SK_GUARDIAN': 'Skel. Guardian',
    'MOD_COPPER_ARMOR': 'Copper Armor',
    'MOD_IFRIT': 'Ifrit',
    'MOD_WIGHT': 'Wight',
    'MOD_WRAITH': 'Wraith',
    'BLUE_CROW': 'Blue Raven',
    'ZOMBIE_SPAWNER': 'Zombie',
    'WINGED_GUARD_SPAWNER': 'Winged Guard',
    'GHOST_ENEMY_SPAWNER': 'Ghost',
    # Sub-entities placed by the layout in the parent enemy's room.
    'BONE_PILLAR_SKULL': 'Bone Pillar',
    'FISHHEAD_TOP': 'Fishhead',
    'ARCHER_VEHICLE': 'Archer',
}

# EntityModGargoyle is the same function in every Saturn area stage; the
# app splits Gargoyles by level/area (Lv15 Garden, Lv25 Prison, Lv35 Soul).
GARGOYLE_BY_STAGE = {
    'TE1': 'enemy-gargoyle-lv15',
    'TE2': 'enemy-gargoyle-lv25',
    'TE4': 'enemy-gargoyle-lv35',
}

# E_SPECTRAL_SWORD is one function; the app splits the three variants by
# stage (DAI=Royal Chapel cell 12,22, NO2=Olrox cell 28,22, RDAI=Anti-Chapel).
SPECTRAL_BY_STAGE = {
    'DAI': 'enemy-spectral-sword-swords',
    'NO2': 'enemy-spectral-sword-many-weapons',
    'RDAI': 'enemy-spectral-sword-spears-shields',
}

# Stage-scoped raw entity ids whose update function is a named enemy in the
# decomp sources but unnamed (func_us_*/E_UNK_*) in the stage enum:
#   NO0 0x3D func_us_801D8150 (src/st/no0/e_stone_rose.c) -> Stone Rose
#   LIB 0x37 func_us_801CD318 (src/st/lib/e_ectoplasm.c) -> Ectoplasm
#   CAT 0x4A/0x4C EntityLargeSlime / EntitySlime (cat.h comments)
STAGE_ID_ALIASES = {
    ('NO0', 0x3D): 'enemy-stone-rose',
    ('LIB', 0x37): 'enemy-ectoplasm',
    ('CAT', 0x4A): 'enemy-large-slime',
    ('CAT', 0x4C): 'enemy-slime',
    # NO4 0x5E func_us_801C582C (src/st/no4/first_c_file.c): when the
    # Herald Shield switch (0x5D, func_us_801C5628, same stage) sets
    # NO4_SKELETON_APE_AND_BRIDGE, this placed entity becomes
    # EntitySkeletonApe (params=1, barrel ape) in the bridge room.
    ('NO4', 0x5E): 'enemy-skeleton-ape',
    # RNO4 0x3D func_us_801D511C (src/st/rno4/e_dark_octopus.c):
    # InitializeEntity(g_EInitDarkOctopus); the stage enum mislabels
    # this id E_SUBWPN_IN_CONT (its shadow-clone sub-entity reuses it).
    ('RNO4', 0x3D): 'enemy-dark-octopus',
    # RNO4 0x40 func_us_801D5E90 (src/st/rno4/e_cave_troll.c):
    # InitializeEntity(g_EInitCaveTroll); enum name is just E_UNK_40.
    ('RNO4', 0x40): 'enemy-cave-troll',
    # EntityVenusWeed in the blue stages is the Blue Venus Weed:
    # rno3/e_blue_venus_weed.c and rno4/e_blue_venus_weed.c both
    # #define BLUE and their g_EInitVenusWeedRoot uses
    # ENEMY_BLUE_VENUS_WEED_ROOT; Ultimate TE3 (spawn_enums_te/
    # te3_e_init.c) likewise. CHI's VenusWeedRoot is the green
    # ENEMY_VENUS_WEED_ROOT and stays unmatched by these aliases.
    ('RNO3', 0x34): 'enemy-blue-venus-weed',
    ('RNO4', 0x43): 'enemy-blue-venus-weed',
    ('TE3', 0x1F): 'enemy-blue-venus-weed',
}


# ---------------------------------------------------------------------------
# Stage binary parsing
# ---------------------------------------------------------------------------

def u32(data, off):
    return struct.unpack_from('<I', data, off)[0]


def ram_to_off(data, value):
    off = value - BASE_RAM
    if 0 <= off < len(data):
        return off
    return None


def parse_rooms(data):
    if len(data) < 0x40:
        return [], None
    rooms_off = ram_to_off(data, u32(data, 4 * 4))
    if rooms_off is None:
        return [], None
    rooms = []
    pos = rooms_off
    while len(rooms) < MAX_ROOMS and pos + 8 <= len(data):
        x0, y0, x1, y1, tile_layer, load_flags, obj_gfx, obj_layout = struct.unpack_from(
            '<8B', data, pos
        )
        if not (x0 <= 63 and y0 <= 63 and x1 <= 63 and y1 <= 63 and x1 >= x0 and y1 >= y0):
            break
        rooms.append(
            {
                'x0': x0,
                'y0': y0,
                'x1': x1,
                'y1': y1,
                'tileLayer': tile_layer,
                'loadFlags': load_flags,
                'objGfx': obj_gfx,
                'layoutId': obj_layout,
            }
        )
        pos += 8
    return rooms, rooms_off


def points_to_layout(data, value):
    off = ram_to_off(data, value)
    if off is None or off + 4 > len(data):
        return False
    return data[off:off + 4] == SENTINEL_START


def find_layout_table(data, rooms):
    """Return (offset, length) of the entity layout pointer table."""
    max_id = max((room['layoutId'] for room in rooms), default=0)
    needed = max_id + 1

    declared = None
    if len(data) >= 0x20:
        declared = ram_to_off(data, u32(data, 7 * 4))
    if declared is not None and points_to_layout(data, u32(data, declared)):
        length = 0
        while declared + length * 4 + 4 <= len(data):
            if not points_to_layout(data, u32(data, declared + length * 4)):
                break
            length += 1
        if length >= needed:
            return declared, length, 'header'

    # Scan for the longest/earliest run of layout pointers.
    best = None
    pos = 0x100
    limit = len(data) - 4
    while pos <= limit:
        n = 0
        while pos + n * 4 + 4 <= len(data) and points_to_layout(data, u32(data, pos + n * 4)):
            n += 1
        if n >= needed and (best is None or pos < best[0]):
            best = (pos, n)
            break
        pos += 4
    if best:
        return best[0], best[1], 'scanned'
    return None, 0, 'missing'


def parse_layout_list(data, list_off):
    """Yield (pos_x, pos_y, raw_id, slot, params) skipping sentinels."""
    pos = list_off
    entries = []
    for _ in range(2000):
        if pos + 10 > len(data):
            break
        px, py, raw_id, slot, params = struct.unpack_from('<hhHHH', data, pos)
        if px == -1 and py == -1:
            break
        if not (px == -2 and py == -2):
            entries.append((px, py, raw_id, slot, params))
        pos += 10
    return entries


def parse_stage(path):
    stage = os.path.splitext(os.path.basename(path))[0].upper()
    data = open(path, 'rb').read()
    rooms, _ = parse_rooms(data)
    result = {
        'stage': stage,
        'castle': castle_for_stage(stage),
        'rooms': len(rooms),
        'layoutTable': None,
        'layoutSource': 'missing',
        'entities': [],
        'errors': [],
    }
    if not rooms:
        result['errors'].append('no room table')
        return result

    table_off, table_len, source = find_layout_table(data, rooms)
    result['layoutTable'] = table_off
    result['layoutSource'] = source
    if table_off is None:
        result['errors'].append('no entity layout table')
        return result

    ptrs = [u32(data, table_off + i * 4) for i in range(table_len)]
    for room_index, room in enumerate(rooms):
        layout_id = room['layoutId']
        if layout_id >= len(ptrs):
            result['errors'].append(f'room {room_index}: layout {layout_id} outside table')
            continue
        list_off = ram_to_off(data, ptrs[layout_id])
        if list_off is None:
            continue
        for pos_x, pos_y, raw_id, slot, params in parse_layout_list(data, list_off):
            flags = raw_id & 0xE000
            entity_id = raw_id & 0x3FF
            if flags == 0x8000 or entity_id == 0:
                continue
            cell_x = room['x0'] + (pos_x // CELL)
            cell_y = room['y0'] + (pos_y // CELL)
            inside = cell_x <= room['x1'] and cell_y <= room['y1']
            result['entities'].append(
                {
                    'room': room_index,
                    'roomX0': room['x0'],
                    'roomY0': room['y0'],
                    'roomX1': room['x1'],
                    'roomY1': room['y1'],
                    'px': pos_x,
                    'py': pos_y,
                    'id': entity_id,
                    'rawId': raw_id,
                    'flags': flags,
                    'slot': slot,
                    'params': params,
                    'x': cell_x,
                    'y': cell_y,
                    'inside': inside,
                }
            )
    return result


# ---------------------------------------------------------------------------
# Enum parsing
# ---------------------------------------------------------------------------

def parse_enum(path):
    text = open(path, encoding='utf-8').read()
    text = re.sub(r'/\*.*?\*/', '', text, flags=re.S)
    text = re.sub(r'//[^\n]*', '', text)
    candidates = re.findall(
        r'(?:typedef\s+)?enum(?:\s+[A-Za-z_][A-Za-z0-9_]*)?\s*\{(.*?)\}\s*(?:[A-Za-z_][A-Za-z0-9_]*\s*)?;',
        text,
        flags=re.S,
    )
    body = None
    for candidate in candidates:
        if 'E_NONE' in candidate and 'E_BREAKABLE' in candidate:
            body = candidate
            break
    if body is None:
        return {}

    mapping = {}
    value = 0
    for raw_item in body.split(','):
        item = re.sub(r'\s+', ' ', raw_item).strip()
        if not item or item.startswith('#'):
            continue
        match = re.match(r'^([A-Za-z_][A-Za-z0-9_]*)\s*(?:=\s*(.+))?$', item)
        if not match:
            continue
        name, expr = match.group(1), match.group(2)
        if expr:
            expr = expr.strip()
            try:
                value = int(expr, 0)
            except ValueError:
                # Symbolic expression; skip but keep counting.
                pass
        mapping[value] = name
        value += 1
    return mapping


def enum_for_stage(stage):
    path = os.path.join(ENUM_DIR, f'{stage.lower()}.h')
    if not os.path.exists(path):
        return {}
    return parse_enum(path)


def parse_entity_updates(path):
    """Return {entityId: functionName} from PfnEntityUpdate EntityUpdates[]."""
    if not os.path.exists(path):
        return {}
    text = open(path, encoding='utf-8').read()
    text = re.sub(r'/\*.*?\*/', '', text, flags=re.S)
    text = re.sub(r'//[^\n]*', '', text)
    match = re.search(r'EntityUpdates\s*\[\s*\]\s*=\s*\{(.*?)\}\s*;', text, flags=re.S)
    if not match:
        return {}
    body = match.group(1)
    entries = []
    for raw in body.split(','):
        entry = re.sub(r'\([^)]*\)', '', raw).strip()
        if not entry:
            continue
        entries.append(entry)
    # EntityUpdates is indexed by (entityId - 1).
    return {index + 1: name for index, name in enumerate(entries)}


def updates_for_stage(stage):
    path = os.path.join(UPDATES_DIR, f'{stage.lower()}.c')
    if not os.path.exists(path):
        # Ultimate Saturn-area stages: entity tables from the mod source.
        path = os.path.join(ROOT, 'scratch', 'spawn_enums_te', f'{stage.lower()}_e_init.c')
    return parse_entity_updates(path)


def camel_to_snake(name):
    name = re.sub(r'(?<=[a-z0-9])(?=[A-Z])', '_', name)
    name = re.sub(r'(?<=[A-Z])(?=[A-Z][a-z])', '_', name)
    return re.sub(r'_+', '_', name).upper()


def function_to_symbol(function_name):
    """EntityGhostEnemy -> E_GHOST_ENEMY; func_* returns None."""
    if not function_name.startswith('Entity'):
        return None
    return 'E_' + camel_to_snake(function_name[len('Entity'):])


# ---------------------------------------------------------------------------
# App data matching
# ---------------------------------------------------------------------------

def build_enemy_indexes(enemies):
    by_norm = {}
    by_id = {}
    for enemy in enemies:
        by_id[enemy['id']] = enemy
        for name in [enemy['name'], *enemy.get('altNames', [])]:
            by_norm.setdefault(norm(name), []).append(enemy)
    return by_norm, by_id


def match_symbol(symbol, by_norm, stage=None, enemy_by_id=None):
    short = symbol[2:] if symbol.startswith('E_') else symbol
    if short == 'MOD_GARGOYLE' and stage in GARGOYLE_BY_STAGE and enemy_by_id:
        return enemy_by_id.get(GARGOYLE_BY_STAGE[stage])
    if short == 'SPECTRAL_SWORD' and stage in SPECTRAL_BY_STAGE and enemy_by_id:
        return enemy_by_id.get(SPECTRAL_BY_STAGE[stage])
    alias = ALIASES.get(short)
    if alias is None and short in ALIASES:
        return None
    if alias:
        key = norm(alias)
        candidates = by_norm.get(key, [])
        # Alt names can norm to the same key as the display name; dedupe by id.
        unique_ids = {c['id'] for c in candidates}
        if len(unique_ids) == 1:
            return candidates[0]
        return None
    key = norm(short.replace('_', ' '))
    candidates = by_norm.get(key, [])
    # Prefer the PS1 entry when a name is shared across versions.
    ps1 = [enemy for enemy in candidates if enemy.get('version') == 'PS1']
    if len(ps1) == 1:
        return ps1[0]
    if len(candidates) == 1:
        return candidates[0]
    return None


def room_id_for(cell_rooms, castle, cell_x, cell_y):
    room = cell_rooms[castle].get((cell_x, cell_y))
    return room['id'] if room else None


def main():
    enemies = json.load(open(os.path.join(DATA_DIR, 'enemies.json'), encoding='utf-8'))
    rooms = json.load(open(os.path.join(DATA_DIR, 'rooms.json'), encoding='utf-8'))
    by_norm, enemy_by_id = build_enemy_indexes(enemies)

    # cell -> room lookup per castle, matching the app's rooms.json.
    cell_rooms = {'normal': {}, 'inverted': {}}
    for room in rooms:
        cell_rooms[room['castle']][(room['x'], room['y'])] = room

    stage_names = sorted(
        os.path.splitext(os.path.basename(path))[0].upper()
        for path in glob.glob(os.path.join(ST_DIR, '*.BIN'))
    )

    by_enemy = {}
    by_enemy_id = {}
    by_entity_id = {}
    stage_meta = []
    raw_entity_counts = {}
    matched_spawns = 0
    unmapped_spawns = 0
    out_of_room = 0

    for stage in stage_names:
        path = os.path.join(ST_DIR, f'{stage}.BIN')
        parsed = parse_stage(path)
        if is_test_stage(stage):
            parsed['errors'].append('test/saturn/prologue stage: raw ids only')

        enum_map = enum_for_stage(stage)
        update_map = updates_for_stage(stage)
        enemy_spawns = {}          # enemy id -> set of (roomId, x, y)
        raw_for_stage = {}         # symbol -> set of rooms

        for entity in parsed['entities']:
            if not entity['inside']:
                out_of_room += 1
                continue
            enum_symbol = enum_map.get(entity['id'])
            symbol = enum_symbol
            enemy = None
            enemy_targets = None
            stage_alias_id = STAGE_ID_ALIASES.get((stage, entity['id']))
            if stage_alias_id and stage_alias_id in enemy_by_id:
                enemy = enemy_by_id[stage_alias_id]
                symbol = f'E_{enemy["name"].upper().replace(" ", "_")}'
            elif enum_symbol == 'E_COFFIN' and (entity['params'] & 0xFF) == 0:
                # Coffin with params&0xFF==0 spawns a Blood Skeleton when
                # broken (decomp src/st/cat/e_coffin.c); other params are
                # item drops. CAT stage only.
                enemy_targets = ['enemy-blood-skeleton']
            elif enum_symbol == 'E_BOMB_KNIGHT':
                # One function, two enemies (src/st/e_bomb_knight.h):
                # rock_knight_mode = params & 1 selects g_EInitRockKnight
                # (params!=0) vs g_EInitBombKnight (params==0). RNO4
                # places all 9 with params=1 (Rock Knights); RNZ1 all
                # params=0 (Bomb Knights).
                enemy_targets = [
                    'enemy-rock-knight' if (entity['params'] & 1)
                    else 'enemy-bomb-knight'
                ]
            elif enum_symbol == 'E_FLEA_ARMOR':
                # EntityFleaArmor death (step 8, src/st/e_flea_armor.h)
                # transforms the same entity into E_FLEA_MAN
                # (pfnUpdate = EntityFleaMan): the mount flea under the
                # armour. Count the room for both, merged with Flea Man's
                # own direct placements (set-unioned per stage below).
                enemy_targets = ['enemy-flea-armor', 'enemy-flea-man']
            elif enum_symbol == 'E_SWORD_LORD' and stage == 'NZ1':
                # Sword Lord death (step 6, src/st/e_sword_lord.h) spawns
                # exactly one E_VANDAL_SWORD, guarded by #ifdef
                # STAGE_IS_NZ1 -- Clock Tower only, never the NO1
                # Outer Wall Sword Lord.
                enemy_targets = ['enemy-sword-lord', 'enemy-vandal-sword']
            elif enum_symbol == 'E_BOSS_DOOR_TRIGGER' and stage == 'NZ1':
                # EntityBossFightManager (src/st/nz1/bossfight.c) creates
                # E_KARASUMAN in the boss room at this trigger's cell.
                enemy_targets = ['enemy-karasuman']
            elif enum_symbol == 'E_MEDUSA_HEAD_SPAWNER':
                # params indexes medusaHeadSpawnerParams[] in e_medusa_head.h;
                # yellowChance is out of 16 (0 = always Blue, 16 = always Yellow).
                yellow_chance = [0, 2, 8, 16, 8, 8, 16, 16]
                chance = yellow_chance[entity['params']] if 0 <= entity['params'] < len(yellow_chance) else 0
                enemy_targets = []
                if chance < 16:
                    enemy_targets.append('enemy-medusa-head-blue')
                if chance > 0:
                    enemy_targets.append('enemy-medusa-head-yellow')
            elif enum_symbol and not enum_symbol.startswith('E_ID_'):
                if enum_map:
                    enemy = match_symbol(enum_symbol, by_norm, stage, enemy_by_id)
            elif not is_test_stage(stage):
                function_name = update_map.get(entity['id'])
                candidate = function_to_symbol(function_name) if function_name else None
                if candidate:
                    enemy = match_symbol(candidate, by_norm, stage, enemy_by_id)
                    if enemy:
                        symbol = candidate
            if symbol is None:
                function_name = update_map.get(entity['id'])
                candidate = function_to_symbol(function_name) if function_name else None
                symbol = candidate or f'E_ID_0x{entity["id"]:02X}'
            raw_entity_counts[f'{stage}:{symbol}'] = (
                raw_entity_counts.get(f'{stage}:{symbol}', 0) + 1
            )

            if is_test_stage(stage):
                raw_for_stage.setdefault(symbol, set()).add(f'{entity["x"]},{entity["y"]}')
                continue

            if enemy is None and not enemy_targets:
                if enum_map or update_map:
                    raw_for_stage.setdefault(symbol, set()).add(
                        f'{entity["x"]},{entity["y"]}'
                    )
                continue

            room_id = room_id_for(cell_rooms, parsed['castle'], entity['x'], entity['y'])
            if room_id is None:
                # The stage room exists but the app grid lacks that cell
                # (decorative/outside map cells). Keep it out of byEnemy so
                # the map never points at a nonexistent room.
                unmapped_spawns += 1
                continue
            target_ids = enemy_targets or [enemy['id']]
            for target_id in target_ids:
                if target_id in enemy_by_id:
                    enemy_spawns.setdefault(target_id, set()).add(
                        (room_id, entity['x'], entity['y'])
                    )

        for enemy_id, spawns in sorted(enemy_spawns.items()):
            enemy = enemy_by_id[enemy_id]
            entries = []
            for room_id, x, y in sorted(spawns):
                entries.append(
                    {
                        'stage': stage,
                        'x': x,
                        'y': y,
                        'castle': parsed['castle'],
                        'roomId': room_id,
                    }
                )
                matched_spawns += 1
            by_enemy.setdefault(enemy['name'], [])
            by_enemy[enemy['name']].extend(entries)
            by_enemy_id.setdefault(enemy_id, [])
            by_enemy_id[enemy_id].extend(entries)

        for symbol, cells in sorted(raw_for_stage.items()):
            key = f'{stage}:{symbol}'
            by_entity_id[key] = {
                'stage': stage,
                'entity': symbol,
                'castle': parsed['castle'],
                'cells': sorted(
                    (
                        {'x': int(cell.split(',')[0]), 'y': int(cell.split(',')[1])}
                        for cell in cells
                    ),
                    key=lambda item: (item['x'], item['y']),
                ),
            }

        stage_meta.append(
            {
                'stage': stage,
                'castle': parsed['castle'],
                'rooms': parsed['rooms'],
                'layoutSource': parsed['layoutSource'],
                'entities': len(parsed['entities']),
                'enemyRooms': sum(len(spawns) for spawns in enemy_spawns.values()),
                'errors': parsed['errors'],
            }
        )

    # Factory-spawned enemies inherit their summoner parent's rooms
    # (Mudman is only ever summoned by the Lesser Demon).
    # NOTE: enemy-mudman deliberately has no parent copy. Its only true
    # source is the normal-castle Lesser Demon boss summons (recorded in
    # rooms.json at N-46-20); disc Lesser Demon spawns are all inverted
    # Necromancy Laboratory rooms, whose demons only copy themselves.
    PARENT_SPAWNS = {
        'enemy-corpseweed': 'enemy-thornweed',      # grown form of Thornweed
        'enemy-warg-rider': 'enemy-fire-warg',      # same EntityFireWarg, rider EInit
        'enemy-owl-knight': 'enemy-owl',            # knight rides the Owl
    }
    for child_id, parent_id in PARENT_SPAWNS.items():
        if parent_id in by_enemy_id and child_id in enemy_by_id:
            entries = [dict(e) for e in by_enemy_id[parent_id]]
            by_enemy_id[child_id] = entries
            by_enemy[enemy_by_id[child_id]['name']] = entries
            matched_spawns += len(entries)

    # Stable ordering: enemy name (case-insensitive), then stage/x/y.
    ordered = {}
    for name in sorted(by_enemy, key=str.lower):
        ordered[name] = sorted(
            by_enemy[name], key=lambda item: (item['stage'], item['y'], item['x'])
        )
    ordered_ids = {}
    for enemy_id in sorted(by_enemy_id):
        ordered_ids[enemy_id] = sorted(
            by_enemy_id[enemy_id], key=lambda item: (item['stage'], item['y'], item['x'])
        )

    covered = len(ordered_ids)
    playable_enemies = [enemy for enemy in enemies if enemy.get('version') == 'PS1']
    output = {
        'byEnemy': ordered,
        'byEnemyId': ordered_ids,
        'byEntityId': dict(sorted(by_entity_id.items())),
        'meta': {
            'generatedFrom': 'PS1 disc stage overlays (scratch/disc_st)',
            'stagesSeen': stage_names,
            'stages': stage_meta,
            'enemiesCovered': covered,
            'enemiesTotal': len(enemies),
            'ps1EnemiesCovered': len([eid for eid in ordered_ids if enemy_by_id[eid].get('version') == 'PS1']),
            'ps1EnemiesTotal': len(playable_enemies),
            'saturnEnemiesCovered': len([eid for eid in ordered_ids if enemy_by_id[eid].get('version') == 'Saturn']),
            'saturnEnemiesTotal': len([e for e in enemies if e.get('version') == 'Saturn']),
            'spawnRooms': matched_spawns,
            'unmappedSpawnCells': unmapped_spawns,
            'outOfRoomEntities': out_of_room,
        },
    }
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(OUT, 'w', encoding='utf-8', newline='\n') as handle:
        json.dump(output, handle, indent=1, ensure_ascii=False)
        handle.write('\n')

    # ------------------------------------------------------------------
    # Report
    # ------------------------------------------------------------------
    print(f'wrote {OUT} ({os.path.getsize(OUT)} bytes)')
    print(f'stages: {len(stage_names)} | covered enemies: {covered}/{len(enemies)} '
          f'(PS1 {output["meta"]["ps1EnemiesCovered"]}/{len(playable_enemies)})')
    print(f'spawn rooms: {matched_spawns} | unmapped cells: {unmapped_spawns} '
          f'| out-of-room entities: {out_of_room}')
    for meta in stage_meta:
        errors = f' ERRORS={meta["errors"]}' if meta['errors'] else ''
        print(f'  {meta["stage"]:5s} {meta["castle"]:8s} rooms={meta["rooms"]:3d} '
              f'layout={meta["layoutSource"]:8s} entities={meta["entities"]:4d} '
              f'enemyRooms={meta["enemyRooms"]:3d}{errors}')

    print('\nTop covered enemies:')
    for name, entries in sorted(ordered.items(), key=lambda item: -len(item[1]))[:15]:
        print(f'  {name:28s} {len(entries):4d} rooms')

    # Sanity check against rooms.json specificEnemies.
    print('\nsanity: rooms.json specificEnemies vs extracted spawns')
    checked = 0
    found = 0
    missing = []
    for room in rooms:
        for enemy_id in room['specificEnemies']:
            checked += 1
            entries = ordered_ids.get(enemy_id, [])
            if any(entry['roomId'] == room['id'] for entry in entries):
                found += 1
            else:
                missing.append((room['id'], enemy_id))
    print(f'  specificEnemies refs: {checked}, confirmed by stage data: {found}')
    if missing:
        print(f'  not confirmed: {len(missing)}')
        for room_id, enemy_id in missing[:12]:
            print(f'    {room_id} {enemy_id}')

    # A few concrete examples asked for in the task.
    for enemy_id in ('enemy-skeleton', 'enemy-blood-skeleton', 'enemy-slinger',
                     'enemy-bone-archer', 'enemy-ghost-skull'):
        entries = ordered_ids.get(enemy_id, [])
        sample = ', '.join(
            f"{entry['stage']} ({entry['x']},{entry['y']}) -> {entry['roomId']}"
            for entry in entries[:4]
        )
        print(f'  {enemy_id}: {len(entries)} rooms {sample}')


if __name__ == '__main__':
    main()
