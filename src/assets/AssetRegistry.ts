/**
 * Krunked Dweller — Dual-Mode Asset Registry
 *
 * Manages Built-In procedural/pre-baked atlases alongside optional local
 * Custom Pack assets (loaded via Vite dev middleware or folder picker + IndexedDB).
 *
 * Guarantees zero-crash instant fallback to Built-In whenever any custom texture,
 * sprite frame, or audio key is missing or still decoding. Pure Node/browser safe.
 */

import type {
  AssetMode,
  CustomPackManifest,
  CustomPackSpriteEntry,
} from '../contracts/index.ts';

export type AudioCategory = 'sfx' | 'music' | 'ambient';

export type AssetTexture =
  | HTMLImageElement
  | HTMLCanvasElement
  | ImageBitmap
  | OffscreenCanvas
  | { width: number; height: number };

export interface ResolvedSpriteAsset {
  source: AssetMode;
  texture: AssetTexture;
  rect?: { x: number; y: number; w: number; h: number };
  sprite?: CustomPackSpriteEntry;
}

export interface CustomPackSource {
  manifest: CustomPackManifest;
  /** Base URL for HTTP-backed packs (e.g. '/custom-pack' in local Vite dev). */
  baseUrl?: string;
  /** Normalized relative path -> Blob map for folder-picker / IndexedDB packs. */
  blobs?: Map<string, Blob>;
  /** Optional origin label for UI diagnostics ('dev-server' | 'folder' | 'indexeddb'). */
  origin?: 'dev-server' | 'folder' | 'indexeddb';
}

export type AssetRegistryListener = (snapshot: {
  mode: AssetMode;
  effectiveMode: AssetMode;
  customPackAvailable: boolean;
}) => void;

function normalizeRelPath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

export class AssetRegistry {
  private mode: AssetMode = 'BUILTIN';
  private customPack: CustomPackSource | null = null;

  private readonly builtinTextures = new Map<string, AssetTexture>();
  private readonly builtinAudioUrls: Record<AudioCategory, Map<string, string>> =
    {
      sfx: new Map<string, string>(),
      music: new Map<string, string>(),
      ambient: new Map<string, string>(),
    };

  private readonly customTextures = new Map<string, AssetTexture>();
  private readonly pendingSheetLoads = new Map<
    string,
    Promise<AssetTexture | null>
  >();
  private readonly objectUrls = new Map<string, string>();

  private readonly spriteAliases = new Map<string, string>();
  private readonly audioAliases: Record<AudioCategory, Map<string, string>> = {
    sfx: new Map<string, string>(),
    music: new Map<string, string>(),
    ambient: new Map<string, string>(),
  };

  private readonly listeners = new Set<AssetRegistryListener>();

  // --------------------------------------------------------------------------
  // Built-In Registration
  // --------------------------------------------------------------------------

  registerBuiltinTexture(key: string, texture: AssetTexture): void {
    this.builtinTextures.set(key, texture);
  }

  registerBuiltinTextures(entries: Record<string, AssetTexture>): void {
    for (const [key, tex] of Object.entries(entries)) {
      this.builtinTextures.set(key, tex);
    }
  }

  registerBuiltinAudioUrl(
    category: AudioCategory,
    key: string,
    url: string,
  ): void {
    this.builtinAudioUrls[category].set(key, url);
  }

  /**
   * Maps a logical game key (e.g. 'player', 'boss_briar_warden') to a retail
   * custom-pack sprite or sheet key so `getTextureForKey` / `getSpriteForKey`
   * seamlessly resolves custom assets when `CUSTOM_PACK` mode is active.
   */
  registerSpriteAlias(logicalKey: string, customSpriteOrSheetKey: string): void {
    this.spriteAliases.set(logicalKey, customSpriteOrSheetKey);
  }

  registerAudioAlias(
    category: AudioCategory,
    logicalKey: string,
    customAudioKey: string,
  ): void {
    this.audioAliases[category].set(logicalKey, customAudioKey);
  }

  // --------------------------------------------------------------------------
  // Mode & Custom Pack Lifecycle
  // --------------------------------------------------------------------------

  isCustomPackAvailable(): boolean {
    return this.customPack !== null;
  }

  getAssetMode(): AssetMode {
    return this.mode;
  }

  getEffectiveAssetMode(): AssetMode {
    return this.mode === 'CUSTOM_PACK' && this.customPack !== null
      ? 'CUSTOM_PACK'
      : 'BUILTIN';
  }

  setAssetMode(mode: AssetMode): AssetMode {
    if (mode === 'CUSTOM_PACK' && !this.isCustomPackAvailable()) {
      this.mode = 'BUILTIN';
    } else {
      this.mode = mode;
    }
    this.emitChange();
    return this.mode;
  }

