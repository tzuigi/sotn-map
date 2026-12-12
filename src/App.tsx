import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckSquare, Layers, MousePointer2 } from 'lucide-react';
import { DataProvider } from './data/DataContext';
import { loadData, type DataBundle } from './data/loadData';
import { useTracker } from './hooks/useTracker';
import { useMediaQuery, useViewport } from './hooks/useMediaQuery';
import { useToast } from './components/Toast';
import { LoadingScreen } from './components/LoadingScreen';
import { TopBar } from './components/TopBar';
import { CastleCanvas } from './components/CastleCanvas';
import { SearchOverlay } from './components/SearchOverlay';
import { LayersDrawer } from './components/LayersDrawer';
import { InspectorSheet } from './components/InspectorSheet';
import { RoomInspector } from './components/RoomInspector';
import { AreaInspector } from './components/AreaInspector';
import { CompletionModal } from './components/CompletionModal';
import { CodexOverlay, type CodexTab } from './components/CodexOverlay';
import type { CastleSide, EnemyData, ItemData, MapScope } from './types';
import { calcCompletionPercent } from './utils/completion';
import { formatSyncStatusLabel } from './data/sync';
import type { SearchEntry } from './utils/search';

interface CodexState {
  open: boolean;
  tab: CodexTab;
  seed: string;
  nonce: number;
}

type Selection =
  | { kind: 'area'; id: string }
  | { kind: 'room'; id: string }
  | null;

