/**
 * Krunked Dweller — Read-Only Retail Custom Asset Pack Extractor
 *
 * Extracts raw PNG texture pages, WAV audio (SFX, Music, Ambient), and
 * SPRT/TPAG sprite frame metadata from a local retail Well Dweller install
 * into `.krunked-dweller-assets/`.
 *
 * Strictly read-only against the retail install directory; NEVER writes or
 * modifies anything inside Steam.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type {
  CustomPackManifest,
  CustomPackSpriteEntry,
} from '../src/contracts/index.ts';

export const DEFAULT_RETAIL_DIR =
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Well Dweller';

interface IffChunk {
  name: string;
  offset: number;
  length: number;
}

interface TpagEntry {
  srcX: number;
  srcY: number;
  srcW: number;
  srcH: number;
  dstX: number;
  dstY: number;
  dstW: number;
  dstH: number;
  boundW: number;
  boundH: number;
  sheetId: number;
}

interface SondEntry {
  name: string;
  flags: number;
  groupId: number;
  audioId: number;
}

export interface ExtractSummary {
  outDir: string;
  elapsedMs: number;
  texturesExtracted: number;
  texturesSkippedNonPng: number;
  spritesParsed: number;
  spritesWithFrames: number;
  sfxExtracted: number;
  musicExtracted: number;
  ambientExtracted: number;
  manifestPath: string;
}

function readBufferAt(fd: number, offset: number, length: number): Buffer {
  const buf = Buffer.allocUnsafe(length);
  const bytesRead = fs.readSync(fd, buf, 0, length, offset);
  return bytesRead === length ? buf : buf.subarray(0, bytesRead);
}

function parseFormChunks(fd: number, fileSize: number): Map<string, IffChunk> {
  const header = readBufferAt(fd, 0, 8);
  if (header.length < 8 || header.toString('ascii', 0, 4) !== 'FORM') {
    throw new Error('Invalid GMS2 FORM IFF header');
  }
  const chunks = new Map<string, IffChunk>();
  let offset = 8;
  while (offset + 8 <= fileSize) {
    const ch = readBufferAt(fd, offset, 8);
    const name = ch.toString('ascii', 0, 4);
    const length = ch.readUInt32LE(4);
    chunks.set(name, { name, offset: offset + 8, length });
    offset += 8 + length;
  }
  return chunks;
}

function readPointerList(fd: number, chunk: IffChunk | undefined): number[] {
  if (!chunk || chunk.length < 4) return [];
  const count = readBufferAt(fd, chunk.offset, 4).readUInt32LE(0);
  if (count === 0) return [];
  const raw = readBufferAt(fd, chunk.offset + 4, count * 4);
  const ptrs = new Array<number>(count);
  for (let i = 0; i < count; i++) {
    ptrs[i] = raw.readUInt32LE(i * 4);
  }
  return ptrs;
}

function readGmString(fd: number, fileSize: number, ptr: number): string {
  if (ptr === 0 || ptr < 4 || ptr >= fileSize) return '';
  const len = readBufferAt(fd, ptr - 4, 4).readUInt32LE(0);
  if (len === 0 || len > 65536 || ptr + len > fileSize) return '';
  return readBufferAt(fd, ptr, len).toString('utf8');
}

function sanitizeFileName(raw: string, fallback: string): string {
  const cleaned = raw
    .trim()
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .replace(/\.+$/g, '');
  return cleaned.length > 0 ? cleaned : fallback;
}

async function runWithConcurrency<T>(
  items: T[],
  concurrency: number,
  worker: (item: T) => Promise<void>,
): Promise<void> {
  let cursor = 0;
  const count = Math.min(concurrency, items.length);
  const runners: Array<Promise<void>> = [];
  for (let i = 0; i < count; i++) {
    runners.push(
      (async () => {
        while (cursor < items.length) {
          const idx = cursor++;
          await worker(items[idx]);
        }
      })(),
    );
  }
  await Promise.all(runners);
}

interface PendingWrite {
  destPath: string;
  fd: number;
  offset: number;
  length: number;
}

async function flushWritesFromFd(
  writes: PendingWrite[],
  concurrency = 16,
): Promise<void> {
  await runWithConcurrency(writes, concurrency, async (job) => {
    const buf = Buffer.allocUnsafe(job.length);
    const bytesRead = fs.readSync(job.fd, buf, 0, job.length, job.offset);
    const slice = bytesRead === job.length ? buf : buf.subarray(0, bytesRead);
    await fsp.writeFile(job.destPath, slice);
  });
}

function parseAudoPointersFromDat(datPath: string): {
  fd: number;
  fileSize: number;
  ptrs: number[];
} | null {
  if (!fs.existsSync(datPath)) return null;
  const fd = fs.openSync(datPath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const chunks = parseFormChunks(fd, stat.size);
    const ptrs = readPointerList(fd, chunks.get('AUDO'));
    return { fd, fileSize: stat.size, ptrs };
  } catch (err) {
    fs.closeSync(fd);
    throw err;
  }
}

export async function extractRetailAssets(options?: {
  retailDir?: string;
  outDir?: string;
}): Promise<ExtractSummary> {
  const t0 = performance.now();
  const retailDir =
    options?.retailDir ?? process.env.WELL_DWELLER_DIR ?? DEFAULT_RETAIL_DIR;
  const outDir =
    options?.outDir ?? path.resolve(process.cwd(), '.krunked-dweller-assets');

  const dataWinPath = path.join(retailDir, 'data.win');
  if (!fs.existsSync(dataWinPath)) {
    throw new Error(
      `Retail data.win not found at "${dataWinPath}". Set WELL_DWELLER_DIR to your Well Dweller install folder.`,
    );
  }

  const texturesDir = path.join(outDir, 'textures');
  const sfxDir = path.join(outDir, 'audio', 'sfx');
  const musicDir = path.join(outDir, 'audio', 'music');
  const ambientDir = path.join(outDir, 'audio', 'ambient');

  await Promise.all([
    fsp.mkdir(texturesDir, { recursive: true }),
    fsp.mkdir(sfxDir, { recursive: true }),
    fsp.mkdir(musicDir, { recursive: true }),
    fsp.mkdir(ambientDir, { recursive: true }),
  ]);

  const dataFd = fs.openSync(dataWinPath, 'r');
  const musicDat = parseAudoPointersFromDat(
    path.join(retailDir, 'audiogroup_music.dat'),
  );
  const ambientDat = parseAudoPointersFromDat(
    path.join(retailDir, 'audiogroup_ambient.dat'),
  );

  try {
    const dataStat = fs.fstatSync(dataFd);
    const chunks = parseFormChunks(dataFd, dataStat.size);

    const sondPtrs = readPointerList(dataFd, chunks.get('SOND'));
    const sprtPtrs = readPointerList(dataFd, chunks.get('SPRT'));
    const bgndPtrs = readPointerList(dataFd, chunks.get('BGND'));
    const tpagPtrs = readPointerList(dataFd, chunks.get('TPAG'));
    const txtrPtrs = readPointerList(dataFd, chunks.get('TXTR'));
    const audoPtrs = readPointerList(dataFd, chunks.get('AUDO'));
    const roomPtrs = readPointerList(dataFd, chunks.get('ROOM'));

    // 1. Parse TXTR and queue direct raw PNG buffer slices (skipping 2zoq / non-PNG)
    const texturesManifest: Record<string, string> = {};
    const validPngSheets = new Set<number>();
    const textureWrites: PendingWrite[] = [];
    let texturesSkippedNonPng = 0;

    for (let sheetId = 0; sheetId < txtrPtrs.length; sheetId++) {
      const ptr = txtrPtrs[sheetId];
      if (ptr === 0) {
        texturesSkippedNonPng++;
        continue;
      }
      // TXTR entry (28 bytes): [scaled, gen_mips, tex_len, width, height, flags, data_ptr]
      const entry = readBufferAt(dataFd, ptr, 28);
      const texLen = entry.readUInt32LE(8);
      const dataPtr = entry.readUInt32LE(24);
      if (dataPtr === 0 || texLen < 8 || dataPtr + texLen > dataStat.size) {
        texturesSkippedNonPng++;
        continue;
      }
      const magic = readBufferAt(dataFd, dataPtr, 4);
      const isPng =
        magic[0] === 0x89 &&
        magic[1] === 0x50 &&
        magic[2] === 0x4e &&
        magic[3] === 0x47;
      if (!isPng) {
        texturesSkippedNonPng++;
        continue;
      }

      const fileName = `page_${String(sheetId).padStart(3, '0')}.png`;
      const relPath = `textures/${fileName}`;
      texturesManifest[String(sheetId)] = relPath;
      validPngSheets.add(sheetId);
      textureWrites.push({
        destPath: path.join(texturesDir, fileName),
        fd: dataFd,
        offset: dataPtr,
        length: texLen,
      });
    }

    // 2. Parse TPAG map (fileOffset -> 11x uint16 entry)
    const tpagByPtr = new Map<number, TpagEntry>();
    for (const ptr of tpagPtrs) {
      if (ptr === 0) continue;
      const b = readBufferAt(dataFd, ptr, 22);
      tpagByPtr.set(ptr, {
        srcX: b.readUInt16LE(0),
        srcY: b.readUInt16LE(2),
        srcW: b.readUInt16LE(4),
        srcH: b.readUInt16LE(6),
        dstX: b.readUInt16LE(8),
        dstY: b.readUInt16LE(10),
        dstW: b.readUInt16LE(12),
        dstH: b.readUInt16LE(14),
        boundW: b.readUInt16LE(16),
        boundH: b.readUInt16LE(18),
        sheetId: b.readUInt16LE(20),
      });
    }

    // 3. Parse SPRT + TPAG frame rects
    const spritesManifest: Record<string, CustomPackSpriteEntry> = {};
    let spritesWithFrames = 0;
    for (let i = 0; i < sprtPtrs.length; i++) {
      const ptr = sprtPtrs[i];
      if (ptr === 0) continue;
      const hdr = readBufferAt(dataFd, ptr, 92);
      const name = readGmString(dataFd, dataStat.size, hdr.readUInt32LE(0));
      if (!name) continue;

      const width = hdr.readUInt32LE(4);
      const height = hdr.readUInt32LE(8);
      const originX = hdr.readInt32LE(48);
      const originY = hdr.readInt32LE(52);
      const special = hdr.readInt32LE(56);
      const specialVersion = hdr.readUInt32LE(60);
      const spriteType = hdr.readUInt32LE(64);

      const frames: CustomPackSpriteEntry['frames'] = [];
      if (special === -1 && spriteType === 0) {
        const tpagCountOffset =
          specialVersion >= 3 ? 84 : specialVersion === 2 ? 80 : 76;
        const frameCount = hdr.readUInt32LE(tpagCountOffset);
        if (frameCount > 0 && frameCount < 10000) {
          const framePtrBuf = readBufferAt(
            dataFd,
            ptr + tpagCountOffset + 4,
            frameCount * 4,
          );
          for (let f = 0; f < frameCount; f++) {
            const tpPtr = framePtrBuf.readUInt32LE(f * 4);
            const item = tpagByPtr.get(tpPtr);
            if (item && validPngSheets.has(item.sheetId)) {
              frames.push({
                sheetId: item.sheetId,
                x: item.srcX,
                y: item.srcY,
                w: item.srcW,
                h: item.srcH,
              });
            }
          }
        }
      }

      if (frames.length > 0) {
        spritesWithFrames++;
      }

      spritesManifest[name] = {
        name,
        width,
        height,
        originX,
        originY,
        frames,
      };
    }

    // 4. Parse SOND entries (40 bytes each) to map audio groupId + audioId -> logical name
    const sounds: SondEntry[] = [];
    for (let i = 0; i < sondPtrs.length; i++) {
      const ptr = sondPtrs[i];
      if (ptr === 0) continue;
      const b = readBufferAt(dataFd, ptr, 40);
      const name = readGmString(dataFd, dataStat.size, b.readUInt32LE(0));
      sounds.push({
        name: name || `sound_${i}`,
        flags: b.readUInt32LE(4),
        groupId: b.readInt32LE(28),
        audioId: b.readInt32LE(32),
      });
    }

    const sfxManifest: Record<string, string> = {};
    const musicManifest: Record<string, string> = {};
    const ambientManifest: Record<string, string> = {};

    const sfxWrites: PendingWrite[] = [];
    const musicWrites: PendingWrite[] = [];
    const ambientWrites: PendingWrite[] = [];

    const usedFileNames = {
      sfx: new Set<string>(),
      music: new Set<string>(),
      ambient: new Set<string>(),
    };

    const allocUniqueFileName = (
      bucket: 'sfx' | 'music' | 'ambient',
      rawName: string,
      audioId: number,
    ): string => {
      const base = sanitizeFileName(rawName, `${bucket}_${audioId}`);
      let candidate = `${base}.wav`;
      let suffix = 1;
      while (usedFileNames[bucket].has(candidate.toLowerCase())) {
        candidate = `${base}_${suffix++}.wav`;
      }
      usedFileNames[bucket].add(candidate.toLowerCase());
      return candidate;
    };

    const queueAudio = (
      bucket: 'sfx' | 'music' | 'ambient',
      sound: SondEntry,
      sourceFd: number,
      sourceSize: number,
      sourcePtrs: number[],
      destDir: string,
      manifestTarget: Record<string, string>,
      writeQueue: PendingWrite[],
    ): void => {
      if (sound.audioId < 0 || sound.audioId >= sourcePtrs.length) return;
      const entryPtr = sourcePtrs[sound.audioId];
      if (!entryPtr || entryPtr + 4 > sourceSize) return;
      const wavLen = readBufferAt(sourceFd, entryPtr, 4).readUInt32LE(0);
      if (wavLen === 0 || entryPtr + 4 + wavLen > sourceSize) return;
      const fileName = allocUniqueFileName(bucket, sound.name, sound.audioId);
      const relPath = `audio/${bucket}/${fileName}`;
      manifestTarget[sound.name] = relPath;
      writeQueue.push({
        destPath: path.join(destDir, fileName),
        fd: sourceFd,
        offset: entryPtr + 4,
        length: wavLen,
      });
    };

    for (const s of sounds) {
      if (s.groupId === 0) {
        queueAudio(
          'sfx',
          s,
          dataFd,
          dataStat.size,
          audoPtrs,
          sfxDir,
          sfxManifest,
          sfxWrites,
        );
      } else if (s.groupId === 1 && musicDat) {
        queueAudio(
          'music',
          s,
          musicDat.fd,
          musicDat.fileSize,
          musicDat.ptrs,
          musicDir,
          musicManifest,
          musicWrites,
        );
      } else if (s.groupId === 2 && ambientDat) {
        queueAudio(
          'ambient',
          s,
          ambientDat.fd,
          ambientDat.fileSize,
          ambientDat.ptrs,
          ambientDir,
          ambientManifest,
          ambientWrites,
        );
      }
    }

    // 5. Execute raw binary writes concurrently across all 4 queues
    await Promise.all([
      flushWritesFromFd(textureWrites, 16),
      flushWritesFromFd(sfxWrites, 16),
      flushWritesFromFd(musicWrites, 8),
      flushWritesFromFd(ambientWrites, 8),
    ]);

    // 6. Write manifest.json conforming to CustomPackManifest
    const sourcePathHash = crypto
      .createHash('sha256')
      .update(retailDir)
      .digest('hex')
      .slice(0, 16);

    const manifest: CustomPackManifest = {
      version: 1,
      generatedAt: new Date().toISOString(),
      sourcePathHash,
      counts: {
        textures: textureWrites.length,
        sprites: Object.keys(spritesManifest).length,
        backgrounds: bgndPtrs.length,
        sfx: sfxWrites.length,
        music: musicWrites.length,
        ambient: ambientWrites.length,
        rooms: roomPtrs.length,
      },
      textures: texturesManifest,
      sprites: spritesManifest,
      audio: {
        sfx: sfxManifest,
        music: musicManifest,
        ambient: ambientManifest,
      },
    };

    const manifestPath = path.join(outDir, 'manifest.json');
    await fsp.writeFile(
      manifestPath,
      `${JSON.stringify(manifest, null, 2)}\n`,
      'utf8',
    );

    return {
      outDir,
      elapsedMs: Math.round(performance.now() - t0),
      texturesExtracted: textureWrites.length,
      texturesSkippedNonPng,
      spritesParsed: Object.keys(spritesManifest).length,
      spritesWithFrames,
      sfxExtracted: sfxWrites.length,
      musicExtracted: musicWrites.length,
      ambientExtracted: ambientWrites.length,
      manifestPath,
    };
  } finally {
    fs.closeSync(dataFd);
    if (musicDat) fs.closeSync(musicDat.fd);
    if (ambientDat) fs.closeSync(ambientDat.fd);
  }
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  extractRetailAssets()
    .then((summary) => {
      const secs = (summary.elapsedMs / 1000).toFixed(2);
      console.log(
        `[extract-assets] Completed in ${secs}s -> ${summary.outDir}`,
      );
      console.log(
        `[extract-assets] Textures: ${summary.texturesExtracted} PNG pages extracted (${summary.texturesSkippedNonPng} non-PNG skipped)`,
      );
      console.log(
        `[extract-assets] Sprites:  ${summary.spritesParsed} total (${summary.spritesWithFrames} with TPAG frames)`,
      );
      console.log(
        `[extract-assets] Audio:    ${summary.sfxExtracted} sfx, ${summary.musicExtracted} music, ${summary.ambientExtracted} ambient`,
      );
      console.log(`[extract-assets] Manifest: ${summary.manifestPath}`);
    })
    .catch((err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[extract-assets] ERROR: ${msg}`);
      process.exitCode = 1;
    });
}
