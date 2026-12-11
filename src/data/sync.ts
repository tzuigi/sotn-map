import type { TrackerState } from '../types';

/**
 * Cross-device sync transport + bookkeeping (no React here; useTracker
 * orchestrates when to pull/push and applies remote states).
 *
 * Protocol (see sync/sync_server.py): GET/PUT /api/state with the user's
 * secret in the X-Sync-Token header. Body/response shape is
 * `{ revision, updatedAt, state }`; revision === updatedAt (ms epoch of the
 * last local mutation).
 *
 * Conflict semantics: last-write-wins by `updatedAt`. Whichever device
 * mutated its state most recently wins wholesale; the losing device applies
 * the remote blob on its next pull (or on a 409 from a push).
 *
 * Local-first: this module never blocks the UI and every network call is
 * best-effort with a timeout. Callers keep working offline against
 * IndexedDB and retry on the next mutation / `online` event / manual sync.
 *
 * Persistence choice: sync bookkeeping lives OUTSIDE the synced
 * TrackerState, in one localStorage key (`sotn_sync_meta_v1`):
 *   - localUpdatedAt       ms epoch of the last local mutation (bumped on
 *                          every mutation; also the push revision)
 *   - lastRemoteUpdatedAt  updatedAt of the newest remote blob seen
 *   - lastSyncAt           ms epoch of the last successful pull/push
 * Keeping these out of the synced blob avoids timestamp feedback loops:
 * applying a remote state must not look like a fresh local edit. The token
 * itself lives in settings.syncToken (part of the synced state), so it is
 * persisted in IndexedDB like the rest of the settings.
 */

export const MIN_SYNC_TOKEN_LENGTH = 8;
export const MAX_SYNC_TOKEN_LENGTH = 512;
const META_KEY = 'sotn_sync_meta_v1';
const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Sync endpoint. Same-origin `/api/state` in production (Nginx reverse-
 * proxies it to the sync container); override with VITE_SYNC_URL for a
 * directly reachable server, e.g. http://127.0.0.1:8791/state.
 */
const envUrl = (import.meta.env.VITE_SYNC_URL as string | undefined) ?? '';
export const SYNC_ENDPOINT = envUrl.trim().replace(/\/+$/, '') || '/api/state';

export interface SyncMeta {
  localUpdatedAt: number;
  lastRemoteUpdatedAt: number;
  lastSyncAt: number;
}

export type SyncStatusKind = 'not-configured' | 'idle' | 'syncing' | 'synced' | 'error';

export interface SyncStatusInfo {
  kind: SyncStatusKind;
  localUpdatedAt: number;
  lastRemoteUpdatedAt: number;
  lastSyncAt: number;
  /** User-facing message when kind === 'error'. */
  error: string | null;
}

export interface RemoteSyncState {
  revision: number;
  updatedAt: number;
  /** Raw payload; the caller validates it with normalizeTrackerState. */
  state: unknown;
}

export type PushResult =
  | { ok: true; remote: RemoteSyncState }
  | { ok: false; conflict: RemoteSyncState };

const EMPTY_META: SyncMeta = { localUpdatedAt: 0, lastRemoteUpdatedAt: 0, lastSyncAt: 0 };

export function loadSyncMeta(): SyncMeta {
  try {
    const raw = localStorage.getItem(META_KEY);
    if (!raw) return { ...EMPTY_META };
    const parsed = JSON.parse(raw) as Partial<SyncMeta>;
    const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : 0);
    return {
      localUpdatedAt: num(parsed.localUpdatedAt),
      lastRemoteUpdatedAt: num(parsed.lastRemoteUpdatedAt),
      lastSyncAt: num(parsed.lastSyncAt),
    };
  } catch {
    return { ...EMPTY_META };
  }
}

