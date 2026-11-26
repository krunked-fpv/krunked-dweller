/**
 * Krunked Dweller — Dual-Mode Custom Pack Loader & IndexedDB Persistence
 *
 * Supports two zero-friction custom pack sources:
 * 1. Local Vite dev middleware probe at `/custom-pack/manifest.json`
 * 2. Static GitHub Pages folder picker (`loadCustomPackFromDirectory(FileList)`)
 *    with automatic IndexedDB persistence (`krunked_dweller_custom_pack_v1`)
 *    and instant restore across page reloads.
 *
 * Pure browser/TS safe: guards `window`, `indexedDB`, and `fetch` so Node
 * test runners importing this module never crash.
 */

import type { CustomPackManifest } from '../contracts/index.ts';
import {
  assetRegistry,
  type AssetRegistry,
  type CustomPackSource,
} from './AssetRegistry.ts';

export const CUSTOM_PACK_DB_NAME = 'krunked_dweller_custom_pack_v1';
const CUSTOM_PACK_DB_VERSION = 1;
const STORE_META = 'meta';
const STORE_BLOBS = 'blobs';
const META_MANIFEST_KEY = 'manifest';

export interface CustomPackLoadResult {
  manifest: CustomPackManifest;
  origin: 'dev-server' | 'folder' | 'indexeddb';
  blobCount: number;
  persisted: boolean;
  warning?: string;
}

interface StoredMetaRecord {
  manifest: CustomPackManifest;
  savedAt: string;
  blobCount: number;
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\/+/, '');
}

export function isValidCustomPackManifest(
  value: unknown,
): value is CustomPackManifest {
  if (!value || typeof value !== 'object') return false;
  const m = value as Record<string, unknown>;
  if (typeof m.version !== 'number') return false;
  if (typeof m.generatedAt !== 'string') return false;
  if (!m.counts || typeof m.counts !== 'object') return false;
  if (!m.textures || typeof m.textures !== 'object') return false;
  if (!m.sprites || typeof m.sprites !== 'object') return false;
  if (!m.audio || typeof m.audio !== 'object') return false;
  const audio = m.audio as Record<string, unknown>;
  if (
    !audio.sfx ||
    typeof audio.sfx !== 'object' ||
    !audio.music ||
    typeof audio.music !== 'object' ||
    !audio.ambient ||
    typeof audio.ambient !== 'object'
  ) {
    return false;
  }
  return true;
}

function hasIndexedDb(): boolean {
  return (
    typeof indexedDB !== 'undefined' &&
    indexedDB !== null &&
    typeof indexedDB.open === 'function'
  );
}

function openPackDb(): Promise<IDBDatabase> {
  return new Promise<IDBDatabase>((resolve, reject) => {
    if (!hasIndexedDb()) {
      reject(new Error('IndexedDB is not available in this environment'));
      return;
    }
    const req = indexedDB.open(CUSTOM_PACK_DB_NAME, CUSTOM_PACK_DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META);
      }
      if (!db.objectStoreNames.contains(STORE_BLOBS)) {
        db.createObjectStore(STORE_BLOBS);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () =>
      reject(req.error ?? new Error('Failed to open custom pack IndexedDB'));
  });
}

async function persistPackToIndexedDb(
  manifest: CustomPackManifest,
  blobs: Map<string, Blob>,
): Promise<void> {
  const db = await openPackDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction([STORE_META, STORE_BLOBS], 'readwrite');
      const metaStore = tx.objectStore(STORE_META);
      const blobStore = tx.objectStore(STORE_BLOBS);

      metaStore.clear();
      blobStore.clear();

      const metaRecord: StoredMetaRecord = {
        manifest,
        savedAt: new Date().toISOString(),
        blobCount: blobs.size,
      };
      metaStore.put(metaRecord, META_MANIFEST_KEY);

      for (const [relPath, blob] of blobs.entries()) {
        blobStore.put(blob, relPath);
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () =>
        reject(tx.error ?? new Error('IndexedDB write transaction failed'));
      tx.onabort = () =>
        reject(tx.error ?? new Error('IndexedDB write transaction aborted'));
    });
  } finally {
    db.close();
  }
}

