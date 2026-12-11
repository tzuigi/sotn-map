import json
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'public', 'data')

areas = json.load(open(os.path.join(DATA, 'areas.json'), encoding='utf-8'))
rooms = json.load(open(os.path.join(DATA, 'rooms.json'), encoding='utf-8'))
enemies = json.load(open(os.path.join(DATA, 'enemies.json'), encoding='utf-8'))
items = json.load(open(os.path.join(DATA, 'items.json'), encoding='utf-8'))

area_ids = {a['id'] for a in areas}
room_ids = {r['id'] for r in rooms}
enemy_ids = {e['id'] for e in enemies}
item_ids = {i['id'] for i in items}

# 1. Check room -> areaId integrity
bad_area = [r['id'] for r in rooms if r['areaId'] != 'connection' and r['areaId'] not in area_ids]
assert not bad_area, f'Bad areaIds: {bad_area}'

# 2. Check room -> pickups -> itemId integrity
bad_pickup = [(r['id'], p['itemId']) for r in rooms for p in r['pickups'] if p['itemId'] not in item_ids]
assert not bad_pickup, f'Bad pickup itemIds: {bad_pickup}'

# 3. Check room -> specificEnemies / bosses -> enemyId integrity
bad_en = [(r['id'], eid) for r in rooms for eid in r['specificEnemies'] if eid not in enemy_ids]
assert not bad_en, f'Bad specificEnemies: {bad_en}'

# 4. Check item -> locations -> roomId integrity
bad_loc = [(i['id'], l['roomId']) for i in items for l in i['locations'] if l['roomId'] not in room_ids]
assert not bad_loc, f'Bad item locations: {bad_loc}'

# 5. Check enemy -> areas integrity
bad_ea = [(e['id'], aid) for e in enemies for aid in e['areas'] if aid not in area_ids]
assert not bad_ea, f'Bad enemy areas: {bad_ea}'

# 6. Verify all 4 Saturn zones + Ultimate additions exist
for must_area in ['underground-garden', 'cursed-prison', 'hell-garden', 'soul-prison']:
    assert must_area in area_ids, f'Missing Saturn area {must_area}'
    assert any(r['areaId'] == must_area for r in rooms), f'No rooms for {must_area}'

for must_room in ['N-2-44', 'N-2-45', 'N-3-43', 'N-21-44', 'N-27-36', 'N-36-34', 'I-61-18', 'I-60-20', 'I-42-19', 'I-32-27', 'N-32-8', 'N-40-38', 'N-50-9', 'N-20-51', 'N-20-18', 'N-33-18', 'N-19-20', 'N-32-31', 'I-15-21']:
    assert must_room in room_ids, f'Missing key room {must_room}'

print('ALL REFERENTIAL INTEGRITY CHECKS PASSED!')
print(f'Areas: {len(areas)} | Rooms: {len(rooms)} | Enemies: {len(enemies)} | Items: {len(items)}')