  getCustomPackManifest(): CustomPackManifest | null {
    return this.customPack?.manifest ?? null;
  }

  getCustomPackOrigin(): CustomPackSource['origin'] | null {
    return this.customPack?.origin ?? null;
  }

  setCustomPack(source: CustomPackSource): void {
    this.revokeCustomObjectUrls();
    this.customTextures.clear();
    this.pendingSheetLoads.clear();

    const normalizedBlobs = source.blobs ? new Map<string, Blob>() : undefined;
    if (source.blobs && normalizedBlobs) {
      for (const [k, blob] of source.blobs.entries()) {
        normalizedBlobs.set(normalizeRelPath(k), blob);
      }
    }

    this.customPack = {
      manifest: source.manifest,
      baseUrl: source.baseUrl
        ? source.baseUrl.replace(/\/+$/, '')
        : undefined,
      blobs: normalizedBlobs,
      origin: source.origin,
    };

    this.emitChange();
  }

  /**
   * Registers an already-decoded custom texture under a sheet ID or key
   * (useful for preloading pipelines and deterministic unit tests).
   */
  registerCustomTexture(key: string, texture: AssetTexture): void {
    this.customTextures.set(key, texture);
  }

  clearCustomPack(): void {
    this.revokeCustomObjectUrls();
    this.customTextures.clear();
    this.pendingSheetLoads.clear();
    this.customPack = null;
    if (this.mode === 'CUSTOM_PACK') {
      this.mode = 'BUILTIN';
    }
    this.emitChange();
  }