async function readPackFromIndexedDb(): Promise<{
  manifest: CustomPackManifest;
  blobs: Map<string, Blob>;
} | null> {
  if (!hasIndexedDb()) return null;

  let db: IDBDatabase;
  try {
    db = await openPackDb();
  } catch {
    return null;
  }

  try {
    const meta = await new Promise<StoredMetaRecord | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_META, 'readonly');
        const req = tx.objectStore(STORE_META).get(META_MANIFEST_KEY);
        req.onsuccess = () => resolve(req.result as StoredMetaRecord | undefined);
        req.onerror = () =>
          reject(req.error ?? new Error('Failed to read custom pack metadata'));
      },
    );

    if (!meta || !isValidCustomPackManifest(meta.manifest)) {
      return null;
    }

    const blobs = await new Promise<Map<string, Blob>>((resolve, reject) => {
      const result = new Map<string, Blob>();
      const tx = db.transaction(STORE_BLOBS, 'readonly');
      const req = tx.objectStore(STORE_BLOBS).openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (cursor) {
          if (typeof cursor.key === 'string' && cursor.value instanceof Blob) {
            result.set(cursor.key, cursor.value);
          }
          cursor.continue();
        } else {
          resolve(result);
        }
      };
      req.onerror = () =>
        reject(req.error ?? new Error('Failed to read custom pack blobs'));
    });

    return { manifest: meta.manifest, blobs };
  } catch {
    return null;
  } finally {
    db.close();
  }
}

/**
 * Probes the local Vite dev middleware (`/custom-pack/manifest.json`) so local
 * dev sessions immediately unlock `USE CUSTOM PACK` without a folder picker.
 */
export async function probeLocalDevCustomPack(
  registry: AssetRegistry = assetRegistry,
  baseUrl = '/custom-pack',
): Promise<CustomPackLoadResult | null> {
  if (typeof window === 'undefined' || typeof fetch !== 'function') {
    return null;
  }
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const manifestUrl = `${cleanBase}/manifest.json`;

  try {
    const res = await fetch(manifestUrl, { cache: 'no-cache' });
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') ?? '';
    if (contentType.includes('text/html')) {
      return null;
    }
    const parsed: unknown = await res.json();
    if (!isValidCustomPackManifest(parsed)) {
      return null;
    }

    const source: CustomPackSource = {
      manifest: parsed,
      baseUrl: cleanBase,
      origin: 'dev-server',
    };
    registry.setCustomPack(source);

    return {
      manifest: parsed,
      origin: 'dev-server',
      blobCount: 0,
      persisted: false,
    };
  } catch {
    return null;
  }
}

/**
 * Loads a custom asset pack from a browser directory picker `FileList`
 * (or `File[]`), validates `manifest.json`, registers all referenced texture
 * and audio blobs in `AssetRegistry`, and persists them to IndexedDB.
 */