export function App() {
  const [data, setData] = useState<DataBundle | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [retryKey, setRetryKey] = useState(0);

  const tracker = useTracker();
  const { state, ready, updateSettings, toggleLayer, toggleRoomVisited } = tracker;
  const { push: pushToast } = useToast();
  const isMobile = useMediaQuery('(max-width: 767px)');
  const viewport = useViewport();

  const [selection, setSelection] = useState<Selection>(null);
  const [layersOpen, setLayersOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [completionOpen, setCompletionOpen] = useState(false);
  const [markMode, setMarkMode] = useState(false);
  const [highlightedRoomIds, setHighlightedRoomIds] = useState<Set<string>>(new Set());
  const [highlightedAreaIds, setHighlightedAreaIds] = useState<Set<string>>(new Set());
  const [focusRoomRequest, setFocusRoomRequest] = useState<{ roomId: string; nonce: number } | null>(null);
  const [focusAreaRequest, setFocusAreaRequest] = useState<{ areaId: string; nonce: number } | null>(null);
  const [codex, setCodex] = useState<CodexState>({
    open: false,
    tab: 'areas',
    seed: '',
    nonce: 0,
  });

  useEffect(() => {
    let cancelled = false;
    setLoadError(null);
    void loadData()
      .then((bundle) => {
        if (!cancelled) setData(bundle);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : 'Unknown loading error.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [retryKey]);

  const settings = state.settings;
  const layers = settings.layers;

  const visitedCount = useMemo(
    () => Object.keys(state.visitedRooms).filter((key) => state.visitedRooms[key]).length,
    [state.visitedRooms]
  );
  const completionPct = useMemo(
    () => calcCompletionPercent(visitedCount, data?.totalRooms ?? 0),
    [data?.totalRooms, visitedCount]
  );

  const selectedRoom =
    selection?.kind === 'room' && data ? data.roomById.get(selection.id) ?? null : null;
  const selectedArea =
    selection?.kind === 'area' && data ? data.areaById.get(selection.id) ?? null : null;

  const ensureScopeForCastle = useCallback(
    (castle: CastleSide) => {
      if (settings.scope !== 'both' && settings.scope !== castle) {
        updateSettings({ scope: castle });
      }
    },
    [settings.scope, updateSettings]
  );

  const clearHighlights = useCallback(() => {
    setHighlightedRoomIds(new Set());
    setHighlightedAreaIds(new Set());
  }, []);

  const selectArea = useCallback(
    (areaId: string, focus = false) => {
      if (areaId === 'connection') {
        setSelection(null);
        clearHighlights();
        return;
      }
      const area = data?.areaById.get(areaId);
      if (!area) return;
      setSelection({ kind: 'area', id: areaId });
      setLayersOpen(false);
      setSearchOpen(false);
      setCodex((prev) => ({ ...prev, open: false }));
      setHighlightedRoomIds(new Set());
      if (focus) {
        ensureScopeForCastle(area.castle);
        setFocusAreaRequest({ areaId, nonce: Date.now() });
      }
    },
    [clearHighlights, data, ensureScopeForCastle]
  );

  const handleMapTap = useCallback(
    (roomId: string) => {
      const room = data?.roomById.get(roomId);
      if (!room) return;
      // Tapping the map selects the whole area and animates it into view.
      selectArea(room.areaId, true);
    },
    [data, selectArea]
  );

  const handleSelectRoom = useCallback(
    (roomId: string) => {
      const room = data?.roomById.get(roomId);
      if (room) ensureScopeForCastle(room.castle);
      setSelection({ kind: 'room', id: roomId });
      setLayersOpen(false);
      setSearchOpen(false);
      clearHighlights();
    },
    [clearHighlights, data, ensureScopeForCastle]
  );

  const handleClearSelection = useCallback(() => {
    setSelection(null);
    clearHighlights();
  }, [clearHighlights]);

  const handleJumpToArea = useCallback(
    (areaId: string) => {
      selectArea(areaId, true);
    },
    [selectArea]
  );

  const handleJumpToConnection = useCallback(
    (areaName: string) => {
      const area = data?.areas.find(
        (candidate) => candidate.name.toLowerCase() === areaName.toLowerCase()
      );
      if (area) selectArea(area.id, true);
    },
    [data, selectArea]
  );

  const handleJumpToRoom = useCallback(
    (roomId: string, label?: string) => {
      const room = data?.roomById.get(roomId);
      if (!room) return;
      ensureScopeForCastle(room.castle);
      setCodex((prev) => ({ ...prev, open: false }));
      setLayersOpen(false);
      setSearchOpen(false);
      setHighlightedRoomIds(new Set([roomId]));
      setHighlightedAreaIds(new Set());
      setSelection({ kind: 'area', id: room.areaId });
      setFocusRoomRequest({ roomId, nonce: Date.now() });
      if (label) {
        const areaName = data?.areaById.get(room.areaId)?.name ?? 'the castle';
        pushToast(`Locating ${label}...\nFound in 1 room(s) in ${areaName}.`, 'locate');
      }
    },
    [data, ensureScopeForCastle, pushToast]
  );

  const openCodex = useCallback((tab: CodexTab = 'areas', seed = '') => {
    setSearchOpen(false);
    setLayersOpen(false);
    setCodex({ open: true, tab, seed, nonce: Date.now() });
  }, []);

  const handleCodexTab = useCallback((tab: CodexTab) => {
    setCodex((prev) => ({
      ...prev,
      tab,
      seed: prev.tab === tab ? prev.seed : '',
      nonce: Date.now(),
    }));
  }, []);

  const handleNavigateToEnemy = useCallback(
    (enemyId: string) => {
      const enemy = data?.enemyById.get(enemyId);
      if (!enemy) return;
      setCodex({ open: true, tab: 'bestiary', seed: enemy.name, nonce: Date.now() });
    },
    [data]
  );

  const locateEnemyOnMap = useCallback(
    (enemy: EnemyData) => {
      if (!data) return;

      setCodex((prev) => ({ ...prev, open: false }));
      setLayersOpen(false);

      const currentAreaId =
        selection?.kind === 'area'
          ? selection.id
          : selection?.kind === 'room'
            ? data.roomById.get(selection.id)?.areaId
            : undefined;
      const currentArea = currentAreaId ? data.areaById.get(currentAreaId) : undefined;
      const inCurrentArea = (roomId: string) =>
        currentAreaId != null && data.roomById.get(roomId)?.areaId === currentAreaId;

      // Rooms recorded in the app data (specificEnemies / boss encounters,
      // including boss summons such as the Lesser Demon's Skeleton).
      const recordedRoomIds = data.rooms
        .filter(
          (room) =>
            room.specificEnemies.includes(enemy.id) ||
            room.bosses.some((boss) => boss.enemyIds.includes(enemy.id))
        )
        .map((room) => room.id);

      // Disc-derived spawn rooms (all of them; no early cap, so rooms in
      // the area on screen are never cut off by an arbitrary slice).
      const spawnEntries =
        data.spawns.byEnemy[enemy.name] ??
        (data.spawns.byEnemyId ? data.spawns.byEnemyId[enemy.id] : undefined) ??
        [];
      const spawnRoomIds: string[] = [];
      const seenSpawnRoom = new Set<string>();
      for (const entry of spawnEntries) {
        if (!data.roomById.has(entry.roomId) || seenSpawnRoom.has(entry.roomId)) continue;
        seenSpawnRoom.add(entry.roomId);
        spawnRoomIds.push(entry.roomId);
      }

      const unionRooms = (a: string[], b: string[]) => {
        const seen = new Set<string>();
        const out: string[] = [];
        for (const id of [...a, ...b]) {
          if (seen.has(id)) continue;
          seen.add(id);
          out.push(id);
        }
        return out;
      };

      const focusRooms = (roomIds: string[], where: string) => {
        const targets = roomIds;
        const firstRoom = data.roomById.get(targets[0]);
        if (!firstRoom) return false;
        const castles = new Set(targets.map((id) => data.roomById.get(id)?.castle));
        if (castles.size > 1) {
          updateSettings({ scope: 'both' });
        } else {
          ensureScopeForCastle(firstRoom.castle);
        }
        setHighlightedRoomIds(new Set(targets));
        setHighlightedAreaIds(new Set());
        setSelection({ kind: 'area', id: firstRoom.areaId });
        setFocusRoomRequest({ roomId: firstRoom.id, nonce: Date.now() });
        pushToast(
          `Locating ${enemy.name}...\nFound in ${roomIds.length} room(s)${where}.`,
          'locate'
        );
        return true;
      };

      // The enemy is on screen in the current area: stay here and pinpoint
      // its exact rooms (recorded rooms + disc spawns in this area).
      if (currentAreaId && currentArea) {
        const here = unionRooms(
          recordedRoomIds.filter(inCurrentArea),
          spawnRoomIds.filter(inCurrentArea)
        );
        if (here.length > 0) {
          focusRooms(here, ` in ${currentArea.name}`);
          return;
        }
        if (enemy.areas.includes(currentAreaId)) {
          // Known to roam this area but no exact room recorded: pulse the
          // perimeter and stay put instead of jumping to another area.
          ensureScopeForCastle(currentArea.castle);
          setHighlightedRoomIds(new Set());
          setHighlightedAreaIds(new Set([currentAreaId]));
          setSelection({ kind: 'area', id: currentAreaId });
          setFocusAreaRequest({ areaId: currentAreaId, nonce: Date.now() });
          pushToast(
            `Locating ${enemy.name}...\nIt roams the ${currentArea.name}.`,
            'locate'
          );
          return;
        }
      }

      // Not here: pinpoint every recorded room plus disc spawn room.
      // Order by preferred castle first (current scope / selected area) so
      // the camera focus lands in the castle you're already viewing,
      // rather than whichever stage name sorts first in spawns.json.
      const everywhereRaw = unionRooms(recordedRoomIds, spawnRoomIds);
      const preferredCastle =
        settings.scope !== 'both'
          ? settings.scope
          : (currentArea?.castle ??
            (everywhereRaw[0] ? data.roomById.get(everywhereRaw[0])?.castle : undefined));
      const preferredFirst = preferredCastle
        ? [
            ...everywhereRaw.filter((id) => data.roomById.get(id)?.castle === preferredCastle),
            ...everywhereRaw.filter((id) => data.roomById.get(id)?.castle !== preferredCastle),
          ]
        : everywhereRaw;
      // Within the preferred castle, focus the earliest area in the
      // enemy's own areas[] order (stable for equal ranks).
      const areaRank = new Map(enemy.areas.map((id, i) => [id, i]));
      const everywhere = preferredFirst
        .map((id, idx) => ({ id, idx }))
        .sort((a, b) => {
          const ca = preferredCastle && data.roomById.get(a.id)?.castle === preferredCastle ? 0 : 1;
          const cb = preferredCastle && data.roomById.get(b.id)?.castle === preferredCastle ? 0 : 1;
          const ra = areaRank.get(data.roomById.get(a.id)?.areaId ?? '') ?? 99;
          const rb = areaRank.get(data.roomById.get(b.id)?.areaId ?? '') ?? 99;
          return ca - cb || ra - rb || a.idx - b.idx;
        })
        .map((x) => x.id);
      if (everywhere.length > 0) {
        focusRooms(everywhere, '');
        return;
      }

      if (enemy.areas.length > 0) {
        const firstArea = data.areaById.get(enemy.areas[0]);
        if (firstArea) ensureScopeForCastle(firstArea.castle);
        setHighlightedRoomIds(new Set());
        setHighlightedAreaIds(new Set(enemy.areas));
        setSelection({ kind: 'area', id: enemy.areas[0] });
        setFocusAreaRequest({ areaId: enemy.areas[0], nonce: Date.now() });
        pushToast(`Locating ${enemy.name}...\nShowing its areas on the map.`, 'locate');
      }
    },
    [data, ensureScopeForCastle, pushToast, selection, settings, updateSettings]
  );

  // Item locate mirrors enemy locate: close codex/search, open the current
  // details sheet on the item's room, focus + highlight it on the map.
  // Drop-only items (no pickup rooms) fall back to locating a dropping enemy.
  // Multi-castle items are located in ONE castle only (never widen to
  // scope 'both'): prefer the current scope's castle, or — in 'both' — the
  // castle of the currently selected area, else the first location's castle.
  const locateItemOnMap = useCallback(
    (item: ItemData) => {
      if (!data) return;
      const roomIds: string[] = [];
      const seen = new Set<string>();
      for (const loc of item.locations) {
        if (!data.roomById.has(loc.roomId) || seen.has(loc.roomId)) continue;
        seen.add(loc.roomId);
        roomIds.push(loc.roomId);
      }
      if (roomIds.length === 0) {
        const enemyId = item.droppedBy[0]?.enemyId;
        const enemy = enemyId ? data.enemyById.get(enemyId) : undefined;
        if (enemy) {
          locateEnemyOnMap(enemy);
          return;
        }
        pushToast(`No recorded locations for ${item.name}.`, 'info');
        return;
      }
      setCodex((prev) => ({ ...prev, open: false }));
      setLayersOpen(false);
      setSearchOpen(false);
      const currentAreaId =
        selection?.kind === 'area'
          ? selection.id
          : selection?.kind === 'room'
            ? data.roomById.get(selection.id)?.areaId
            : undefined;
      const currentAreaCastle = currentAreaId
        ? data.areaById.get(currentAreaId)?.castle
        : undefined;
      const preferredCastle: CastleSide | undefined =
        settings.scope === 'normal' || settings.scope === 'inverted'
          ? settings.scope
          : currentAreaCastle;
      const firstLocationRoom = data.roomById.get(roomIds[0]);
      if (!firstLocationRoom) return;
      // Prefer the current area's rooms (mirrors enemy locate), then the
      // preferred castle, else the first location's castle.
      const inCurrentArea = currentAreaId
        ? roomIds.filter((id) => data.roomById.get(id)?.areaId === currentAreaId)
        : [];
      let chosenCastle: CastleSide;
      let chosenRoomIds: string[];
      if (inCurrentArea.length > 0) {
        chosenRoomIds = inCurrentArea;
        chosenCastle = data.roomById.get(inCurrentArea[0])!.castle;
      } else {
        chosenCastle =
          preferredCastle &&
          roomIds.some((id) => data.roomById.get(id)?.castle === preferredCastle)
            ? preferredCastle
            : firstLocationRoom.castle;
        chosenRoomIds = roomIds.filter(
          (id) => data.roomById.get(id)?.castle === chosenCastle
        );
      }
      const targets = chosenRoomIds;
      const firstRoom = data.roomById.get(targets[0]);
      if (!firstRoom) return;
      ensureScopeForCastle(chosenCastle);
      setHighlightedRoomIds(new Set(targets));
      setHighlightedAreaIds(new Set());
      setSelection({ kind: 'area', id: firstRoom.areaId });
      setFocusRoomRequest({ roomId: firstRoom.id, nonce: Date.now() });
      const areaName = data.areaById.get(firstRoom.areaId)?.name ?? 'the castle';
      const otherCastleCount = roomIds.filter(
        (id) => data.roomById.get(id)?.castle !== chosenCastle
      ).length;
      const otherCastleSuffix =
        otherCastleCount > 0 ? ` (+${otherCastleCount} elsewhere)` : '';
      const roomWord = chosenRoomIds.length === 1 ? 'room' : 'rooms';
      pushToast(
        `Locating ${item.name}...\n${areaName} · ${chosenRoomIds.length} ${roomWord}${otherCastleSuffix}.`,
        'locate'
      );
    },
    [data, ensureScopeForCastle, locateEnemyOnMap, pushToast, selection, settings.scope]
  );

  // Item NAME clicks open the codex entry (mirrors enemy name -> bestiary);
  // the Locate icon button is what jumps the map (mirrors enemy Locate).
  const handleNavigateToItem = useCallback(
    (itemId: string) => {
      const item = data?.itemById.get(itemId);
      if (!item) return;
      setCodex({ open: true, tab: 'items', seed: item.name, nonce: Date.now() });
    },
    [data]
  );

  const handleLocateItem = useCallback(
    (itemId: string) => {
      const item = data?.itemById.get(itemId);
      if (item) locateItemOnMap(item);
    },
    [data, locateItemOnMap]
  );

  const handleNavigateToItemByName = useCallback((itemName: string) => {
    setCodex({ open: true, tab: 'items', seed: itemName, nonce: Date.now() });
  }, []);

  const handleSearchPick = useCallback(
    (entry: SearchEntry) => {
      setSearchOpen(false);
      if (entry.kind === 'room' && entry.roomId) {
        const room = data?.roomById.get(entry.roomId);
        if (room) ensureScopeForCastle(room.castle);
        setHighlightedRoomIds(new Set([entry.roomId]));
        setHighlightedAreaIds(new Set());
        setSelection({ kind: 'room', id: entry.roomId });
        setFocusRoomRequest({ roomId: entry.roomId, nonce: Date.now() });
        return;
      }
      if (entry.kind === 'area' && entry.areaId) {
        const area = data?.areaById.get(entry.areaId);
        if (area) ensureScopeForCastle(area.castle);
        setSelection({ kind: 'area', id: entry.areaId });
        setHighlightedRoomIds(new Set());
        setHighlightedAreaIds(new Set([entry.areaId]));
        setFocusAreaRequest({ areaId: entry.areaId, nonce: Date.now() });
        return;
      }
      if (entry.kind === 'enemy' && entry.enemyId) {
        setCodex({ open: true, tab: 'bestiary', seed: entry.label, nonce: Date.now() });
        return;
      }
      if (entry.itemId) {
        setCodex({ open: true, tab: 'items', seed: entry.label, nonce: Date.now() });
        return;
      }
      if (entry.enemyId) {
        const enemyName = entry.sub.split(' · ')[0];
        setCodex({ open: true, tab: 'bestiary', seed: enemyName, nonce: Date.now() });
      }
    },
    [data, ensureScopeForCastle]
  );

  const setScope = useCallback(
    (scope: MapScope) => {
      updateSettings({ scope });
    },
    [updateSettings]
  );

  const bottomInset = isMobile && selection ? Math.round(viewport.height * 0.4) : 0;
  const rightInset = !isMobile && selection ? 380 : 0;

  if (!data || !ready) {
    return (
      <LoadingScreen
        error={loadError}
        onRetry={loadError ? () => setRetryKey((key) => key + 1) : undefined}
      />
    );
  }

  return (
    <DataProvider value={data}>
      <div className="app-shell">
        <TopBar
          isMobile={isMobile}
          scope={settings.scope}
          onScopeChange={setScope}
          completionPct={completionPct}
          visitedCount={visitedCount}
          totalRooms={data.totalRooms}
          onOpenSearch={() => setSearchOpen(true)}
          onOpenCompletion={() => setCompletionOpen(true)}
          markMode={markMode}
          onToggleMarkMode={() => setMarkMode((value) => !value)}
          syncLabel={formatSyncStatusLabel(tracker.syncStatus)}
          syncTone={
            tracker.syncStatus.kind === 'synced'
              ? 'ok'
              : tracker.syncStatus.kind === 'error'
                ? 'error'
                : 'idle'
          }
          onOpenLayers={() => {
            setLayersOpen(true);
            setSelection(null);
            setSearchOpen(false);
          }}
        />

        <main className="map-shell">
          <CastleCanvas
            scope={settings.scope}
            layers={layers}
            selectedRoomId={selectedRoom?.id ?? null}
            selectedAreaId={selectedArea?.id ?? null}
            visitedRooms={state.visitedRooms}
            highlightedRoomIds={highlightedRoomIds}
            highlightedAreaIds={highlightedAreaIds}
            focusRoomRequest={focusRoomRequest}
            focusAreaRequest={focusAreaRequest}
            markMode={markMode}
            bottomInset={bottomInset}
            rightInset={rightInset}
            onSelectRoom={handleMapTap}
            onClearSelection={handleClearSelection}
            onToggleVisited={toggleRoomVisited}
          />
        </main>

        <div className="map-actions">
          <button
            type="button"
            className="map-action map-action-icon-only"
            aria-label="Layers and areas"
            title="Layers & Areas"
            onClick={() => {
              setLayersOpen(true);
              setSelection(null);
              setSearchOpen(false);
            }}
          >
            <Layers size={19} />
          </button>

          <button
            type="button"
            className={`map-action map-action-mode map-action-icon-only${markMode ? ' is-active' : ''}`}
            aria-pressed={markMode}
            aria-label={markMode ? 'Stop marking rooms' : 'Mark rooms visited'}
            title={markMode ? 'Marking' : 'Inspect'}
            onClick={() => setMarkMode((value) => !value)}
          >
            {markMode ? <CheckSquare size={19} /> : <MousePointer2 size={19} />}
          </button>
        </div>

        <LayersDrawer
          open={layersOpen}
          isMobile={isMobile}
          onClose={() => setLayersOpen(false)}
          layers={layers}
          onToggleLayer={toggleLayer}
          areas={data.areas}
          visitedRooms={state.visitedRooms}
          onJumpToArea={handleJumpToArea}
          onOpenCodex={() => openCodex('areas')}
        />

        <InspectorSheet
          open={Boolean(selectedRoom || selectedArea)}
          title=""
          isMobile={isMobile}
          side="right"
          onClose={handleClearSelection}
        >
          {selectedArea ? (
            <AreaInspector
              area={selectedArea}
              luck={settings.luck}
              arcana={settings.arcana}
              balanceMode={settings.balanceMode}
              visitedRooms={state.visitedRooms}
              collectedPickups={state.collectedPickups}
              checkedEnemies={state.checkedEnemies}
              onMarkAreaRooms={tracker.setRoomsVisited}
              onTogglePickup={tracker.togglePickupCollected}
              onToggleEnemyChecked={tracker.toggleEnemyChecked}
              onLocateEnemy={locateEnemyOnMap}
              onLocateItem={handleLocateItem}
              onNavigateToItem={handleNavigateToItem}
              onNavigateToEnemy={handleNavigateToEnemy}
              onJumpToAreaByName={handleJumpToConnection}
            />
          ) : (
            <RoomInspector
              room={selectedRoom}
              luck={settings.luck}
              arcana={settings.arcana}
              balanceMode={settings.balanceMode}
              visitedRooms={state.visitedRooms}
              collectedPickups={state.collectedPickups}
              defeatedBosses={state.defeatedBosses}
              onToggleVisited={toggleRoomVisited}
              onTogglePickup={tracker.togglePickupCollected}
              onToggleBoss={tracker.toggleBossDefeated}
              onSelectRoom={handleSelectRoom}
              onLocateItem={handleLocateItem}
              onNavigateToItem={handleNavigateToItem}
              onNavigateToEnemy={handleNavigateToEnemy}
              onHighlightEnemy={locateEnemyOnMap}
            />
          )}
        </InspectorSheet>

        <SearchOverlay
          open={searchOpen}
          isMobile={isMobile}
          onClose={() => setSearchOpen(false)}
          onPick={handleSearchPick}
          onOpenCodex={() => openCodex('areas')}
        />

        <CompletionModal
          open={completionOpen}
          isMobile={isMobile}
          onClose={() => setCompletionOpen(false)}
          tracker={tracker}
          visitedCount={visitedCount}
          totalRooms={data.totalRooms}
          completionPct={completionPct}
          toast={pushToast}
        />

        <CodexOverlay
          open={codex.open}
          isMobile={isMobile}
          tab={codex.tab}
          seed={codex.seed}
          nonce={codex.nonce}
          onTabChange={handleCodexTab}
          onClose={() => setCodex((prev) => ({ ...prev, open: false }))}
          tracker={tracker}
          onJumpToAreaOnMap={handleJumpToArea}
          onJumpToRoom={handleJumpToRoom}
          onLocateEnemyOnMap={locateEnemyOnMap}
          onNavigateToEnemy={handleNavigateToEnemy}
          onNavigateToItem={handleNavigateToItemByName}
        />
      </div>
    </DataProvider>
  );
}

export default App;
