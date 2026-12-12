# Castlevania: SotN Ultimate — Interactive Map & 211.8% Tracker

A mobile-first interactive map, completion tracker, and database for
**Castlevania: Symphony of the Night — Ultimate (PS1) v1.5**, the fan mod that
brings the Saturn and PSP content into the PS1 release on a single disc:

- Mod source & releases: <https://github.com/renanbianchi/sotn-ultimate/releases>
- Romhacking.net entry (Hack #10241): <https://www.romhacking.net/hacks/10241/>

The tracker covers the mod as-built: both castles, the four Saturn bonus areas
(Underground Garden, Cursed Prison, Hell Garden, Soul Prison), Saturn/PSP
enemies, items and bosses, and the Ultimate-only content — mapped to the exact
rooms where everything lives in v1.5.

## Features

- **Canvas map of both castles** (Normal / Inverted / Both; stacked vertically
  on mobile in Both scope) with pinch/pan/inertia, plate-bounds clamping, and
  the viewport restored exactly where you left it on reload.
- **Area-level tracker** — mark areas visited, rooms visited, pickups
  collected, bosses defeated, items/enemies checked; live completion % against
  the 211.8% target. Everything persists locally (IndexedDB) and can optionally
  sync across devices (see below).
- **Room & area guides** — per-area walkthrough descriptions, found items,
  interactions, bosses, enemy tables with drop percentages (recomputed from
  your LCK/Arcana and the PS1/Saturn balance setting), and detailed
  secrets & breakable-wall notes.
- **Codex** — searchable Areas / Items / Spells / Bestiary views: 327 items
  (with speed/range/specials and enriched effect notes), the Alucard and
  Maria spell lists with inputs/MP/effects, 165 enemies with stats, drops and
  resistances.
- **Locate** — "Locate" on any enemy or item pinpoints its rooms and opens
  the current room/area sheet there: disc-derived spawn rooms parsed from the
  v1.5 stage binaries (`public/data/spawns.json`, 138/165 enemies incl. 16/17
  Saturn-only), recorded boss/summon rooms, and spawner-parent mappings (e.g.
  Mudman → the Lesser Demon boss room). Enemies with no exact room pulse their
  area perimeter instead of teleporting you across the castle.
- **Game-faithful map marks** — same-area and inter-area doors (dotted bars),
  hammers on breakable edges only, progression-direction chevrons in
  connection rooms, and the real in-game save-point polyhedron and warp-station
  gradient sprites.
- **Sampled area palettes** — each area's colour is sampled from actual SotN
  area artwork (wiki galleries + revned77's per-area map renders), not themed
  guesses.
- **Cross-device sync (optional)** — set a personal sync token in Settings and
  your tracker state follows you between phone and laptop via a tiny
  self-hosted sync service (`sync/`), proxied at `/api/` by Nginx. Local-first:
  fully usable offline; last-write-wins by timestamp.
- **Installable web app** — add it to your home screen for a standalone,
  full-screen experience with a proper touch icon and transparent status bar
  (safe-area aware on notched phones).

## Quick start

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # type-check + production build into dist/
npm run preview    # serve dist/ at http://localhost:4173
```

The production build uses `base: './'`, so `dist/` can be served from a domain
root or a subpath without rebuilding.

### Data integrity

Game data lives in `public/data/*.json` and is copied to `dist/data/` at build
time, fetched asynchronously at startup, and indexed once into O(1) lookups.

```bash
python scratch/test_integrity.py
# Areas: 30 | Rooms: 2000 | Enemies: 165 | Items: 327
```

## Deploy (Docker / Podman + Nginx)

```bash
git clone <your-repo>
cd sotn-map
podman compose up --build -d    # or: docker compose up --build -d
# open http://localhost:31741
```

The web UI is published on the obscure high port **31741** (not the usual
8080) to keep casual bot scans away — change it in `docker-compose.yml` if
you like. Note the origin changes with the port: reconnect sync (same token)
on the new origin to pull your state back. Traffic is plain HTTP; keep the
instance on trusted networks/VPN, or terminate TLS in front of it however
you prefer.

Two-stage image: `node:22-alpine` builds the app; `nginx:1.27-alpine` serves
`dist/` (SPA fallback, gzip, immutable hashed-asset caching) and reverse-
proxies `/api/state` to the internal `sync` service (port 8787, not published
on the host; state blobs live in the `sync-data` volume). Vite copies
`public/` (data + sprites) into `dist/` during the container build, so
everything deploys from a clean clone.

## Architecture

```
public/data/                 areas.json, rooms.json, enemies.json, items.json, spawns.json
public/items/, public/enemies/, public/map/   in-game sprite PNGs + indexes
src/
  data/loadData.ts           async fetch + O(1) indexes
  data/sync.ts               optional cross-device state sync client
  hooks/useTracker.ts        IndexedDB persistence + legacy migration + sync
  components/CastleCanvas.tsx   canvas engine, pointer physics, hit-testing, viewport restore
  components/TopBar.tsx         search / castle switch / menus / settings
  components/SearchOverlay.tsx  rooms, areas, enemies, items, drops
  components/LayersDrawer.tsx   layer toggles + 30-area jump list
  components/AreaInspector.tsx  walkthroughs, loot, bosses, enemies, secrets
  components/RoomInspector.tsx  room pickups, exits, bosses, drop tables
  components/InspectorSheet.tsx bottom sheet (mobile) / right card (desktop)
  components/CodexOverlay.tsx   lazy-loaded Areas / Items / Bestiary views
sync/sync_server.py          tiny stdlib sync backend (token-hashed JSON store)
scratch/                     data pipeline: stage-BIN parsing, sprite fetching, integrity tests
```

### Persistence & sync

- Primary store: IndexedDB (via `idb-keyval`), with a one-time migration from
  the legacy localStorage key and a localStorage fallback.
- Imports are validated with strict Zod schemas before merging.
- Optional sync: open **Progress & Settings** (completion pill on desktop,
  hamburger menu on mobile), enter the same secret token there and click
  **Connect sync** on each device. State then pushes (debounced) to the sync
  service and pulls on load; newer `updatedAt` wins, no account, no third
  party. Connect first on the device holding your main progress (it seeds the
  remote; later devices pull). The token is sent in a header only and stored
  locally in hashed-file form server-side; traffic is plain HTTP, so keep the
  deployment on your LAN/VPN or behind TLS.

### Performance

- 2,000 room cells on one canvas with viewport culling and DPR-aware backing
  stores; O(1) grid hit-testing; the render loop idles when nothing changes.
- Initial JS entry ≈136 KB gzip; codex views are lazy-loaded chunks. Game data
  is served from `dist/data/*.json`, never bundled into JS.

## Data model

```
room_id ↔ enemy_id ↔ item_id
```

- 30 areas (26 standard + 4 Saturn) · 2,000 room cells · 165 enemies/bosses ·
  327 items/relics/equipment/spells
- Spawn rooms are parsed from the v1.5 disc's stage binaries and matched to
  enemies via the `sotn-decomp` entity enums and the Ultimate mod's own
  stage entity tables (`scratch/build_spawns.py`); `public/data/spawns.json`
  is the generated output.

## Recent changes — December 2026 audit consolidation

Everything below was verified against the Ultimate v1.5 disc binaries
(`scratch/disc_st/`, parsed by `scratch/build_spawns.py`), the
`sotn-decomp`/Ultimate-mod source, and at least two independent guides
(GamerCorner, StrategyWiki, Castlevania Wiki, Zach Keene's FAQ) — guide
text alone was never treated as ground truth.

### Data correctness (11-category disc/decomp audit)

- Pickups 611 → 678, mirrored exactly between `items.json` and
  `rooms.json`: $100/$250 wrong-room fixes, $400 verified perfect, the
  only $1,000/$2,000 candle rooms relabelled from $1/$2, and the 36 true
  $1 coin candles now listed. Missing placements added (Pork Bun, Red
  Bean Bun, Green Tea layout, Galamoth's Life Max Up, second Heart Max
  Up at I-40-40, alternate Heart placement at N-9-43) — vessel totals
  now match the disc exactly: **Life 48 / Heart 33**.
- Wrong-room clusters fixed in both files: Olrox urns
  (Broadsword/Cheese/Onyx → N-32-22), Cross Shuriken/Karma Coin urn
  cells, Resist scrolls, Hammer, Shiitake, Manna Prism, Shield Potion,
  Resist Stone; holder rooms corrected from disc type-2 holders —
  Cursed Prison tower corners (Karma Coin/Astral Dagger/Smelly Rice) and
  Soul Prison tower (Library Card/Delicious Meal). Shop prices filled
  in (Castle Map, Magic Scrolls 1–5, Jewel of Open); Smelly Rice note
  corrected (poison damage, not healing).
- Bosses: Entrance Slogra & Gaibon retreat fight added; Scylla entry
  gains its wyrm; spurious Reverse Colosseum boss removed and
  `enemy-werewolf-green` is no longer a boss. Drops/rates fixed
  (Gargoyle Lv.25 rare = Resist Stone, Bone Ark 16/4, Spectral Swords
  rates, swapped Wight/Will O' Wisp descriptions).
- Spawns: Corpseweed rooms filtered to params=1 (Thornweed-form)
  placements (22 rooms); TE-area `specificEnemies` regenerated from
  disc placements (290 → 100 refs; spawner-only Skeleton Beast removed).
  Coverage: 138/165 enemies, incl. Maria Renard.
- All 131 sentence-case item names retitled to the romhack's Title Case
  display spelling (derived from the disc item tables), with disc
  spellings honoured where they differ (`Godspeed Shoes` one word,
  `Cat-Eye Circlet` expanded from the disc abbreviation, `Str. Potion`
  expanded to `Strength Potion`). Subweapon stats/Item Crash costs and
  the Maria Doll crash input verified/corrected.

### Guides, methods and hints (10 + 10 + 10 area batches)

- 64 area-description corrections: factual fixes (Cursed Prison
  stone-block gate, Hell Garden's unguarded Alucard Spear, Soul Prison
  tower-holder enemy counts, Succubus via the purple save point,
  Faerie Scroll in its upper-floor alcove, Dark Blade in the adjoining
  room, Talwar/Dragon Helm locations) plus phrasing cleanup.
- 200 how-to-find corrections, mirrored in both data files: methods
  verified per pickup with ≥2 sources; where two methods work the text
  says both (e.g. "double jump up to it, or use Form of Bat to fly up
  to it"); redundant "(Item name)" parentheticals and filler tails
  ("to get what is hidden behind it") removed throughout.
- All 116 previously-empty hints now give the item's actual in-room
  position (pedestal, ledge, floor end, raised platform…) from disc
  entity positions + guides. **Zero empty hints remain.**
- Clock Tower gear pins now state the exact strike counts from the
  decomp (`e_gear_puzzle.c` targets): Gear 1 = 2, Gear 2 = 8,
  Gear 3 = 3, Gear 4 = 14.
- Form references standardized everywhere (descriptions, hints,
  secrets, notes, spells) to "Use Form of Bat / Form of Mist / Form of
  Wolf". No internal room codes, flag names (`NO4_OPEN`, `params-0`),
  or gear-code jargon remains in player-facing prose; the Entrance
  Death pin was removed (equipment loss is intended progression —
  Death Skip glitches are explained in the Entrance description).

### Map, search and UI

- Selected-area colouring now covers the whole corridor chain touching
  the area (fill, not just border), and area perimeters no longer paint
  over door dashes at connection doorways. Castle plates render
  borderless on the black background (no plate outline), and in
  installed-PWA mode the canvas top axis sits at inset+0 (on the
  safe-area boundary just below the Dynamic Island: 54pt
  status-bar frame, 59–62pt top safe area, island bottom ≈48pt)
  with the TopBar dropped below the axis labels so no tick number hides
  under the search/hamburger row. A fixed, visually empty black
  top-edge strip gives iOS WebKit a solid status-bar colour to
  sample, suppressing the standalone progressive blur over the
  axis without moving the TopBar.
- Areas codex: the Done button now fills/clears the area's rooms (the
  separate Fill/Clear button and checklist state are gone), the locate
  pin sits beside the area name, the default sort groups by castle in
  first-playthrough order (Saturn areas sit with their castle peers),
  Castle/Version pills stack cleanly, and the Saturn name tint was
  removed (the pill already signals it). Progress & Settings counts
  fully-visited areas.
- Locate highlights **all** spawn rooms (12-cap removed, exact-count
  toast) and focuses the current castle first, then the enemy's own
  area order (Blood Skeleton from the codex now focuses Alchemy
  Laboratory). Dropped-by column shows enemy sprites; Summon Vines'
  sprite background is transparent.
- In-prose game names render gold with canonical spelling (`GoldText`:
  items, spells, enemies, Forms), with verb/context exclusions so
  ordinary words stay plain ("Cross from…", "Clock Tower", "Death
  Skip"). Boss names are spaced (`Slogra & Gaibon`).
- Global search ranks by relevance for every query: exact/start/word
  name matches first, then directly-related results (enemies dropping
  a matched item, rooms/areas containing it), then mentions; groups
  are ordered by their best match instead of Rooms-first.
- Connection (area-name) buttons in the details pane use the UI sans
  font instead of the mono coordinate font.

### iOS / WebKit hardening

- Inputs no longer trigger iOS focus auto-zoom: on coarse pointers all
  fields compute to ≥16px, with `font-size-adjust` preserving each
  field's original visual size (16px search/help 13–14px glyphs,
  11px selects/textarea glyphs). Viewport pinch zoom is untouched.
- `text-size-adjust: 100%` (no rotation text inflation),
  `color-scheme: dark`, global tap-highlight off, long-press
  callout/selection suppressed on app chrome (kept inside fields),
  `touch-action: manipulation` on controls, search keyboard hints on
  codex inputs, true-black `theme-color`, and a valid `robots.txt`.
- Lighthouse on the local preview build (Moto G emulation): see the
  commit message / run output — Performance, Accessibility,
  Best Practices and SEO all score in the high 90s–100 (run variance
  on Performance), CLS 0.

## Credits & licences

**This is a fan project. It is not affiliated with Konami, Renan Bianchi, or
the `sotn-decomp` project.** Castlevania: Symphony of the Night and all game
names, sprites and artwork are trademarks/copyright of Konami.

- **Application code** (this repo's `src/`, `sync/`, build config):
  [MIT](LICENSE) — unless a file says otherwise.
- **Game sprites** (`public/items/`, `public/enemies/`, `public/map/`):
  fetched from the Castlevania Wiki (Fandom) via its MediaWiki API, with
  additional icons from RPGClassics' SotN shrine and the Satquip wiki. Wiki
  *text* on Fandom is CC BY-SA 3.0, but the sprite *images* are Konami's
  copyrighted assets, reproduced here under fair use for personal,
  non-commercial reference. **If you make this repo public, consider removing
  those PNG directories (the app falls back to glyphs) or replace them with
  your own captures.**
- **Data & research**: Gamer Corner Guides, StrategyWiki / Castlevania Wiki,
  the `sotn-decomp` project and the SotN Ultimate mod source (AGPL-3.0) for
  entity tables, and revned77's per-area map renders for sampled palettes.
  Drop-rate maths follows the community-tested formulas (see in-app credits).
- **The game mod itself**: SotN Ultimate v1.5 by Renan Bianchi
  (belaLugosiIsDead) — <https://github.com/renanbianchi/sotn-ultimate>.
  You need your own discs to build it; this repo contains no game data.