  onChange(listener: AssetRegistryListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  // --------------------------------------------------------------------------
  // Texture & Sprite Lookups (Zero-Crash Instant Fallback to Built-In)
  // --------------------------------------------------------------------------

  getTextureForKey(key: string): AssetTexture | null {
    try {
      if (this.mode === 'CUSTOM_PACK' && this.customPack) {
        const resolved = this.resolveCustomTextureSync(key);
        if (resolved) {
          return resolved;
        }
      }
    } catch {
      // Never throw on malformed custom pack entry; fall back to Built-In.
    }
    return this.builtinTextures.get(key) ?? null;
  }

  getSpriteForKey(key: string, frameIndex = 0): ResolvedSpriteAsset | null {
    try {
      if (this.mode === 'CUSTOM_PACK' && this.customPack) {
        const customKey = this.spriteAliases.get(key) ?? key;
        const sprite = this.customPack.manifest.sprites[customKey];
        if (sprite && sprite.frames.length > 0) {
          const idx = ((Math.floor(frameIndex) % sprite.frames.length) + sprite.frames.length) % sprite.frames.length;
          const frame = sprite.frames[idx];
          const sheetKey = String(frame.sheetId);
          const tex = this.getOrTriggerCustomSheet(sheetKey);
          if (tex) {
            return {
              source: 'CUSTOM_PACK',
              texture: tex,
              rect: { x: frame.x, y: frame.y, w: frame.w, h: frame.h },
              sprite,
            };
          }
        }
        const directTex = this.resolveCustomTextureSync(key);
        if (directTex) {
          return {
            source: 'CUSTOM_PACK',
            texture: directTex,
          };
        }
      }
    } catch {
      // Fall back cleanly to Built-In.
    }

    const builtin = this.builtinTextures.get(key);
    if (!builtin) return null;
    return {
      source: 'BUILTIN',
      texture: builtin,
    };
  }

  /**
   * Explicitly loads and decodes a custom texture sheet by sheetId (e.g. '1')
   * or sprite name. Resolves to null cleanly if unavailable or running headless.
   */
  async loadCustomTexture(sheetOrSpriteKey: string): Promise<AssetTexture | null> {
    if (!this.customPack) return null;

    const aliased = this.spriteAliases.get(sheetOrSpriteKey) ?? sheetOrSpriteKey;
    let sheetId = aliased;

    const sprite = this.customPack.manifest.sprites[aliased];
    if (sprite && sprite.frames.length > 0) {
      sheetId = String(sprite.frames[0].sheetId);
    }

    const cached =
      this.customTextures.get(sheetId) ?? this.customTextures.get(aliased);
    if (cached) return cached;

    const relPath = this.customPack.manifest.textures[sheetId];
    if (!relPath) return null;

    const existingPromise = this.pendingSheetLoads.get(sheetId);
    if (existingPromise) return existingPromise;

    const promise = this.decodeCustomImage(relPath)
      .then((tex) => {
        if (tex) {
          this.customTextures.set(sheetId, tex);
        }
        return tex;
      })
      .catch(() => null)
      .finally(() => {
        this.pendingSheetLoads.delete(sheetId);
      });

    this.pendingSheetLoads.set(sheetId, promise);
    return promise;
  }

  async preloadCustomSheets(sheetIds: string[]): Promise<void> {
    if (!this.customPack) return;
    await Promise.all(sheetIds.map((id) => this.loadCustomTexture(id)));
  }

  // --------------------------------------------------------------------------
  // Audio URL Lookups (Zero-Crash Instant Fallback to Built-In)
  // --------------------------------------------------------------------------

  getAudioUrlForKey(category: AudioCategory, key: string): string | null {
    try {
      if (this.mode === 'CUSTOM_PACK' && this.customPack) {
        const audioBucket = this.customPack.manifest.audio?.[category];
        if (audioBucket) {
          const aliased = this.audioAliases[category].get(key) ?? key;
          const stripped = aliased.replace(/\.wav$/i, '');
          const relPath =
            audioBucket[aliased] ?? audioBucket[key] ?? audioBucket[stripped];
          if (relPath) {
            const url = this.resolveCustomAssetUrl(relPath);
            if (url) return url;
          }
        }
      }
    } catch {
      // Never crash on audio lookup; fall back cleanly.
    }
    return this.builtinAudioUrls[category].get(key) ?? null;
  }

  // --------------------------------------------------------------------------
  // Internal Helpers
  // --------------------------------------------------------------------------

  private resolveCustomTextureSync(key: string): AssetTexture | null {
    if (!this.customPack) return null;

    const direct = this.customTextures.get(key);
    if (direct) return direct;

    const aliased = this.spriteAliases.get(key) ?? key;
    const directAliased = this.customTextures.get(aliased);
    if (directAliased) return directAliased;

    const sprite = this.customPack.manifest.sprites[aliased];
    if (sprite && sprite.frames.length > 0) {
      const sheetKey = String(sprite.frames[0].sheetId);
      return this.getOrTriggerCustomSheet(sheetKey);
    }

    if (this.customPack.manifest.textures[aliased]) {
      return this.getOrTriggerCustomSheet(aliased);
    }

    return null;
  }

  private getOrTriggerCustomSheet(sheetKey: string): AssetTexture | null {
    const cached = this.customTextures.get(sheetKey);
    if (cached) return cached;

    if (
      this.customPack?.manifest.textures[sheetKey] &&
      !this.pendingSheetLoads.has(sheetKey) &&
      typeof window !== 'undefined'
    ) {
      void this.loadCustomTexture(sheetKey);
    }
    return null;
  }

  private resolveCustomAssetUrl(relPath: string): string | null {
    if (!this.customPack) return null;
    const norm = normalizeRelPath(relPath);

    if (this.customPack.blobs) {
      const existingUrl = this.objectUrls.get(norm);
      if (existingUrl) return existingUrl;

      const blob = this.customPack.blobs.get(norm);
      if (blob && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
        const objUrl = URL.createObjectURL(blob);
        this.objectUrls.set(norm, objUrl);
        return objUrl;
      }
      return null;
    }

    if (this.customPack.baseUrl) {
      return `${this.customPack.baseUrl}/${norm}`;
    }

    return null;
  }

  private async decodeCustomImage(relPath: string): Promise<AssetTexture | null> {
    if (!this.customPack) return null;
    const norm = normalizeRelPath(relPath);

    // Prefer ImageBitmap for blobs if available in browser
    const blob = this.customPack.blobs?.get(norm);
    if (blob && typeof createImageBitmap === 'function') {
      try {
        return await createImageBitmap(blob);
      } catch {
        // Fall through to HTMLImageElement loader
      }
    }

    const url = this.resolveCustomAssetUrl(norm);
    if (!url || typeof Image === 'undefined') {
      return null;
    }

    return new Promise<AssetTexture | null>((resolve) => {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => resolve(img);
      img.onerror = () => resolve(null);
      img.src = url;
    });
  }

  private revokeCustomObjectUrls(): void {
    if (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function') {
      for (const url of this.objectUrls.values()) {
        try {
          URL.revokeObjectURL(url);
        } catch {
          // Ignore revocation failures
        }
      }
    }
    this.objectUrls.clear();
  }

  private emitChange(): void {
    const snapshot = {
      mode: this.mode,
      effectiveMode: this.getEffectiveAssetMode(),
      customPackAvailable: this.isCustomPackAvailable(),
    };
    for (const listener of this.listeners) {
      try {
        listener(snapshot);
      } catch {
        // Isolate listener failures
      }
    }
  }
}

export const assetRegistry = new AssetRegistry();
