import { useCallback, useEffect, useRef, useState } from 'react';
import { get, set } from 'idb-keyval';
import {
  DEFAULT_SETTINGS,
  type MapLayerToggles,
  type TrackerSettings,
  type TrackerState,
} from '../types';
import {
  EMPTY_TRACKER,
  mergeTrackerStates,
  normalizeTrackerState,
  parseBackup,
} from '../data/schemas';
import {
  bumpLocalUpdatedAt,
  fetchRemoteState,
  getSyncStatusInfo,
  isValidSyncToken,
  loadSyncMeta,
  markSynced,
  MIN_SYNC_TOKEN_LENGTH,
  pushRemoteState,
  resetSyncMetaAfterDisconnect,
  setLocalUpdatedAt,
  type RemoteSyncState,
  type SyncStatusInfo,
} from '../data/sync';

const IDB_KEY = 'sotn_ultimate_state_v2';
const LEGACY_KEY = 'sotn_ultimate_tracker_v1';
const FALLBACK_KEY = 'sotn_ultimate_state_v2_fallback';

function defaultSettings(): TrackerSettings {
  // Normal Castle is always the entry view; the other two scopes stay
  // available in the switcher but are not restored from storage.
  return { ...DEFAULT_SETTINGS, scope: 'normal' };
}

function withDefaultScope(state: TrackerState): TrackerState {
  return {
    ...state,
    settings: {
      ...state.settings,
      scope: 'normal',
      // Save rooms, warps and the hallways between areas are permanent map
      // features in the game, and Saturn zones are part of the Ultimate map —
      // none of them can be hidden.
      layers: {
        ...state.settings.layers,
        saveAndWarp: true,
        saturnHighlights: true,
        connections: true,
      },
    },
  };
}

/**
 * True when the only difference between two states is settings.syncToken.
 * Token changes run their own pull-then-push flow (see setSyncToken), so
 * the generic mutation effect must not bump/push for them.
 */
function isTokenOnlyChange(prev: TrackerState, next: TrackerState): boolean {
  if (
    prev.visitedRooms !== next.visitedRooms ||
    prev.collectedPickups !== next.collectedPickups ||
    prev.defeatedBosses !== next.defeatedBosses ||
    prev.checkedAreas !== next.checkedAreas ||
    prev.checkedItems !== next.checkedItems ||
    prev.checkedEnemies !== next.checkedEnemies
  ) {
    return false;
  }
  const a = prev.settings;
  const b = next.settings;
  return (
    a.syncToken !== b.syncToken &&
    a.luck === b.luck &&
    a.arcana === b.arcana &&
    a.balanceMode === b.balanceMode &&
    a.scope === b.scope &&
    a.layers === b.layers
  );
}

function unwrap(value: unknown): unknown {
  if (value && typeof value === 'object' && 'data' in value) {
    return (value as { data: unknown }).data;
  }
  return value;
}

async function readStored(): Promise<TrackerState> {
  // Primary: IndexedDB (crash-proof, async, no 5 MB localStorage ceiling).
  try {
    const stored = await get<TrackerState>(IDB_KEY);
    if (stored) return withDefaultScope(normalizeTrackerState(stored, defaultSettings()));
  } catch {
    /* IndexedDB blocked / private mode — fall through to localStorage */
  }

  // One-time silent migration from the v1 localStorage key.
  try {
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) {
      const migrated = withDefaultScope(
        normalizeTrackerState(unwrap(JSON.parse(legacy)), defaultSettings())
      );
      try {
        await set(IDB_KEY, migrated);
      } catch {
        /* keep the localStorage copy if IDB is unavailable */
      }
      localStorage.removeItem(LEGACY_KEY);
      return migrated;
    }
  } catch {
    /* malformed legacy payload: ignore and start clean */
  }

  // Last-resort mirror used when IndexedDB is unavailable.
  try {
    const fallback = localStorage.getItem(FALLBACK_KEY);
    if (fallback) {
      return withDefaultScope(normalizeTrackerState(unwrap(JSON.parse(fallback)), defaultSettings()));
    }
  } catch {
    /* ignore */
  }

  return withDefaultScope({ ...EMPTY_TRACKER, settings: defaultSettings() });
}

