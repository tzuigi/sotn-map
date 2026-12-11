import { z } from 'zod';
import {
  DEFAULT_SETTINGS,
  type TrackerSettings,
  type TrackerState,
} from '../types';

const boolRecord = z.record(z.string(), z.boolean());

const mapLayerSchema = z
  .object({
    saveAndWarp: z.boolean(),
    connections: z.boolean(),
    secrets: z.boolean(),
    enhancements: z.boolean(),
    relics: z.boolean(),
    gearAndItems: z.boolean(),
    enemiesAndBosses: z.boolean(),
    saturnHighlights: z.boolean(),
    completionOverlay: z.boolean(),
  })
  .strict();

export const trackerSettingsSchema = z
  .object({
    luck: z.number().int().min(-10).max(255),
    arcana: z.number().int().min(0).max(2),
    balanceMode: z.enum(['saturn', 'ps1']),
    scope: z.enum(['both', 'normal', 'inverted']),
    layers: mapLayerSchema,
    // Optional on input so pre-sync stored states/backups still validate;
    // normalizeTrackerState fills it from the fallback settings instead of ''.
    syncToken: z.string().max(512).optional().default(''),
  })
  .strict();

/** v2 tracker shape: the six progress maps plus persisted settings. */
export const trackerStateSchema = z
  .object({
    visitedRooms: boolRecord,
    collectedPickups: boolRecord,
    defeatedBosses: boolRecord,
    checkedAreas: boolRecord,
    checkedItems: boolRecord,
    checkedEnemies: boolRecord,
    settings: trackerSettingsSchema,
  })
  .strict();

/** v1 shape (localStorage era) — no settings field. */
const legacyTrackerStateSchema = z
  .object({
    visitedRooms: boolRecord,
    collectedPickups: boolRecord,
    defeatedBosses: boolRecord,
    checkedAreas: boolRecord,
    checkedItems: boolRecord,
    checkedEnemies: boolRecord,
  })
  .strict();

export const EMPTY_TRACKER: TrackerState = {
  visitedRooms: {},
  collectedPickups: {},
  defeatedBosses: {},
  checkedAreas: {},
  checkedItems: {},
  checkedEnemies: {},
  settings: DEFAULT_SETTINGS,
};

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Older stored states have no syncToken. Fill it from the fallback settings
 * (the token already configured on this device) instead of defaulting to '',
 * so loading such a state never silently disconnects sync.
 */
function withFallbackSyncToken(raw: unknown, fallbackSettings: TrackerSettings): unknown {
  if (!isRecord(raw) || !isRecord(raw.settings)) return raw;
  if (typeof raw.settings.syncToken === 'string') return raw;
  return {
    ...raw,
    settings: { ...raw.settings, syncToken: fallbackSettings.syncToken ?? '' },
  };
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map((issue) => {
      const path = issue.path.length ? issue.path.join('.') : 'root';
      return `${path}: ${issue.message}`;
    })
    .join('; ');
}

/**
 * Validate a user-supplied backup before it can touch live state.
 * Accepts both the v1 raw state and the wrapped `{ version, exportedAt, data }`
 * export produced by the app. Unknown keys are rejected by the strict schema.
 */
export function parseBackup(raw: unknown, fallbackSettings: TrackerSettings): TrackerState {
  if (!isRecord(raw)) {
    throw new BackupValidationError('Backup must be a JSON object.');
  }

  const payload = 'data' in raw ? raw.data : raw;

  const v2 = trackerStateSchema.safeParse(payload);
  if (v2.success) {
    // A backup file is a transfer artifact, not a credential: never let it
    // replace this device's sync token (exports strip it too; see useTracker).
    return {
      ...v2.data,
      settings: { ...v2.data.settings, syncToken: fallbackSettings.syncToken ?? '' },
    };
  }

  const v1 = legacyTrackerStateSchema.safeParse(payload);
  if (v1.success) {
    return { ...v1.data, settings: fallbackSettings };
  }

  throw new BackupValidationError(
    `Invalid backup file — ${formatIssues(v2.error)}`
  );
}

/** Normalize whatever is in IndexedDB/localStorage into a valid state. */
export function normalizeTrackerState(
  raw: unknown,
  fallbackSettings: TrackerSettings = DEFAULT_SETTINGS
): TrackerState {
  const v2 = trackerStateSchema.safeParse(withFallbackSyncToken(raw, fallbackSettings));
  if (v2.success) return v2.data;

  const v1 = legacyTrackerStateSchema.safeParse(raw);
  if (v1.success) return { ...v1.data, settings: fallbackSettings };

  return { ...EMPTY_TRACKER, settings: fallbackSettings };
}

/** Merge imported progress into existing progress without dropping local data. */
export function mergeTrackerStates(
  current: TrackerState,
  imported: TrackerState
): TrackerState {
  return {
    visitedRooms: { ...current.visitedRooms, ...imported.visitedRooms },
    collectedPickups: { ...current.collectedPickups, ...imported.collectedPickups },
    defeatedBosses: { ...current.defeatedBosses, ...imported.defeatedBosses },
    checkedAreas: { ...current.checkedAreas, ...imported.checkedAreas },
    checkedItems: { ...current.checkedItems, ...imported.checkedItems },
    checkedEnemies: { ...current.checkedEnemies, ...imported.checkedEnemies },
    settings: imported.settings,
  };
}