export function saveSyncMeta(patch: Partial<SyncMeta>): SyncMeta {
  const next = { ...loadSyncMeta(), ...patch };
  try {
    localStorage.setItem(META_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable: meta lives in memory via loadSyncMeta fallbacks */
  }
  return next;
}

/**
 * Stamp a local mutation. Monotonic even within the same millisecond (and
 * across a backwards clock step) so rapid toggles always win ordering.
 */
export function bumpLocalUpdatedAt(): number {
  const now = Date.now();
  const next = Math.max(now, loadSyncMeta().localUpdatedAt + 1);
  saveSyncMeta({ localUpdatedAt: next });
  return next;
}

export function setLocalUpdatedAt(updatedAt: number): void {
  saveSyncMeta({ localUpdatedAt: updatedAt });
}

/** Record a successful pull/push against `updatedAt`. */
export function markSynced(updatedAt: number): SyncMeta {
  const meta = loadSyncMeta();
  return saveSyncMeta({
    lastSyncAt: Date.now(),
    lastRemoteUpdatedAt: Math.max(meta.lastRemoteUpdatedAt, updatedAt),
  });
}

/** Disconnect: forget sync history but keep localUpdatedAt for reconnects. */
export function resetSyncMetaAfterDisconnect(): SyncMeta {
  return saveSyncMeta({ lastSyncAt: 0, lastRemoteUpdatedAt: 0 });
}

export function getSyncStatusInfo(kind: SyncStatusKind, error: string | null = null): SyncStatusInfo {
  const meta = loadSyncMeta();
  return { kind, error, ...meta };
}

export function isValidSyncToken(token: string): boolean {
  const trimmed = token.trim();
  return trimmed.length >= MIN_SYNC_TOKEN_LENGTH && trimmed.length <= MAX_SYNC_TOKEN_LENGTH;
}

export function formatSyncTime(epochMs: number): string {
  if (!epochMs) return '';
  return new Date(epochMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

/** One-line status used by both the settings UI and the TopBar indicator. */
export function formatSyncStatusLabel(info: SyncStatusInfo): string {
  switch (info.kind) {
    case 'not-configured':
      return 'Not configured';
    case 'syncing':
      return 'Syncing…';
    case 'synced':
      return info.lastSyncAt ? `Synced ${formatSyncTime(info.lastSyncAt)}` : 'Synced';
    case 'error':
      return `Error: ${info.error ?? 'Sync failed'}`;
    case 'idle':
      return 'Token saved — not synced yet';
  }
}

// ---------------------------------------------------------------------------
// Transport
// ---------------------------------------------------------------------------

class SyncRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SyncRequestError';
  }
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch {
    // Offline, DNS, CORS, timeout: all the same to the user -- best-effort.
    throw new SyncRequestError('Network unavailable — will retry when back online.');
  } finally {
    window.clearTimeout(timer);
  }
}

function parseRemote(payload: unknown): RemoteSyncState {
  if (!payload || typeof payload !== 'object') {
    throw new SyncRequestError('Sync server returned an invalid response.');
  }
  const record = payload as Record<string, unknown>;
  const updatedAt =
    typeof record.updatedAt === 'number'
      ? record.updatedAt
      : typeof record.revision === 'number'
        ? record.revision
        : NaN;
  const revision = typeof record.revision === 'number' ? record.revision : updatedAt;
  if (!Number.isFinite(updatedAt) || !('state' in record)) {
    throw new SyncRequestError('Sync server returned an invalid response.');
  }
  return { revision, updatedAt, state: record.state };
}

async function readJson(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    throw new SyncRequestError('Sync server returned an invalid response.');
  }
}

function statusError(status: number): SyncRequestError {
  if (status === 401) {
    return new SyncRequestError(`Sync token rejected (needs ${MIN_SYNC_TOKEN_LENGTH}+ characters).`);
  }
  return new SyncRequestError(`Sync server responded ${status}.`);
}

/** GET remote state. Returns null on 404 (nothing stored for this token). */
export async function fetchRemoteState(token: string): Promise<RemoteSyncState | null> {
  const response = await fetchWithTimeout(SYNC_ENDPOINT, {
    method: 'GET',
    headers: { 'X-Sync-Token': token, Accept: 'application/json' },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw statusError(response.status);
  return parseRemote(await readJson(response));
}

/**
 * PUT local state at `updatedAt`. On 409 the server returns its current
 * (newer) blob as `conflict`; the caller decides by comparing timestamps.
 */
export async function pushRemoteState(
  token: string,
  updatedAt: number,
  state: TrackerState
): Promise<PushResult> {
  // The token travels in the header only: blank it in the outbound blob so
  // the secret is not persisted inside the server-side state file. The
  // receiving client re-applies its own token when applying a remote state.
  const outboundState: TrackerState = {
    ...state,
    settings: { ...state.settings, syncToken: '' },
  };
  const response = await fetchWithTimeout(SYNC_ENDPOINT, {
    method: 'PUT',
    headers: {
      'X-Sync-Token': token,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({ revision: updatedAt, updatedAt, state: outboundState }),
  });
  if (response.status === 409) {
    let conflict: RemoteSyncState;
    try {
      conflict = parseRemote(await readJson(response));
    } catch {
      const fetched = await fetchRemoteState(token);
      if (!fetched) throw new SyncRequestError('Sync conflict could not be resolved.');
      conflict = fetched;
    }
    return { ok: false, conflict };
  }
  if (!response.ok) throw statusError(response.status);
  try {
    return { ok: true, remote: parseRemote(await readJson(response)) };
  } catch {
    // Stored fine but the ack body was unreadable: report what we sent.
    return { ok: true, remote: { revision: updatedAt, updatedAt, state: outboundState } };
  }
}