async function writeStored(state: TrackerState): Promise<void> {
  try {
    await set(IDB_KEY, state);
    return;
  } catch {
    /* fall back below */
  }
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(state));
  } catch {
    /* storage unavailable: progress lives in memory for this session */
  }
}

export function useTracker() {
  const [state, setState] = useState<TrackerState>(EMPTY_TRACKER);
  const [ready, setReady] = useState(false);
  const writeTimer = useRef<number | null>(null);
  const stateRef = useRef(state);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  // ---------------------------------------------------------------------
  // Cross-device sync (transport/bookkeeping in src/data/sync.ts).
  // Local-first: IndexedDB above stays the source of truth; sync is a
  // best-effort background pull on load, a debounced (~800 ms) push after
  // mutations, and a retry pull/push on `online` / manual "Sync now".
  // Conflict semantics: last-write-wins by updatedAt (see sync.ts).
  // ---------------------------------------------------------------------
  const [syncStatus, setSyncStatus] = useState<SyncStatusInfo>(() =>
    getSyncStatusInfo(loadSyncMeta().lastSyncAt ? 'synced' : 'idle')
  );
  const syncTimer = useRef<number | null>(null);
  const syncChainRef = useRef<Promise<void>>(Promise.resolve());
  const applyingRemoteRef = useRef(false);
  const syncInitialStartedRef = useRef(false);
  const syncPendingRef = useRef(false);
  const prevStateForSyncRef = useRef<TrackerState | null>(null);
  // Bumped on every token change/disconnect. A sync round-trip that started
  // under the old token checks this after each await and drops its result,
  // so it cannot resurrect a just-disconnected token.
  const syncGenerationRef = useRef(0);

  const applyRemoteState = useCallback((remote: RemoteSyncState, preserveToken?: string) => {
    const token = (preserveToken ?? stateRef.current.settings.syncToken ?? '').trim();
    const fallbackSettings: TrackerSettings = { ...stateRef.current.settings, syncToken: token };
    const normalized = normalizeTrackerState(remote.state, fallbackSettings);
    const next = withDefaultScope({
      ...normalized,
      settings: { ...normalized.settings, syncToken: token },
    });
    // The mutation-sync effect must treat this as a sync application, not
    // a local edit: no timestamp bump, no push-back loop.
    applyingRemoteRef.current = true;
    setLocalUpdatedAt(remote.updatedAt);
    setState(next);
  }, []);

  const performSyncNow = useCallback(
    (options?: { tokenOverride?: string; stateOverride?: TrackerState; requirePush?: boolean }) => {
      const run = async (): Promise<void> => {
        const generation = syncGenerationRef.current;
        const token = (options?.tokenOverride ?? stateRef.current.settings.syncToken ?? '').trim();
        if (!token) {
          setSyncStatus(getSyncStatusInfo('not-configured'));
          return;
        }
        if (!isValidSyncToken(token)) {
          setSyncStatus(
            getSyncStatusInfo(
              'error',
              `Sync token needs at least ${MIN_SYNC_TOKEN_LENGTH} characters.`
            )
          );
          return;
        }
        setSyncStatus(getSyncStatusInfo('syncing'));
        let requirePush = options?.requirePush ?? false;
        let stateOverride = options?.stateOverride;
        try {
          // Loop again only if a mutation landed while a round-trip was in
          // flight (its newer timestamp then needs its own push).
          for (let attempt = 0; attempt < 3; attempt += 1) {
            const remote = await fetchRemoteState(token);
            if (generation !== syncGenerationRef.current) return; // token changed mid-flight
            const metaAfterPull = loadSyncMeta();

            if (remote && remote.updatedAt > metaAfterPull.localUpdatedAt) {
              applyRemoteState(remote, token);
              markSynced(remote.updatedAt);
              syncPendingRef.current = false;
              setSyncStatus(getSyncStatusInfo('synced'));
              return;
            }

            const mustPush =
              requirePush || syncPendingRef.current || !remote ||
              (remote !== null && metaAfterPull.localUpdatedAt > remote.updatedAt);
            if (remote && !mustPush) {
              // Equal timestamps and nothing pending: already in sync.
              markSynced(remote.updatedAt);
              syncPendingRef.current = false;
              setSyncStatus(getSyncStatusInfo('synced'));
              return;
            }

            let pushUpdatedAt = loadSyncMeta().localUpdatedAt;
            if (!pushUpdatedAt || (remote !== null && pushUpdatedAt <= remote.updatedAt)) {
              pushUpdatedAt = bumpLocalUpdatedAt();
            }
            const baseState = stateOverride ?? stateRef.current;
            const stateToPush: TrackerState = {
              ...baseState,
              settings: { ...baseState.settings, syncToken: token },
            };
            requirePush = false;
            stateOverride = undefined;

            const result = await pushRemoteState(token, pushUpdatedAt, stateToPush);
            if (generation !== syncGenerationRef.current) return; // token changed mid-flight
            if (!result.ok) {
              if (result.conflict.updatedAt > loadSyncMeta().localUpdatedAt) {
                applyRemoteState(result.conflict, token);
                markSynced(result.conflict.updatedAt);
                syncPendingRef.current = false;
                setSyncStatus(getSyncStatusInfo('synced'));
                return;
              }
              // Server rejected but its blob is not newer (equal-timestamp
              // race): re-stamp and retry on the next loop iteration.
              bumpLocalUpdatedAt();
              syncPendingRef.current = true;
              continue;
            }

            markSynced(pushUpdatedAt);
            setSyncStatus(getSyncStatusInfo('synced'));
            if (loadSyncMeta().localUpdatedAt === pushUpdatedAt) {
              syncPendingRef.current = false;
              return;
            }
            syncPendingRef.current = true; // mutated during push: loop again
          }
          setSyncStatus(
            getSyncStatusInfo('error', 'Sync kept conflicting — tap "Sync now" to retry.')
          );
        } catch (err) {
          if (generation !== syncGenerationRef.current) return;
          // Offline / server down: keep the pending flag so the next
          // mutation, `online` event, or manual sync retries. Never throw
          // into the UI path.
          syncPendingRef.current = true;
          setSyncStatus(
            getSyncStatusInfo('error', err instanceof Error ? err.message : 'Sync failed.')
          );
        }
      };
      // Serialise sync operations: a token change or manual sync issued
      // while another round-trip is in flight runs right after it instead
      // of racing it with a stale token.
      const next = syncChainRef.current.then(run, run);
      syncChainRef.current = next.catch(() => undefined);
      return next;
    },
    [applyRemoteState]
  );

  const setSyncToken = useCallback(
    async (rawToken: string) => {
      const token = rawToken.trim();
      const current = (stateRef.current.settings.syncToken ?? '').trim();
      if (token === current) return;
      if (token && !isValidSyncToken(token)) {
        setSyncStatus(
          getSyncStatusInfo(
            'error',
            `Sync token needs at least ${MIN_SYNC_TOKEN_LENGTH} characters.`
          )
        );
        return;
      }
      if (syncTimer.current) window.clearTimeout(syncTimer.current);
      syncGenerationRef.current += 1;
      const stateWithToken: TrackerState = {
        ...stateRef.current,
        settings: { ...stateRef.current.settings, syncToken: token },
      };
      // Token-only diff: the mutation-sync effect skips bump/push for this,
      // so the pull below always happens before any push under the new token.
      setState(stateWithToken);
      if (!token) {
        syncPendingRef.current = false;
        resetSyncMetaAfterDisconnect();
        setSyncStatus(getSyncStatusInfo('not-configured'));
        return;
      }
      // Pull remote first (apply if newer), then push local.
      await performSyncNow({ tokenOverride: token, stateOverride: stateWithToken, requirePush: true });
    },
    [performSyncNow]
  );

  const syncNow = useCallback(() => performSyncNow(), [performSyncNow]);
  const disconnectSync = useCallback(() => setSyncToken(''), [setSyncToken]);

  useEffect(() => {
    let cancelled = false;
    void readStored().then((stored) => {
      if (!cancelled) {
        setState(stored);
        setReady(true);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    if (writeTimer.current) window.clearTimeout(writeTimer.current);
    writeTimer.current = window.setTimeout(() => {
      void writeStored(state);
    }, 120);
    return () => {
      if (writeTimer.current) window.clearTimeout(writeTimer.current);
    };
  }, [state, ready]);

  // Flush the latest state when the page is hidden or closed, so a fast
  // tab-close cannot lose the final toggle.
  useEffect(() => {
    if (!ready) return;
    const flush = () => {
      void writeStored(stateRef.current);
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [ready]);

  // On every local mutation (not the initial IndexedDB load, not a remote
  // application, not a token-only change): stamp updatedAt and schedule a
  // debounced push. localUpdatedAt is persisted synchronously, so changes
  // made offline are pushed by the load/online retry after a reload too.
  useEffect(() => {
    if (!ready) return;
    const prev = prevStateForSyncRef.current;
    prevStateForSyncRef.current = state;
    if (applyingRemoteRef.current) {
      applyingRemoteRef.current = false;
      return;
    }
    if (!prev) return; // initial load from IndexedDB
    if (isTokenOnlyChange(prev, state)) return;

    bumpLocalUpdatedAt();
    syncPendingRef.current = true;
    const token = (state.settings.syncToken ?? '').trim();
    if (!isValidSyncToken(token)) return;
    if (syncTimer.current) window.clearTimeout(syncTimer.current);
    syncTimer.current = window.setTimeout(() => {
      void performSyncNow();
    }, 800);
    return () => {
      if (syncTimer.current) window.clearTimeout(syncTimer.current);
    };
  }, [state, ready, performSyncNow]);

  // On load: if a token is configured, pull remote once (apply when newer,
  // otherwise push local -- e.g. offline changes from a previous session).
  useEffect(() => {
    if (!ready || syncInitialStartedRef.current) return;
    syncInitialStartedRef.current = true;
    const token = (stateRef.current.settings.syncToken ?? '').trim();
    if (!token) {
      setSyncStatus(getSyncStatusInfo('not-configured'));
      return;
    }
    if (!isValidSyncToken(token)) {
      setSyncStatus(
        getSyncStatusInfo(
          'error',
          `Sync token needs at least ${MIN_SYNC_TOKEN_LENGTH} characters.`
        )
      );
      return;
    }
    void performSyncNow();
  }, [ready, performSyncNow]);

  // Retry queued sync as soon as connectivity returns.
  useEffect(() => {
    if (!ready) return;
    const onOnline = () => {
      void performSyncNow();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [ready, performSyncNow]);

  const toggleRoomVisited = useCallback((roomId: string) => {
    setState((prev) => {
      const next = { ...prev.visitedRooms };
      if (next[roomId]) delete next[roomId];
      else next[roomId] = true;
      return { ...prev, visitedRooms: next };
    });
  }, []);

  const setRoomVisited = useCallback((roomId: string, visited: boolean) => {
    setState((prev) => {
      const next = { ...prev.visitedRooms };
      if (visited) next[roomId] = true;
      else delete next[roomId];
      return { ...prev, visitedRooms: next };
    });
  }, []);

  const setRoomsVisited = useCallback((roomIds: string[], visited: boolean) => {
    setState((prev) => {
      const next = { ...prev.visitedRooms };
      for (const id of roomIds) {
        if (visited) next[id] = true;
        else delete next[id];
      }
      return { ...prev, visitedRooms: next };
    });
  }, []);

  const togglePickupCollected = useCallback((roomId: string, itemId: string) => {
    const key = `${roomId}::${itemId}`;
    setState((prev) => {
      const next = { ...prev.collectedPickups };
      if (next[key]) delete next[key];
      else next[key] = true;
      return { ...prev, collectedPickups: next };
    });
  }, []);

  const toggleBossDefeated = useCallback((bossKey: string) => {
    setState((prev) => {
      const next = { ...prev.defeatedBosses };
      if (next[bossKey]) delete next[bossKey];
      else next[bossKey] = true;
      return { ...prev, defeatedBosses: next };
    });
  }, []);

  const toggleAreaChecked = useCallback((areaId: string) => {
    setState((prev) => {
      const next = { ...prev.checkedAreas };
      if (next[areaId]) delete next[areaId];
      else next[areaId] = true;
      return { ...prev, checkedAreas: next };
    });
  }, []);

  const toggleItemChecked = useCallback((itemId: string) => {
    setState((prev) => {
      const next = { ...prev.checkedItems };
      if (next[itemId]) delete next[itemId];
      else next[itemId] = true;
      return { ...prev, checkedItems: next };
    });
  }, []);

  const toggleEnemyChecked = useCallback((enemyId: string) => {
    setState((prev) => {
      const next = { ...prev.checkedEnemies };
      if (next[enemyId]) delete next[enemyId];
      else next[enemyId] = true;
      return { ...prev, checkedEnemies: next };
    });
  }, []);

  const updateSettings = useCallback((patch: Partial<TrackerSettings>) => {
    setState((prev) => ({
      ...prev,
      settings: { ...prev.settings, ...patch },
    }));
  }, []);

  const toggleLayer = useCallback((key: keyof MapLayerToggles) => {
    setState((prev) => ({
      ...prev,
      settings: {
        ...prev.settings,
        layers: {
          ...prev.settings.layers,
          [key]: !prev.settings.layers[key],
        },
      },
    }));
  }, []);

  const exportJson = useCallback(() => {
    // Strip the sync token from backup files: a shared backup must not leak
    // the credential, and importing one must not change this device's token
    // (parseBackup restores it from the current settings).
    const exportedState: TrackerState = {
      ...state,
      settings: { ...state.settings, syncToken: '' },
    };
    return JSON.stringify(
      {
        version: 'sotn-ultimate-211.8-v2',
        exportedAt: new Date().toISOString(),
        data: exportedState,
      },
      null,
      2
    );
  }, [state]);

  const importJson = useCallback(
    (rawText: string): { ok: boolean; message: string } => {
      let parsed: unknown;
      try {
        parsed = JSON.parse(rawText) as unknown;
      } catch {
        return {
          ok: false,
          message: 'Invalid backup file — the text is not valid JSON.',
        };
      }

      try {
        const imported = parseBackup(parsed, state.settings);
        setState((prev) => mergeTrackerStates(prev, imported));
        const roomCount = Object.keys(imported.visitedRooms).length;
        return {
          ok: true,
          message: `Backup validated and merged (${roomCount} visited rooms).`,
        };
      } catch (err) {
        return {
          ok: false,
          message: err instanceof Error ? err.message : 'Invalid backup file.',
        };
      }
    },
    [state.settings]
  );

  const resetAll = useCallback(() => {
    setState((prev) => ({ ...EMPTY_TRACKER, settings: prev.settings }));
  }, []);

  return {
    state,
    ready,
    toggleRoomVisited,
    setRoomVisited,
    setRoomsVisited,
    togglePickupCollected,
    toggleBossDefeated,
    toggleAreaChecked,
    toggleItemChecked,
    toggleEnemyChecked,
    updateSettings,
    toggleLayer,
    exportJson,
    importJson,
    resetAll,
    syncStatus,
    syncNow,
    setSyncToken,
    disconnectSync,
  };
}

export type TrackerApi = ReturnType<typeof useTracker>;
