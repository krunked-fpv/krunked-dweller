/**
 * Krunked Dweller — Resilient LocalStorage Save & Settings Manager
 *
 * Persists SaveSlotData under `krunked_dweller_save_v1` and PersistedSettings
 * under `krunked_dweller_settings_v1` with schema validation and full
 * corruption recovery (never throws on malformed JSON or restricted storage).
 */

import {
  DEFAULT_ASSIST_SETTINGS,
  DEFAULT_AUDIO_SETTINGS,
  DEFAULT_KEY_BINDINGS,
  DEFAULT_RENDER_SETTINGS,
  SAVE_STORAGE_KEY,
  SETTINGS_STORAGE_KEY,
  type AssetMode,
  type CameraZoom,
  type Difficulty,
  type HealingMode,
  type KeyBindings,
  type PersistedSettings,
  type SaveSlotData,
  type TargetFps,
} from '../contracts/index.ts';

export const CURRENT_SAVE_SCHEMA = 1;
export const CURRENT_SETTINGS_SCHEMA = 1;

function getStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // Storage disabled or sandboxed
  }
  return null;
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return fallback;
  return Math.max(min, Math.min(max, v));
}

function isDifficulty(v: unknown): v is Difficulty {
  return v === 'EASY' || v === 'NORMAL' || v === 'HARD';
}

function isTargetFps(v: unknown): v is TargetFps {
  return v === 30 || v === 60 || v === 120;
}

function isCameraZoom(v: unknown): v is CameraZoom {
  return v === 0.85 || v === 1.0 || v === 1.15;
}

function isAssetMode(v: unknown): v is AssetMode {
  return v === 'BUILTIN' || v === 'CUSTOM_PACK';
}

function isHealingMode(v: unknown): v is HealingMode {
  return v === 'DEFAULT' || v === 'HOLD_TO_HEAL';
}

export function createDefaultSettings(): PersistedSettings {
  return {
    schemaVersion: CURRENT_SETTINGS_SCHEMA,
    render: { ...DEFAULT_RENDER_SETTINGS },
    audio: { ...DEFAULT_AUDIO_SETTINGS },
    assist: { ...DEFAULT_ASSIST_SETTINGS },
    keyBindings: {
      left: [...DEFAULT_KEY_BINDINGS.left],
      right: [...DEFAULT_KEY_BINDINGS.right],
      up: [...DEFAULT_KEY_BINDINGS.up],
      down: [...DEFAULT_KEY_BINDINGS.down],
      jump: [...DEFAULT_KEY_BINDINGS.jump],
      attack: [...DEFAULT_KEY_BINDINGS.attack],
      slide: [...DEFAULT_KEY_BINDINGS.slide],
      slingshot: [...DEFAULT_KEY_BINDINGS.slingshot],
      special: [...DEFAULT_KEY_BINDINGS.special],
      heal: [...DEFAULT_KEY_BINDINGS.heal],
      interact: [...DEFAULT_KEY_BINDINGS.interact],
      map: [...DEFAULT_KEY_BINDINGS.map],
      pause: [...DEFAULT_KEY_BINDINGS.pause],
    },
  };
}

function sanitizeKeyBindings(raw: unknown): KeyBindings {
  const defaults = createDefaultSettings().keyBindings;
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Record<string, unknown>;
  const keys = Object.keys(defaults) as Array<keyof KeyBindings>;
  for (const key of keys) {
    const val = obj[key];
    if (Array.isArray(val)) {
      const cleaned = val.filter((c): c is string => typeof c === 'string' && c.length > 0);
      if (cleaned.length > 0) {
        defaults[key] = cleaned;
      }
    }
  }
  return defaults;
}