export async function loadCustomPackFromDirectory(
  files: FileList | File[],
  registry: AssetRegistry = assetRegistry,
): Promise<CustomPackLoadResult> {
  const fileArray = Array.from(files);
  if (fileArray.length === 0) {
    throw new Error('No files were selected for the custom pack.');
  }

  // Locate manifest.json and determine the common root prefix (handles selecting
  // `.krunked-dweller-assets/` directly or a parent wrapper directory).
  let manifestFile: File | null = null;
  let rootPrefix = '';

  for (const file of fileArray) {
    const rawRel = normalizePath(
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        file.name,
    );
    if (rawRel === 'manifest.json' || rawRel.endsWith('/manifest.json')) {
      if (
        manifestFile === null ||
        rawRel.length <
          normalizePath(
            (manifestFile as File & { webkitRelativePath?: string })
              .webkitRelativePath || manifestFile.name,
          ).length
      ) {
        manifestFile = file;
        rootPrefix = rawRel.slice(0, rawRel.length - 'manifest.json'.length);
      }
    }
  }

  if (!manifestFile) {
    throw new Error(
      'Selected folder does not contain a manifest.json. Run "npm run extract" first and choose ".krunked-dweller-assets".',
    );
  }

  let parsed: unknown;
  try {
    const text = await manifestFile.text();
    parsed = JSON.parse(text);
  } catch {
    throw new Error('manifest.json could not be parsed as valid JSON.');
  }

  if (!isValidCustomPackManifest(parsed)) {
    throw new Error(
      'manifest.json does not match the Krunked Dweller CustomPackManifest schema.',
    );
  }

  // Build set of paths referenced by the manifest so we only cache needed assets
  const referencedPaths = new Set<string>();
  for (const relPath of Object.values(parsed.textures)) {
    referencedPaths.add(normalizePath(relPath));
  }
  for (const bucket of [
    parsed.audio.sfx,
    parsed.audio.music,
    parsed.audio.ambient,
  ]) {
    for (const relPath of Object.values(bucket)) {
      referencedPaths.add(normalizePath(relPath));
    }
  }

  const blobs = new Map<string, Blob>();
  for (const file of fileArray) {
    const rawRel = normalizePath(
      (file as File & { webkitRelativePath?: string }).webkitRelativePath ||
        file.name,
    );
    if (rootPrefix && !rawRel.startsWith(rootPrefix)) continue;
    const rel = rawRel.slice(rootPrefix.length);
    if (referencedPaths.has(rel)) {
      blobs.set(rel, file);
    }
  }

  registry.setCustomPack({
    manifest: parsed,
    blobs,
    origin: 'folder',
  });

  let persisted = false;
  let warning: string | undefined;

  if (hasIndexedDb()) {
    try {
      await persistPackToIndexedDb(parsed, blobs);
      persisted = true;
    } catch (err: unknown) {
      warning =
        err instanceof Error
          ? `Loaded in memory, but IndexedDB cache failed: ${err.message}`
          : 'Loaded in memory, but IndexedDB caching failed.';
    }
  }

  return {
    manifest: parsed,
    origin: 'folder',
    blobCount: blobs.size,
    persisted,
    warning,
  };
}

/**
 * Restores a previously uploaded custom pack from IndexedDB on page reload.
 */
export async function restoreCachedCustomPack(
  registry: AssetRegistry = assetRegistry,
): Promise<CustomPackLoadResult | null> {
  const cached = await readPackFromIndexedDb();
  if (!cached) return null;

  registry.setCustomPack({
    manifest: cached.manifest,
    blobs: cached.blobs,
    origin: 'indexeddb',
  });

  return {
    manifest: cached.manifest,
    origin: 'indexeddb',
    blobCount: cached.blobs.size,
    persisted: true,
  };
}

/**
 * Startup probe: checks local Vite dev middleware first, then falls back to
 * restoring any cached pack stored in IndexedDB.
 */
export async function initializeCustomPack(
  registry: AssetRegistry = assetRegistry,
  options?: { devBaseUrl?: string },
): Promise<CustomPackLoadResult | null> {
  const devResult = await probeLocalDevCustomPack(
    registry,
    options?.devBaseUrl ?? '/custom-pack',
  );
  if (devResult) {
    return devResult;
  }
  return restoreCachedCustomPack(registry);
}

/**
 * Clears any cached custom pack from IndexedDB and resets the registry cleanly
 * back to Built-In mode.
 */
export async function clearCachedPack(
  registry: AssetRegistry = assetRegistry,
): Promise<void> {
  registry.clearCustomPack();

  if (!hasIndexedDb()) return;

  await new Promise<void>((resolve) => {
    try {
      const req = indexedDB.deleteDatabase(CUSTOM_PACK_DB_NAME);
      req.onsuccess = () => resolve();
      req.onerror = () => resolve();
      req.onblocked = () => resolve();
    } catch {
      resolve();
    }
  });
}
