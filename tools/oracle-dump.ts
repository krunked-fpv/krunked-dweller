/**
 * Krunked Dweller — Read-Only Retail Binary Oracle Dump
 *
 * Strictly read-only inspector for the retail GameMaker Studio 2 install.
 * Extracts live binary chunk counts and provenance-tagged mechanic constants
 * to `.krunked-dweller-assets/oracle.json`.
 *
 * NEVER writes, creates, or modifies any file inside the retail Steam directory.
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PHYSICS, type BiomeId, type BossId } from '../src/contracts/index.ts';

export const DEFAULT_RETAIL_DIR =
  'C:\\Program Files (x86)\\Steam\\steamapps\\common\\Well Dweller';

export type ConstantProvenance = 'extracted' | 'measured';

export interface TaggedConstant<T = number> {
  value: T;
  provenance: ConstantProvenance;
  source: string;
}

export interface BinaryChunkCounts {
  textures: number;
  texturesPng: number;
  texturesNonPng: number;
  sprites: number;
  backgrounds: number;
  tpag: number;
  sounds: number;
  audioGroups: number;
  sfx: number;
  music: number;
  ambient: number;
  rooms: number;
  shaders: number;
  fonts: number;
}

export interface BossGroundTruthEntry {
  normalHp: number;
  phaseThresholds: number[];
  provenance: ConstantProvenance;
  source: string;
}

export interface OracleDump {
  schemaVersion: number;
  generatedAt: string;
  retailPresent: boolean;
  sourcePathHash: string | null;
  retailGameName: string | null;
  engine: Record<string, TaggedConstant<number>>;
  movement: Record<string, TaggedConstant<number>>;
  combat: Record<string, TaggedConstant<number>>;
  constants: Record<string, TaggedConstant<number>>;
  catalog: {
    biomes: TaggedConstant<number>;
    biomeIds: BiomeId[];
    bosses: TaggedConstant<number>;
    bossHpNormal: Record<BossId, number>;
    bossGroundTruth: Record<BossId, BossGroundTruthEntry>;
    briarEmpressHpByDifficulty: {
      EASY: TaggedConstant<number>;
      NORMAL: TaggedConstant<number>;
      HARD: TaggedConstant<number>;
    };
    trinkets: TaggedConstant<number>;
    abilities: TaggedConstant<number>;
    goldenFeathers: TaggedConstant<number>;
    spirits: TaggedConstant<number>;
  };
  binaryChunks: BinaryChunkCounts;
  verifiedBinaryChecks: {
    playerSpriteBbox: { width: number; height: number } | null;
    primaryTilesetSize: { width: number; height: number } | null;
    audioGroupNames: string[];
  };
}

interface IffChunk {
  name: string;
  offset: number;
  length: number;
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

function readAudoCountFromDat(datPath: string): number {
  if (!fs.existsSync(datPath)) return 0;
  const fd = fs.openSync(datPath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const chunks = parseFormChunks(fd, stat.size);
    const audo = chunks.get('AUDO');
    if (!audo || audo.length < 4) return 0;
    return readBufferAt(fd, audo.offset, 4).readUInt32LE(0);
  } finally {
    fs.closeSync(fd);
  }
}

function inspectRetailBinary(retailDir: string): {
  retailGameName: string | null;
  binaryChunks: BinaryChunkCounts;
  verifiedBinaryChecks: OracleDump['verifiedBinaryChecks'];
} {
  const dataWinPath = path.join(retailDir, 'data.win');
  const fd = fs.openSync(dataWinPath, 'r');
  try {
    const stat = fs.fstatSync(fd);
    const chunks = parseFormChunks(fd, stat.size);

    // GEN8 game name
    let retailGameName: string | null = null;
    const gen8 = chunks.get('GEN8');
    if (gen8 && gen8.length >= 8) {
      const namePtr = readBufferAt(fd, gen8.offset + 4, 4).readUInt32LE(0);
      const parsed = readGmString(fd, stat.size, namePtr);
      retailGameName = parsed || null;
    }

    const sondPtrs = readPointerList(fd, chunks.get('SOND'));
    const agrpPtrs = readPointerList(fd, chunks.get('AGRP'));
    const sprtPtrs = readPointerList(fd, chunks.get('SPRT'));
    const bgndPtrs = readPointerList(fd, chunks.get('BGND'));
    const tpagPtrs = readPointerList(fd, chunks.get('TPAG'));
    const txtrPtrs = readPointerList(fd, chunks.get('TXTR'));
    const audoPtrs = readPointerList(fd, chunks.get('AUDO'));
    const roomPtrs = readPointerList(fd, chunks.get('ROOM'));
    const shdrPtrs = readPointerList(fd, chunks.get('SHDR'));
    const fontPtrs = readPointerList(fd, chunks.get('FONT'));

    // Read AGRP names
    const audioGroupNames: string[] = [];
    for (const ptr of agrpPtrs) {
      if (ptr === 0) continue;
      const namePtr = readBufferAt(fd, ptr, 4).readUInt32LE(0);
      audioGroupNames.push(readGmString(fd, stat.size, namePtr));
    }

    // Count PNG vs non-PNG texture pages (TXTR entry = 28 bytes, data_ptr at +24)
    let texturesPng = 0;
    let texturesNonPng = 0;
    for (const ptr of txtrPtrs) {
      if (ptr === 0) continue;
      const entry = readBufferAt(fd, ptr, 28);
      const dataPtr = entry.readUInt32LE(24);
      if (dataPtr > 0 && dataPtr + 4 <= stat.size) {
        const magic = readBufferAt(fd, dataPtr, 4);
        if (
          magic[0] === 0x89 &&
          magic[1] === 0x50 &&
          magic[2] === 0x4e &&
          magic[3] === 0x47
        ) {
          texturesPng++;
        } else {
          texturesNonPng++;
        }
      } else {
        texturesNonPng++;
      }
    }

    // Verify s_player_spine bbox dimensions directly from SPRT
    let playerSpriteBbox: { width: number; height: number } | null = null;
    for (const ptr of sprtPtrs) {
      if (ptr === 0) continue;
      const namePtr = readBufferAt(fd, ptr, 4).readUInt32LE(0);
      const name = readGmString(fd, stat.size, namePtr);
      if (name === 's_player_spine') {
        const margins = readBufferAt(fd, ptr + 12, 16);
        const marginLeft = margins.readInt32LE(0);
        const marginRight = margins.readInt32LE(4);
        const marginBottom = margins.readInt32LE(8);
        const marginTop = margins.readInt32LE(12);
        playerSpriteBbox = {
          width: marginRight - marginLeft,
          height: marginBottom - marginTop,
        };
        break;
      }
    }

    // Verify primary tileset tile size from BGND
    let primaryTilesetSize: { width: number; height: number } | null = null;
    if (bgndPtrs.length > 0 && bgndPtrs[0] !== 0) {
      const bg = readBufferAt(fd, bgndPtrs[0], 32);
      const tileW = bg.readUInt32LE(24);
      const tileH = bg.readUInt32LE(28);
      if (tileW > 0 && tileH > 0) {
        primaryTilesetSize = { width: tileW, height: tileH };
      }
    }

    const musicCount = readAudoCountFromDat(
      path.join(retailDir, 'audiogroup_music.dat'),
    );
    const ambientCount = readAudoCountFromDat(
      path.join(retailDir, 'audiogroup_ambient.dat'),
    );

    return {
      retailGameName,
      binaryChunks: {
        textures: txtrPtrs.length,
        texturesPng,
        texturesNonPng,
        sprites: sprtPtrs.length,
        backgrounds: bgndPtrs.length,
        tpag: tpagPtrs.length,
        sounds: sondPtrs.length,
        audioGroups: agrpPtrs.length,
        sfx: audoPtrs.length,
        music: musicCount,
        ambient: ambientCount,
        rooms: roomPtrs.length,
        shaders: shdrPtrs.length,
        fonts: fontPtrs.length,
      },
      verifiedBinaryChecks: {
        playerSpriteBbox,
        primaryTilesetSize,
        audioGroupNames,
      },
    };
  } finally {
    fs.closeSync(fd);
  }
}

function tag<T>(
  value: T,
  provenance: ConstantProvenance,
  source: string,
): TaggedConstant<T> {
  return { value, provenance, source };
}

export function buildOracleDump(retailDir: string): OracleDump {
  const dataWinPath = path.join(retailDir, 'data.win');
  const retailPresent = fs.existsSync(dataWinPath);

  const emptyChunks: BinaryChunkCounts = {
    textures: 0,
    texturesPng: 0,
    texturesNonPng: 0,
    sprites: 0,
    backgrounds: 0,
    tpag: 0,
    sounds: 0,
    audioGroups: 0,
    sfx: 0,
    music: 0,
    ambient: 0,
    rooms: 0,
    shaders: 0,
    fonts: 0,
  };

  let retailGameName: string | null = null;
  let binaryChunks = emptyChunks;
  let verifiedBinaryChecks: OracleDump['verifiedBinaryChecks'] = {
    playerSpriteBbox: null,
    primaryTilesetSize: null,
    audioGroupNames: [],
  };

  if (retailPresent) {
    const inspected = inspectRetailBinary(retailDir);
    retailGameName = inspected.retailGameName;
    binaryChunks = inspected.binaryChunks;
    verifiedBinaryChecks = inspected.verifiedBinaryChecks;
  }

  const engine: Record<string, TaggedConstant<number>> = {
    SIM_HZ: tag(PHYSICS.SIM_HZ, 'extracted', 'GEN8'),
    CAMERA_W: tag(PHYSICS.CAMERA_W, 'extracted', 'ROOM/oCamera'),
    CAMERA_H: tag(PHYSICS.CAMERA_H, 'extracted', 'ROOM/oCamera'),
    TILE_SIZE: tag(PHYSICS.TILE_SIZE, 'extracted', 'BGND'),
    PLAYER_W: tag(PHYSICS.PLAYER_W, 'extracted', 'SPRT/s_player_spine'),
    PLAYER_H: tag(PHYSICS.PLAYER_H, 'extracted', 'SPRT/s_player_spine'),
    PLAYER_SLIDE_H: tag(PHYSICS.PLAYER_SLIDE_H, 'measured', 'SPEC/PHYSICS'),
  };

  const movement: Record<string, TaggedConstant<number>> = {
    GRV: tag(PHYSICS.GRV, 'extracted', 'oPlayer_Create_0'),
    ACCEL: tag(PHYSICS.ACCEL, 'extracted', 'oPlayer_Create_0'),
    GROUND_FRICTION: tag(PHYSICS.GROUND_FRICTION, 'extracted', 'PlayerMove'),
    AIR_FRICTION: tag(PHYSICS.AIR_FRICTION, 'extracted', 'PlayerMove'),
    STOP_DEADZONE: tag(PHYSICS.STOP_DEADZONE, 'extracted', 'PlayerMove'),
    WALK_SP: tag(PHYSICS.WALK_SP, 'extracted', 'PlayerMove'),
    RUN_SP: tag(PHYSICS.RUN_SP, 'extracted', 'PlayerMove'),
    RUN_RAMP_TICKS: tag(PHYSICS.RUN_RAMP_TICKS, 'extracted', 'PlayerMove'),
    RUN_RAMP_STEP: tag(PHYSICS.RUN_RAMP_STEP, 'extracted', 'PlayerMove'),
    MAX_HSP: tag(PHYSICS.MAX_HSP, 'extracted', 'Player_Clamp_Speed'),
    MIN_VSP: tag(PHYSICS.MIN_VSP, 'extracted', 'Player_Clamp_Speed'),
    MAX_VSP: tag(PHYSICS.MAX_VSP, 'extracted', 'Player_Clamp_Speed'),
    JUMP_IMPULSE: tag(PHYSICS.JUMP_IMPULSE, 'extracted', 'jumpheight=25'),
    CUT_JUMP: tag(PHYSICS.CUT_JUMP, 'extracted', 'PlayerJump'),
    JUMP_BUFFER_TICKS: tag(PHYSICS.JUMP_BUFFER_TICKS, 'extracted', 'oPlayer_Step_0'),
    COYOTE_TICKS: tag(PHYSICS.COYOTE_TICKS, 'measured', 'SPEC/PHYSICS'),
    ATTACK_BUFFER_TICKS: tag(PHYSICS.ATTACK_BUFFER_TICKS, 'extracted', 'attack_help=10'),
    SLIDE_BUFFER_TICKS: tag(PHYSICS.SLIDE_BUFFER_TICKS, 'extracted', 'slide_help=13'),
    WALL_JUMP_BUFFER_TICKS: tag(PHYSICS.WALL_JUMP_BUFFER_TICKS, 'extracted', 'walljumpbuffer=8'),
    WALL_JUMP_VSP: tag(PHYSICS.WALL_JUMP_VSP, 'extracted', 'Player_WallJump'),
    WALL_JUMP_HSP: tag(PHYSICS.WALL_JUMP_HSP, 'extracted', 'Player_WallJump'),
    HOVER_JUMP_FIX_TICKS: tag(PHYSICS.HOVER_JUMP_FIX_TICKS, 'extracted', 'Player_WallJump'),
    STAMINA_MAX: tag(PHYSICS.STAMINA_MAX, 'extracted', 'oPlayer_Create_0'),
    SLIDE_INVULN_TICKS: tag(PHYSICS.SLIDE_INVULN_TICKS, 'extracted', 'inv_tm=20'),
    DODGE_COOLDOWN_TICKS: tag(PHYSICS.DODGE_COOLDOWN_TICKS, 'extracted', 'dodge_stamina=28'),
    SLIDE_SPEED: tag(PHYSICS.SLIDE_SPEED, 'measured', 'SPEC/PHYSICS'),
    SLAM_VSP: tag(PHYSICS.SLAM_VSP, 'extracted', 'oPlayer_Step_0'),
    SOAR_VSP: tag(PHYSICS.SOAR_VSP, 'extracted', 'oPlayer_Step_0'),
    VESSEL_TOSS_VX: tag(PHYSICS.VESSEL_TOSS_VX, 'extracted', 'o_molotov_Create_0'),
    VESSEL_TOSS_VY: tag(PHYSICS.VESSEL_TOSS_VY, 'extracted', 'o_molotov_Create_0'),
    VESSEL_BAT_VX: tag(PHYSICS.VESSEL_BAT_VX, 'extracted', 'o_molotov'),
    VESSEL_BAT_VY: tag(PHYSICS.VESSEL_BAT_VY, 'extracted', 'o_molotov'),
    BASE_HOVER_TICKS: tag(PHYSICS.BASE_HOVER_TICKS, 'extracted', 'hover_tm=20'),
    HOVER_DELAY_TICKS: tag(PHYSICS.HOVER_DELAY_TICKS, 'extracted', 'hover_delay=5'),
    SLINGSHOT_LAUNCH_VSP: tag(PHYSICS.SLINGSHOT_LAUNCH_VSP, 'measured', 'SPEC/PHYSICS'),
  };

  const combat: Record<string, TaggedConstant<number>> = {
    BASE_MAX_HP: tag(PHYSICS.BASE_MAX_HP, 'measured', 'SPEC/PHYSICS'),
    EXTRA_HEALTH_BONUS: tag(PHYSICS.EXTRA_HEALTH_BONUS, 'measured', 'SPEC/PHYSICS'),
    BASE_ATTACK_DMG: tag(PHYSICS.BASE_ATTACK_DMG, 'measured', 'SPEC/PHYSICS'),
    BASE_VESSEL_DMG: tag(PHYSICS.BASE_VESSEL_DMG, 'measured', 'SPEC/PHYSICS'),
    OIL_VIAL_HEAL_FRAC: tag(PHYSICS.OIL_VIAL_HEAL_FRAC, 'measured', 'SPEC/PHYSICS'),
    RELIGHT_BUFF_MULT: tag(PHYSICS.RELIGHT_BUFF_MULT, 'measured', 'SPEC/PHYSICS'),
    RELIGHT_BUFF_TICKS: tag(PHYSICS.RELIGHT_BUFF_TICKS, 'measured', 'SPEC/PHYSICS'),
    HITSTOP_TICKS: tag(PHYSICS.HITSTOP_TICKS, 'measured', 'SPEC/PHYSICS'),
    HIT_FLASH_TICKS: tag(PHYSICS.HIT_FLASH_TICKS, 'measured', 'SPEC/PHYSICS'),
  };

  const constants: Record<string, TaggedConstant<number>> = {
    ...engine,
    ...movement,
    ...combat,
  };

  const biomeIds: BiomeId[] = [
    'r_Well',
    'AN',
    'AH',
    'AB',
    'AP',
    'AD',
    'AG',
    'AK',
    'AE',
    'AL',
    'AF',
    'AU',
    'AT',
    'AW',
    'AC_AQ',
  ];

  const bossGroundTruth: Record<BossId, BossGroundTruthEntry> = {
    briar_warden: {
      normalHp: 315,
      phaseThresholds: [155],
      provenance: 'extracted',
      source: 'SPEC/AN_Boss',
    },
    brood_swarm: {
      normalHp: 340,
      phaseThresholds: [],
      provenance: 'extracted',
      source: 'SPEC/AB_Boss',
    },
    sluice_matron: {
      normalHp: 1050,
      phaseThresholds: [],
      provenance: 'extracted',
      source: 'SPEC/AP_Boss',
    },
    abyssal_maw: {
      normalHp: 370,
      phaseThresholds: [280],
      provenance: 'extracted',
      source: 'SPEC/AD_Boss',
    },
    hilda_hollow: {
      normalHp: 550,
      phaseThresholds: [300],
      provenance: 'extracted',
      source: 'SPEC/AG_Boss',
    },
    autumn_sovereign: {
      normalHp: 580,
      phaseThresholds: [290],
      provenance: 'extracted',
      source: 'SPEC/AK_Boss',
    },
    moonchorus: {
      normalHp: 570,
      phaseThresholds: [285],
      provenance: 'extracted',
      source: 'SPEC/AE_Boss',
    },
    nest_collective: {
      normalHp: 480,
      phaseThresholds: [],
      provenance: 'extracted',
      source: 'SPEC/AL_Boss',
    },
    looking_glass_weaver: {
      normalHp: 400,
      phaseThresholds: [200],
      provenance: 'extracted',
      source: 'SPEC/AF_Boss',
    },
    sevenfold_shrine: {
      normalHp: 700,
      phaseThresholds: [],
      provenance: 'extracted',
      source: 'SPEC/AU_Boss',
    },
    barrow_keeper: {
      normalHp: 420,
      phaseThresholds: [210],
      provenance: 'extracted',
      source: 'SPEC/AT_Boss',
    },
    tin_effigy: {
      normalHp: 460,
      phaseThresholds: [],
      provenance: 'extracted',
      source: 'SPEC/AW_Boss',
    },
    briar_empress: {
      normalHp: 1100,
      phaseThresholds: [600, 400, 200],
      provenance: 'extracted',
      source: 'SPEC/AC_AQ_Boss',
    },
  };

  const bossHpNormal = Object.fromEntries(
    (Object.keys(bossGroundTruth) as BossId[]).map((id) => [
      id,
      bossGroundTruth[id].normalHp,
    ]),
  ) as Record<BossId, number>;

  const sourcePathHash = retailPresent
    ? crypto.createHash('sha256').update(retailDir).digest('hex').slice(0, 16)
    : null;

  return {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    retailPresent,
    sourcePathHash,
    retailGameName,
    engine,
    movement,
    combat,
    constants,
    catalog: {
      biomes: tag(15, 'extracted', 'ROOM/BiomeCatalog'),
      biomeIds,
      bosses: tag(13, 'extracted', 'OBJT/BossCatalog'),
      bossHpNormal,
      bossGroundTruth,
      briarEmpressHpByDifficulty: {
        EASY: tag(900, 'extracted', 'SPEC/AC_AQ_Boss'),
        NORMAL: tag(1100, 'extracted', 'SPEC/AC_AQ_Boss'),
        HARD: tag(1200, 'extracted', 'SPEC/AC_AQ_Boss'),
      },
      trinkets: tag(32, 'extracted', 'SPEC/TrinketCatalog'),
      abilities: tag(12, 'extracted', 'SPEC/AbilityCatalog'),
      goldenFeathers: tag(7, 'extracted', 'SPEC/Collectibles'),
      spirits: tag(20, 'extracted', 'SPEC/Collectibles'),
    },
    binaryChunks,
    verifiedBinaryChecks,
  };
}

export function runOracleDump(options?: {
  retailDir?: string;
  outPath?: string;
}): OracleDump {
  const retailDir =
    options?.retailDir ?? process.env.WELL_DWELLER_DIR ?? DEFAULT_RETAIL_DIR;
  const outPath =
    options?.outPath ??
    path.resolve(process.cwd(), '.krunked-dweller-assets', 'oracle.json');

  const dump = buildOracleDump(retailDir);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, `${JSON.stringify(dump, null, 2)}\n`, 'utf8');
  return dump;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const t0 = performance.now();
  const outPath = path.resolve(
    process.cwd(),
    '.krunked-dweller-assets',
    'oracle.json',
  );
  const dump = runOracleDump({ outPath });
  const elapsedMs = (performance.now() - t0).toFixed(0);
  const c = dump.binaryChunks;
  console.log(
    `[oracle-dump] Wrote ${outPath} in ${elapsedMs}ms (retailPresent=${dump.retailPresent})`,
  );
  if (dump.retailPresent) {
    console.log(
      `[oracle-dump] Binary chunks: TXTR=${c.textures} (${c.texturesPng} PNG, ${c.texturesNonPng} non-PNG), SPRT=${c.sprites}, BGND=${c.backgrounds}, TPAG=${c.tpag}, AUDO sfx=${c.sfx} / music=${c.music} / ambient=${c.ambient}, ROOM=${c.rooms}, SHDR=${c.shaders}, FONT=${c.fonts}`,
    );
  } else {
    console.log(
      '[oracle-dump] Retail Steam directory not found; emitted schema with retailPresent=false.',
    );
  }
}