export function validateSettings(raw: unknown): PersistedSettings {
  const base = createDefaultSettings();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  if (obj.render && typeof obj.render === 'object') {
    const r = obj.render as Record<string, unknown>;
    base.render = {
      targetFps: isTargetFps(r.targetFps) ? r.targetFps : DEFAULT_RENDER_SETTINGS.targetFps,
      classicSnap60: typeof r.classicSnap60 === 'boolean' ? r.classicSnap60 : DEFAULT_RENDER_SETTINGS.classicSnap60,
      assetMode: isAssetMode(r.assetMode) ? r.assetMode : DEFAULT_RENDER_SETTINGS.assetMode,
    };
  }

  if (obj.audio && typeof obj.audio === 'object') {
    const a = obj.audio as Record<string, unknown>;
    base.audio = {
      master: clampNum(a.master, 0, 1, DEFAULT_AUDIO_SETTINGS.master),
      sfx: clampNum(a.sfx, 0, 1, DEFAULT_AUDIO_SETTINGS.sfx),
      music: clampNum(a.music, 0, 1, DEFAULT_AUDIO_SETTINGS.music),
      ambient: clampNum(a.ambient, 0, 1, DEFAULT_AUDIO_SETTINGS.ambient),
      voices: clampNum(a.voices, 0, 1, DEFAULT_AUDIO_SETTINGS.voices),
      muted: typeof a.muted === 'boolean' ? a.muted : DEFAULT_AUDIO_SETTINGS.muted,
    };
  }

  if (obj.assist && typeof obj.assist === 'object') {
    const s = obj.assist as Record<string, unknown>;
    base.assist = {
      attackMultiplier: clampNum(s.attackMultiplier, 0.75, 2.0, DEFAULT_ASSIST_SETTINGS.attackMultiplier),
      damageReceivedMultiplier: clampNum(
        s.damageReceivedMultiplier,
        0.25,
        1.5,
        DEFAULT_ASSIST_SETTINGS.damageReceivedMultiplier,
      ),
      extraMaxHealth: typeof s.extraMaxHealth === 'boolean' ? s.extraMaxHealth : DEFAULT_ASSIST_SETTINGS.extraMaxHealth,
      healingMode: isHealingMode(s.healingMode) ? s.healingMode : DEFAULT_ASSIST_SETTINGS.healingMode,
      photosensitiveMode:
        typeof s.photosensitiveMode === 'boolean' ? s.photosensitiveMode : DEFAULT_ASSIST_SETTINGS.photosensitiveMode,
      screenShake: clampNum(s.screenShake, 0, 1, DEFAULT_ASSIST_SETTINGS.screenShake),
      cameraZoom: isCameraZoom(s.cameraZoom) ? s.cameraZoom : DEFAULT_ASSIST_SETTINGS.cameraZoom,
      showMinimap: typeof s.showMinimap === 'boolean' ? s.showMinimap : DEFAULT_ASSIST_SETTINGS.showMinimap,
      speedrunMode: typeof s.speedrunMode === 'boolean' ? s.speedrunMode : DEFAULT_ASSIST_SETTINGS.speedrunMode,
    };
  }

  base.keyBindings = sanitizeKeyBindings(obj.keyBindings);
  return base;
}

export function isValidSaveSlotData(raw: unknown): raw is SaveSlotData {
  if (!raw || typeof raw !== 'object') return false;
  const s = raw as Record<string, unknown>;
  if (typeof s.schemaVersion !== 'number') return false;
  if (!isDifficulty(s.difficulty)) return false;
  if (typeof s.roomId !== 'string' || s.roomId.length === 0) return false;
  if (!s.player || typeof s.player !== 'object') return false;
  if (!s.progression || typeof s.progression !== 'object') return false;

  const p = s.player as Record<string, unknown>;
  if (typeof p.hp !== 'number' || typeof p.maxHp !== 'number') return false;
  if (!p.abilities || typeof p.abilities !== 'object') return false;
  if (!p.ownedTrinkets || typeof p.ownedTrinkets !== 'object') return false;
  if (!Array.isArray(p.equippedTrinkets)) return false;

  const prog = s.progression as Record<string, unknown>;
  if (!Array.isArray(prog.visitedRooms) || !Array.isArray(prog.activatedSaveTents)) return false;
  if (!Array.isArray(prog.defeatedBosses) || !Array.isArray(prog.collectedPickups)) return false;

  return true;
}

export class SaveManager {
  public loadSettings(): PersistedSettings {
    const store = getStorage();
    if (!store) return createDefaultSettings();
    try {
      const raw = store.getItem(SETTINGS_STORAGE_KEY);
      if (!raw) return createDefaultSettings();
      const parsed: unknown = JSON.parse(raw);
      return validateSettings(parsed);
    } catch {
      return createDefaultSettings();
    }
  }

  public writeSettings(settings: PersistedSettings): boolean {
    const store = getStorage();
    if (!store) return false;
    try {
      const sanitized = validateSettings(settings);
      store.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(sanitized));
      return true;
    } catch {
      return false;
    }
  }

  public loadSave(): SaveSlotData | null {
    const store = getStorage();
    if (!store) return null;
    try {
      const raw = store.getItem(SAVE_STORAGE_KEY);
      if (!raw) return null;
      const parsed: unknown = JSON.parse(raw);
      if (!isValidSaveSlotData(parsed)) {
        return null;
      }
      return parsed;
    } catch {
      return null;
    }
  }

  public hasSave(): boolean {
    return this.loadSave() !== null;
  }

  public writeSave(data: SaveSlotData): boolean {
    const store = getStorage();
    if (!store) return false;
    try {
      if (!isValidSaveSlotData(data)) return false;
      store.setItem(SAVE_STORAGE_KEY, JSON.stringify(data));
      return true;
    } catch {
      return false;
    }
  }

  public deleteSave(): void {
    const store = getStorage();
    if (!store) return;
    try {
      store.removeItem(SAVE_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}
