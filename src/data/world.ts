import { PHYSICS, TILE, type BiomeId, type RoomDef } from '../contracts/index.ts';

const T = PHYSICS.TILE_SIZE;

const CHAR_TO_TILE: Record<string, number> = {
  '.': TILE.EMPTY,
  '#': TILE.SOLID,
  '-': TILE.ONEWAY,
  '^': TILE.SPIKE,
  'N': TILE.NET,
  'B': TILE.BREAKABLE,
  '~': TILE.WATER,
  'W': TILE.WIND_UP,
  'C': TILE.CRUMBLE,
  'G': TILE.GOLDEN_GATE,
  'S': TILE.SECRET_WALL,
  'P': TILE.BOUNCE_PAD,
  'D': TILE.BOSS_GATE,
};

function buildGrid(lines: readonly string[]): { cols: number; rows: number; tiles: number[] } {
  const rows = lines.length;
  const cols = lines[0]?.length ?? 0;
  const tiles = new Array<number>(cols * rows);
  for (let r = 0; r < rows; r++) {
    const line = lines[r];
    if (line.length !== cols) {
      throw new Error(`Room grid row ${r} length ${line.length} !== expected ${cols}`);
    }
    for (let c = 0; c < cols; c++) {
      tiles[r * cols + c] = CHAR_TO_TILE[line[c]] ?? TILE.EMPTY;
    }
  }
  return { cols, rows, tiles };
}

function cx(col: number): number {
  return Math.round((col + 0.5) * T);
}

function fy(row: number): number {
  return row * T;
}

function py(floorRow: number): number {
  return floorRow * T - 76;
}

function leftExit(
  id: string,
  rowStart: number,
  rowCount: number,
  targetRoomId: string,
  targetSpawnX: number,
  targetSpawnY: number,
  label?: string,
) {
  return {
    id,
    edge: 'left' as const,
    x: 0,
    y: rowStart * T,
    w: 128,
    h: rowCount * T,
    targetRoomId,
    targetSpawnX,
    targetSpawnY,
    label,
  };
}

function rightExit(
  id: string,
  cols: number,
  rowStart: number,
  rowCount: number,
  targetRoomId: string,
  targetSpawnX: number,
  targetSpawnY: number,
  label?: string,
) {
  return {
    id,
    edge: 'right' as const,
    x: (cols - 1) * T + 64,
    y: rowStart * T,
    w: 128,
    h: rowCount * T,
    targetRoomId,
    targetSpawnX,
    targetSpawnY,
    label,
  };
}

function topExit(
  id: string,
  colStart: number,
  colCount: number,
  targetRoomId: string,
  targetSpawnX: number,
  targetSpawnY: number,
  label?: string,
) {
  return {
    id,
    edge: 'top' as const,
    x: colStart * T,
    y: 0,
    w: colCount * T,
    h: 128,
    targetRoomId,
    targetSpawnX,
    targetSpawnY,
    label,
  };
}

function bottomExit(
  id: string,
  rows: number,
  colStart: number,
  colCount: number,
  targetRoomId: string,
  targetSpawnX: number,
  targetSpawnY: number,
  label?: string,
) {
  return {
    id,
    edge: 'bottom' as const,
    x: colStart * T,
    y: (rows - 1) * T + 64,
    w: colCount * T,
    h: 128,
    targetRoomId,
    targetSpawnX,
    targetSpawnY,
    label,
  };
}

function spawnFromLeft(): number {
  return Math.round(1.85 * T);
}

function spawnFromRight(targetCols: number): number {
  return Math.round((targetCols - 1.85) * T);
}

export const START_ROOM_ID = 'r_Well_01';

// ============================================================================
// BIOME 1: THE HOLLOW WELL (r_Well) — 3 ROOMS
// ============================================================================

const r_Well_01_grid = buildGrid([
  '####################',
  '#..................#',
  '#..................#',
  '#..................#',
  '#.............---..#',
  '#..........---.....#',
  '#.......---.........',
  '#...................',
  '####################',
  '####################',
]);

const r_Well_02_grid = buildGrid([
  '##################',
  '#................#',
  '#.................',
  '#.................',
  '#........#########',
  '#................#',
  '#..-----.........#',
  '#................#',
  '#........#######.#',
  '#................#',
  '...----...###....#',
  '.................#',
  '##################',
  '##################',
]);

const r_Well_03_grid = buildGrid([
  '####################',
  '#..................#',
  '#..................#',
  '#...................',
  '#...................',
  '#..........#########',
  '.....----..B.......#',
  '...........B.......#',
  '####################',
  '####################',
]);

// ============================================================================
// BIOME 2: TWILIGHT GARDEN (AN) — 6 ROOMS
// ============================================================================

const AN_01_grid = buildGrid([
  '######################',
  '#....................#',
  '#....................#',
  '#....................#',
  '#.............---....#',
  '#....................#',
  '......................',
  '......................',
  '#############--#######',
  '#############..#######',
]);

const AN_02_grid = buildGrid([
  '######################',
  '#....................#',
  '#....................#',
  '#....................#',
  '#.....#######........#',
  '#....................#',
  '#....................#',
  '...............-----..',
  '.........###..........',
  '######################',
  '######################',
]);

const AN_03_grid = buildGrid([
  '##########..##########',
  '#.........NN.........#',
  '#.........NN.........#',
  '#.........NN.........#',
  '#..####..----..#####.#',
  '#.........NN.........#',
  '#....---..NN..---....#',
  '#....................#',
  '....---..#####........',
  '......................',
  '#######^^^^###########',
  '######################',
]);

const AN_04_grid = buildGrid([
  '###..###############',
  '#..................#',
  '#..---.............#',
  '#..................#',
  '#.....---..........#',
  '#####..............#',
  '#...S..---..........',
  '#...S...............',
  '####################',
  '####################',
]);

const AN_05_grid = buildGrid([
  '######################',
  '#....................#',
  '#....................#',
  '.....................#',
  '...............----..#',
  '######...............#',
  '#..........----......#',
  '......---.............',
  '......................',
  '######################',
  '######################',
]);

const AN_06_grid = buildGrid([
  '######################',
  '#.................#..#',
  '#.................#..#',
  '#.................#..#',
  '#.................#..#',
  '#...---......---..#..#',
  '.D................D..#',
  '.D................D..#',
  '######################',
  '######################',
]);

// ============================================================================
// BIOME 3: TRAPPER'S LODGE (AH) — 5 ROOMS
// ============================================================================

const AH_01_grid = buildGrid([
  '####################',
  '#..................#',
  '#..................#',
  '#..................#',
  '#..................#',
  '#...........---....#',
  '#...................',
  '#...................',
  '###--###############',
  '###..###############',
]);

const AH_02_grid = buildGrid([
  '##########..##########',
  '#.........NN.........#',
  '#.........NN.........#',
  '#######...----.......#',
  '#.....B..............#',
  '#.....B......----....#',
  '#######---...........#',
  '.....------......B....',
  '.................B....',
  '######################',
  '######################',
]);

const AH_03_grid = buildGrid([
  '##################',
  '#................#',
  '#................#',
  '#................#',
  '#..........---...#',
  '#.....---........#',
  '.................#',
  '.................#',
  '##################',
  '##################',
]);

const AH_04_grid = buildGrid([
  '######################',
  '#....................#',
  '#....................#',
  '#....NN.......NN......',
  '#....NN.......NN......',
  '#..----.......NN.#####',
  '#....NN.......NN.....#',
  '#....NN..----.NN.....#',
  '#....NN.......NN.....#',
  '#..----....-----.....#',
  '#....................#',
  '###--#################',
  '###..#################',
]);

const AH_05_grid = buildGrid([
  '####################',
  '#..................#',
  '#..................#',
  '#.............----.#',
  '#..................#',
  '#.......----.......#',
  '....---............#',
  '...................#',
  '####################',
  '####################',
]);

export const ROOMS: readonly RoomDef[] = [
  // 1. r_Well_01
  {
    id: 'r_Well_01',
    retailRoomId: 'r_Well_01',
    biomeId: 'r_Well',
    name: 'The Hollow Well — Sanctuary Nest',
    ...r_Well_01_grid,
    spawnX: cx(3),
    spawnY: fy(8),
    exits: [
      rightExit('exit_r_Well_01_right', 20, 6, 2, 'r_Well_02', spawnFromLeft(), fy(12), 'Chimney Shaft'),
    ],
    pickups: [
      {
        id: 'pk_well01_matchstick',
        kind: 'ability',
        abilityId: 'matchstick',
        x: cx(5),
        y: py(8),
        label: 'Matchstick Staff',
      },
      {
        id: 'pk_well01_sparks',
        kind: 'sparks',
        amount: 25,
        x: cx(14),
        y: py(4),
        label: 'Well Spark Cache',
      },
    ],
    enemies: [],
    props: [
      {
        id: 'prop_well01_mother_finch',
        kind: 'npc',
        npcId: 'mother_finch',
        x: cx(2),
        y: fy(8),
        text: 'Mother Finch: "Take your Matchstick, little Cinder. Climb the well rim into Twilight Garden and bring your siblings home."',
      },
      { id: 'prop_well01_lantern_1', kind: 'lantern', x: cx(2), y: fy(8) },
      { id: 'prop_well01_lantern_2', kind: 'lantern', x: cx(8), y: fy(8) },
      { id: 'prop_well01_lantern_3', kind: 'lantern', x: cx(16), y: fy(8) },
      {
        id: 'prop_well01_sign',
        kind: 'signpost',
        x: cx(17),
        y: fy(8),
        text: 'Move with A/D, Jump with Space/Z, Slash with J/X. Ascend east into the Chimney Shaft.',
      },
      {
        id: 'prop_well01_trial',
        kind: 'time_trial_start',
        trialId: 'trial_well_ascent',
        x: cx(11),
        y: fy(8),
        text: 'Hollow Well Ascent Time Trial',
      },
    ],
    mapPos: { x: 0, y: 6, w: 2, h: 1 },
    darknessLevel: 0.68,
  },

  // 2. r_Well_02
  {
    id: 'r_Well_02',
    retailRoomId: 'r_Well_02',
    biomeId: 'r_Well',
    name: 'The Hollow Well — Chimney Shaft',
    ...r_Well_02_grid,
    spawnX: spawnFromLeft(),
    spawnY: fy(12),
    exits: [
      leftExit('exit_r_Well_02_left', 10, 2, 'r_Well_01', spawnFromRight(20), fy(8), 'Sanctuary Nest'),
      rightExit('exit_r_Well_02_right', 18, 2, 2, 'r_Well_03', spawnFromLeft(), fy(8), 'Well Rim Overlook'),
    ],
    pickups: [
      {
        id: 'pk_well02_slide',
        kind: 'ability',
        abilityId: 'slide',
        x: cx(14),
        y: py(12),
        label: 'Shadow Slide',
      },
      {
        id: 'pk_well02_oil_vial',
        kind: 'ability',
        abilityId: 'oil_vial',
        x: cx(5),
        y: py(6),
        label: 'Oil Vial',
      },
      {
        id: 'pk_well02_sparks',
        kind: 'sparks',
        amount: 20,
        x: cx(15),
        y: py(8),
        label: 'Chimney Sparks',
      },
    ],
    enemies: [
      {
        id: 'en_well02_crawler_1',
        archetype: 'bramble_crawler',
        x: cx(12),
        y: fy(8),
        patrolMinX: cx(9),
        patrolMaxX: cx(15),
      },
      {
        id: 'en_well02_crawler_2',
        archetype: 'bramble_crawler',
        x: cx(13),
        y: fy(4),
        patrolMinX: cx(10),
        patrolMaxX: cx(15),
      },
    ],
    props: [
      { id: 'prop_well02_lantern_1', kind: 'lantern', x: cx(3), y: fy(12) },
      { id: 'prop_well02_lantern_2', kind: 'lantern', x: cx(11), y: fy(8) },
      { id: 'prop_well02_lantern_3', kind: 'lantern', x: cx(14), y: fy(4) },
      {
        id: 'prop_well02_sign',
        kind: 'signpost',
        x: cx(8),
        y: fy(12),
        text: 'Press Shift / K / C to Shadow Slide beneath low arches with brief invulnerability.',
      },
    ],
    mapPos: { x: 2, y: 4, w: 1, h: 3 },
    darknessLevel: 0.72,
  },

  // 3. r_Well_03
  {
    id: 'r_Well_03',
    retailRoomId: 'r_Well_03',
    biomeId: 'r_Well',
    name: 'The Hollow Well — Well Rim Overlook',
    ...r_Well_03_grid,
    spawnX: spawnFromLeft(),
    spawnY: fy(8),
    exits: [
      leftExit('exit_r_Well_03_left', 6, 2, 'r_Well_02', spawnFromRight(18), fy(4), 'Chimney Shaft'),
      rightExit('exit_r_Well_03_right', 20, 3, 2, 'AN_01', spawnFromLeft(), fy(8), 'Twilight Garden'),
    ],
    pickups: [
      {
        id: 'pk_well03_silver_band',
        kind: 'trinket',
        trinketId: 'silver_band',
        x: cx(15),
        y: py(8),
        label: 'Silver Band',
      },
      {
        id: 'pk_well03_sparks',
        kind: 'sparks',
        amount: 30,
        x: cx(17),
        y: py(8),
        label: 'Sealed Rim Sparks',
      },
    ],
    enemies: [
      {
        id: 'en_well03_crawler',
        archetype: 'bramble_crawler',
        x: cx(14),
        y: fy(5),
        patrolMinX: cx(12),
        patrolMaxX: cx(17),
      },
      {
        id: 'en_well03_moth',
        archetype: 'lantern_moth',
        x: cx(15),
        y: fy(3),
        patrolMinX: cx(10),
        patrolMaxX: cx(18),
      },
    ],
    props: [
      { id: 'prop_well03_lantern_1', kind: 'lantern', x: cx(3), y: fy(8) },
      { id: 'prop_well03_lantern_2', kind: 'lantern', x: cx(12), y: fy(5) },
      { id: 'prop_well03_lantern_3', kind: 'lantern', x: cx(17), y: fy(5) },
      {
        id: 'prop_well03_sign',
        kind: 'signpost',
        x: cx(9),
        y: fy(8),
        text: 'Cracked masonry below yields to a batted Flaming Vessel. Step east onto the rim toward Twilight Garden.',
      },
      {
        id: 'prop_well03_goal',
        kind: 'time_trial_goal',
        trialId: 'trial_well_ascent',
        x: cx(17),
        y: fy(5),
      },
    ],
    mapPos: { x: 3, y: 4, w: 2, h: 1 },
    darknessLevel: 0.62,
  },

  // 4. AN_01
  {
    id: 'AN_01',
    retailRoomId: 'r_AN_01',
    biomeId: 'AN',
    name: 'Twilight Garden — Moonlit Archway',
    ...AN_01_grid,
    spawnX: spawnFromLeft(),
    spawnY: fy(8),
    isSaveTentRoom: true,
    exits: [
      leftExit('exit_AN_01_left', 6, 2, 'r_Well_03', spawnFromRight(20), fy(5), 'Well Rim Overlook'),
      rightExit('exit_AN_01_right', 22, 6, 2, 'AN_02', spawnFromLeft(), fy(9), 'Slingshot Courtyard'),
      bottomExit('exit_AN_01_down', 10, 13, 2, 'AN_04', cx(3), fy(2), 'Sunken Root Cellar'),
    ],
    pickups: [
      {
        id: 'pk_AN01_sparks',
        kind: 'sparks',
        amount: 20,
        x: cx(15),
        y: py(4),
        label: 'Moonlit Sparks',
      },
    ],
    enemies: [
      {
        id: 'en_AN01_crawler',
        archetype: 'bramble_crawler',
        x: cx(17),
        y: fy(8),
        patrolMinX: cx(15),
        patrolMaxX: cx(19),
      },
      {
        id: 'en_AN01_moth',
        archetype: 'lantern_moth',
        x: cx(16),
        y: fy(5),
        patrolMinX: cx(12),
        patrolMaxX: cx(19),
      },
    ],
    props: [
      { id: 'prop_AN01_tent', kind: 'save_tent', x: cx(5), y: fy(8) },
      { id: 'prop_AN01_lantern_1', kind: 'lantern', x: cx(3), y: fy(8) },
      { id: 'prop_AN01_lantern_2', kind: 'lantern', x: cx(7), y: fy(8) },
      { id: 'prop_AN01_lantern_3', kind: 'lantern', x: cx(18), y: fy(8) },
      {
        id: 'prop_AN01_sign',
        kind: 'signpost',
        x: cx(9),
        y: fy(8),
        text: 'Press E at Save Tents to restore HP, equip Trinkets, check Mail, and Fast Travel. Drop through the grate east to inspect the Root Cellar.',
      },
      {
        id: 'prop_AN01_trial',
        kind: 'time_trial_start',
        trialId: 'trial_garden_sprint',
        x: cx(11),
        y: fy(8),
        text: 'Twilight Hedge Dash Time Trial',
      },
    ],
    mapPos: { x: 5, y: 4, w: 2, h: 1 },
    darknessLevel: 0.56,
  },

  // 5. AN_02
  {
    id: 'AN_02',
    retailRoomId: 'r_AN_02',
    biomeId: 'AN',
    name: 'Twilight Garden — Slingshot Courtyard',
    ...AN_02_grid,
    spawnX: spawnFromLeft(),
    spawnY: fy(9),
    exits: [
      leftExit('exit_AN_02_left', 7, 2, 'AN_01', spawnFromRight(22), fy(8), 'Moonlit Archway'),
      rightExit('exit_AN_02_right', 22, 7, 2, 'AN_03', spawnFromLeft(), fy(10), 'Wrought-Iron Hedge'),
    ],
    pickups: [
      {
        id: 'pk_AN02_slingshot',
        kind: 'ability',
        abilityId: 'slingshot',
        x: cx(10),
        y: py(8),
        label: 'Matchstick Slingshot',
      },
      {
        id: 'pk_AN02_trappers_locket',
        kind: 'trinket',
        trinketId: 'trappers_locket',
        x: cx(7),
        y: py(4),
        label: "Trapper's Locket",
      },
      {
        id: 'pk_AN02_sparks',
        kind: 'sparks',
        amount: 45,
        x: cx(11),
        y: py(4),
        label: 'Courtyard Balcony Cache',
      },
    ],
    enemies: [
      {
        id: 'en_AN02_spitter',
        archetype: 'thorn_spitter',
        x: cx(17),
        y: fy(7),
        patrolMinX: cx(15),
        patrolMaxX: cx(19),
      },
      {
        id: 'en_AN02_moth',
        archetype: 'lantern_moth',
        x: cx(13),
        y: fy(5),
        patrolMinX: cx(8),
        patrolMaxX: cx(18),
      },
    ],
    props: [
      { id: 'prop_AN02_lantern_1', kind: 'lantern', x: cx(4), y: fy(9) },
      { id: 'prop_AN02_lantern_2', kind: 'lantern', x: cx(13), y: fy(9) },
      { id: 'prop_AN02_lantern_3', kind: 'lantern', x: cx(17), y: fy(7) },
      {
        id: 'prop_AN02_sign',
        kind: 'signpost',
        x: cx(6),
        y: fy(9),
        text: 'Hold & release Slingshot (L / V) to plant your matchstick in stone, then leap off it to reach the high moonlit balcony!',
      },
    ],
    mapPos: { x: 7, y: 4, w: 2, h: 1 },
    darknessLevel: 0.56,
  },

  // 6. AN_03
  {
    id: 'AN_03',
    retailRoomId: 'r_AN_03',
    biomeId: 'AN',
    name: 'Twilight Garden — Wrought-Iron Hedge',
    ...AN_03_grid,
    spawnX: spawnFromLeft(),
    spawnY: fy(10),
    exits: [
      leftExit('exit_AN_03_left', 8, 2, 'AN_02', spawnFromRight(22), fy(9), 'Slingshot Courtyard'),
      rightExit('exit_AN_03_right', 22, 8, 2, 'AN_05', spawnFromLeft(), fy(5), 'Briar Garden Approach'),
      topExit('exit_AN_03_up', 10, 2, 'AH_01', cx(3), fy(8), "Trapper's Lodge"),
    ],
    pickups: [
      {
        id: 'pk_AN03_token',
        kind: 'workshop_token',
        amount: 1,
        x: cx(3),
        y: py(4),
        label: 'Workshop Token',
      },
      {
        id: 'pk_AN03_spirit_1',
        kind: 'spirit',
        amount: 1,
        x: cx(5),
        y: py(4),
        label: 'Lost Spirit #1',
      },
      {
        id: 'pk_AN03_climb',
        kind: 'ability',
        abilityId: 'climb',
        x: cx(17),
        y: py(4),
        label: 'Briar Grip (Climb)',
      },
    ],
    enemies: [
      {
        id: 'en_AN03_crawler',
        archetype: 'bramble_crawler',
        x: cx(12),
        y: fy(10),
        patrolMinX: cx(11),
        patrolMaxX: cx(16),
      },
      {
        id: 'en_AN03_spitter',
        archetype: 'thorn_spitter',
        x: cx(18),
        y: fy(10),
        patrolMinX: cx(16),
        patrolMaxX: cx(19),
      },
    ],
    props: [
      { id: 'prop_AN03_lantern_1', kind: 'lantern', x: cx(3), y: fy(10) },
      { id: 'prop_AN03_lantern_2', kind: 'lantern', x: cx(16), y: fy(10) },
      {
        id: 'prop_AN03_sign',
        kind: 'signpost',
        x: cx(5),
        y: fy(10),
        text: 'Slide beneath the iron hedge east, or scale the central twine netting north toward Trapper’s Lodge.',
      },
    ],
    mapPos: { x: 9, y: 4, w: 2, h: 1 },
    darknessLevel: 0.58,
  },

  // 7. AN_04
  {
    id: 'AN_04',
    retailRoomId: 'r_AN_04',
    biomeId: 'AN',
    name: 'Twilight Garden — Sunken Root Cellar',
    ...AN_04_grid,
    spawnX: cx(3),
    spawnY: fy(2),
    exits: [
      topExit('exit_AN_04_up', 3, 2, 'AN_01', cx(13), fy(8), 'Moonlit Archway'),
      rightExit('exit_AN_04_right', 20, 6, 2, 'AN_05', spawnFromLeft(), fy(9), 'Briar Garden Approach'),
    ],
    pickups: [
      {
        id: 'pk_AN04_cracked_glass',
        kind: 'trinket',
        trinketId: 'cracked_glass',
        x: cx(1),
        y: py(8),
        label: 'Cracked Glass',
      },
      {
        id: 'pk_AN04_trinket_slot',
        kind: 'trinket_slot',
        amount: 1,
        x: cx(3),
        y: py(8),
        label: 'Trinket Slot',
      },
    ],
    enemies: [
      {
        id: 'en_AN04_hopper',
        archetype: 'bog_hopper',
        x: cx(11),
        y: fy(8),
        patrolMinX: cx(7),
        patrolMaxX: cx(15),
      },
      {
        id: 'en_AN04_leech',
        archetype: 'drain_leech',
        x: cx(15),
        y: fy(8),
        patrolMinX: cx(11),
        patrolMaxX: cx(17),
      },
    ],
    props: [
      { id: 'prop_AN04_lantern_1', kind: 'lantern', x: cx(7), y: fy(8) },
      { id: 'prop_AN04_lantern_2', kind: 'lantern', x: cx(16), y: fy(8) },
      {
        id: 'prop_AN04_sign',
        kind: 'signpost',
        x: cx(6),
        y: fy(8),
        text: 'Whispering roots hide a false stone wall to the west—walk right through it!',
      },
    ],
    mapPos: { x: 5, y: 5, w: 4, h: 1 },
    darknessLevel: 0.74,
  },

  // 8. AN_05
  {
    id: 'AN_05',
    retailRoomId: 'r_AN_05',
    biomeId: 'AN',
    name: 'Twilight Garden — Briar Garden Approach',
    ...AN_05_grid,
    spawnX: spawnFromLeft(),
    spawnY: fy(5),
    exits: [
      leftExit('exit_AN_05_left_upper', 3, 2, 'AN_03', spawnFromRight(22), fy(10), 'Wrought-Iron Hedge'),
      leftExit('exit_AN_05_left_lower', 7, 2, 'AN_04', spawnFromRight(20), fy(8), 'Sunken Root Cellar'),
      rightExit('exit_AN_05_right', 22, 7, 2, 'AN_06', Math.round(2.5 * T), fy(8), "Briar Warden's Conservatory"),
    ],
    pickups: [
      {
        id: 'pk_AN05_oil_vial',
        kind: 'oil_vial',
        amount: 1,
        x: cx(12),
        y: py(6),
        label: 'Oil Vial Upgrade',
      },
      {
        id: 'pk_AN05_cinder_molar',
        kind: 'trinket',
        trinketId: 'cinder_molar',
        x: cx(17),
        y: py(4),
        label: 'Cinder Molar',
      },
    ],
    enemies: [
      {
        id: 'en_AN05_spitter',
        archetype: 'thorn_spitter',
        x: cx(13),
        y: fy(9),
        patrolMinX: cx(10),
        patrolMaxX: cx(17),
      },
      {
        id: 'en_AN05_moth',
        archetype: 'lantern_moth',
        x: cx(15),
        y: fy(6),
        patrolMinX: cx(10),
        patrolMaxX: cx(19),
      },
    ],
    props: [
      { id: 'prop_AN05_lantern_1', kind: 'lantern', x: cx(4), y: fy(9) },
      { id: 'prop_AN05_lantern_2', kind: 'lantern', x: cx(9), y: fy(9) },
      { id: 'prop_AN05_lantern_3', kind: 'lantern', x: cx(15), y: fy(9) },
      { id: 'prop_AN05_lantern_4', kind: 'lantern', x: cx(19), y: fy(9) },
      {
        id: 'prop_AN05_sign',
        kind: 'signpost',
        x: cx(18),
        y: fy(9),
        text: 'Ahead lies the Briar Warden’s Conservatory. Refill your Oil Vials and ready your blade.',
      },
      {
        id: 'prop_AN05_goal',
        kind: 'time_trial_goal',
        trialId: 'trial_garden_sprint',
        x: cx(19),
        y: fy(9),
      },
    ],
    mapPos: { x: 11, y: 4, w: 2, h: 1 },
    darknessLevel: 0.60,
  },

  // 9. AN_06 (Boss #1 Arena: The Briar Warden)
  {
    id: 'AN_06',
    retailRoomId: 'r_AN_06_Boss',
    biomeId: 'AN',
    name: "Twilight Garden — Briar Warden's Conservatory",
    ...AN_06_grid,
    spawnX: Math.round(2.5 * T),
    spawnY: fy(8),
    isBossArena: true,
    bossId: 'briar_warden',
    exits: [
      leftExit('exit_AN_06_left', 6, 2, 'AN_05', spawnFromRight(22), fy(9), 'Briar Garden Approach'),
    ],
    pickups: [
      {
        id: 'pk_AN06_golden_feather_1',
        kind: 'golden_feather',
        amount: 1,
        x: cx(19),
        y: py(8),
        label: 'Golden Feather #1',
      },
    ],
    enemies: [],
    props: [
      { id: 'prop_AN06_lantern_1', kind: 'lantern', x: cx(3), y: fy(8) },
      { id: 'prop_AN06_lantern_2', kind: 'lantern', x: cx(10), y: fy(8) },
      { id: 'prop_AN06_lantern_3', kind: 'lantern', x: cx(16), y: fy(8) },
      { id: 'prop_AN06_lantern_4', kind: 'lantern', x: cx(19), y: fy(8) },
      {
        id: 'prop_AN06_boss_trigger',
        kind: 'boss_trigger',
        bossId: 'briar_warden',
        x: cx(6),
        y: fy(8),
      },
    ],
    mapPos: { x: 13, y: 4, w: 3, h: 1 },
    darknessLevel: 0.54,
  },

  // 10. AH_01
  {
    id: 'AH_01',
    retailRoomId: 'r_AH_01',
    biomeId: 'AH',
    name: "Trapper's Lodge — Cabin Steps",
    ...AH_01_grid,
    spawnX: cx(3),
    spawnY: fy(8),
    isSaveTentRoom: true,
    exits: [
      bottomExit('exit_AH_01_down', 10, 3, 2, 'AN_03', cx(10), fy(2), 'Wrought-Iron Hedge'),
      rightExit('exit_AH_01_right', 20, 6, 2, 'AH_02', spawnFromLeft(), fy(9), 'Kitchen Feast Hall'),
    ],
    pickups: [
      {
        id: 'pk_AH01_sparks',
        kind: 'sparks',
        amount: 25,
        x: cx(13),
        y: py(5),
        label: 'Porch Lantern Sparks',
      },
    ],
    enemies: [
      {
        id: 'en_AH01_crawler',
        archetype: 'bramble_crawler',
        x: cx(15),
        y: fy(8),
        patrolMinX: cx(12),
        patrolMaxX: cx(17),
      },
    ],
    props: [
      { id: 'prop_AH01_tent', kind: 'save_tent', x: cx(8), y: fy(8) },
      { id: 'prop_AH01_lantern_1', kind: 'lantern', x: cx(6), y: fy(8) },
      { id: 'prop_AH01_lantern_2', kind: 'lantern', x: cx(10), y: fy(8) },
      { id: 'prop_AH01_lantern_3', kind: 'lantern', x: cx(17), y: fy(8) },
      {
        id: 'prop_AH01_sign',
        kind: 'signpost',
        x: cx(11),
        y: fy(8),
        text: 'Trapper’s Lodge — Rain drips through the gables. Press east to the Feast Hall for the Flaming Vessel.',
      },
      {
        id: 'prop_AH01_trial',
        kind: 'time_trial_start',
        trialId: 'trial_lodge_rafters',
        x: cx(13),
        y: fy(8),
        text: 'Lodge Rafters Climb Time Trial',
      },
    ],
    mapPos: { x: 9, y: 2, w: 2, h: 1 },
    darknessLevel: 0.62,
  },

  // 11. AH_02
  {
    id: 'AH_02',
    retailRoomId: 'r_AH_02',
    biomeId: 'AH',
    name: "Trapper's Lodge — Kitchen Feast Hall",
    ...AH_02_grid,
    spawnX: spawnFromLeft(),
    spawnY: fy(9),
    exits: [
      leftExit('exit_AH_02_left', 7, 2, 'AH_01', spawnFromRight(20), fy(8), 'Cabin Steps'),
      rightExit('exit_AH_02_right', 22, 7, 2, 'AH_03', spawnFromLeft(), fy(8), "Scrounge's Cellar Cage"),
      topExit('exit_AH_02_up', 10, 2, 'AH_04', cx(3), fy(11), 'Cabin Rafters'),
    ],
    pickups: [
      {
        id: 'pk_AH02_flaming_vessel',
        kind: 'ability',
        abilityId: 'flaming_vessel',
        x: cx(8),
        y: py(7),
        label: 'Flaming Vessel',
      },
      {
        id: 'pk_AH02_bound_clasp',
        kind: 'trinket',
        trinketId: 'bound_clasp',
        x: cx(3),
        y: py(6),
        label: 'Bound Clasp',
      },
    ],
    enemies: [
      {
        id: 'en_AH02_wisp',
        archetype: 'ash_wisp',
        x: cx(13),
        y: fy(4),
        patrolMinX: cx(9),
        patrolMaxX: cx(18),
      },
      {
        id: 'en_AH02_spitter',
        archetype: 'thorn_spitter',
        x: cx(14),
        y: fy(9),
        patrolMinX: cx(11),
        patrolMaxX: cx(15),
      },
    ],
    props: [
      { id: 'prop_AH02_lantern_1', kind: 'lantern', x: cx(4), y: fy(9) },
      { id: 'prop_AH02_lantern_2', kind: 'lantern', x: cx(11), y: fy(9) },
      { id: 'prop_AH02_lantern_3', kind: 'lantern', x: cx(19), y: fy(9) },
      {
        id: 'prop_AH02_sign',
        kind: 'signpost',
        x: cx(12),
        y: fy(9),
        text: 'Press Special (U / F) to toss a Flaming Vessel, then Attack (J / X) midair to bat it into the cracked cellar barrels!',
      },
    ],
    mapPos: { x: 11, y: 2, w: 2, h: 1 },
    darknessLevel: 0.62,
  },

  // 12. AH_03
  {
    id: 'AH_03',
    retailRoomId: 'r_AH_03',
    biomeId: 'AH',
    name: "Trapper's Lodge — Scrounge's Cellar Cage",
    ...AH_03_grid,
    spawnX: spawnFromLeft(),
    spawnY: fy(8),
    exits: [
      leftExit('exit_AH_03_left', 6, 2, 'AH_02', Math.round(19.2 * T), fy(9), 'Kitchen Feast Hall'),
    ],
    pickups: [
      {
        id: 'pk_AH03_scrounge_part',
        kind: 'scrounge_part',
        amount: 1,
        x: cx(15),
        y: py(8),
        label: 'Scrounge Contraption Part',
      },
      {
        id: 'pk_AH03_token',
        kind: 'workshop_token',
        amount: 1,
        x: cx(11),
        y: py(4),
        label: 'Workshop Token',
      },
      {
        id: 'pk_AH03_sparks',
        kind: 'sparks',
        amount: 35,
        x: cx(6),
        y: py(5),
        label: 'Cellar Stash Sparks',
      },
    ],
    enemies: [],
    props: [
      {
        id: 'prop_AH03_scrounge',
        kind: 'npc',
        npcId: 'scrounge',
        x: cx(12),
        y: fy(8),
        text: 'Scrounge: "Much obliged, little flame! I will set up my curio stall inside every Save Tent from here on out!"',
      },
      { id: 'prop_AH03_lantern_1', kind: 'lantern', x: cx(4), y: fy(8) },
      { id: 'prop_AH03_lantern_2', kind: 'lantern', x: cx(11), y: fy(8) },
      { id: 'prop_AH03_lantern_3', kind: 'lantern', x: cx(15), y: fy(8) },
    ],
    mapPos: { x: 13, y: 2, w: 2, h: 1 },
    darknessLevel: 0.68,
  },

  // 13. AH_04
  {
    id: 'AH_04',
    retailRoomId: 'r_AH_04',
    biomeId: 'AH',
    name: "Trapper's Lodge — Cabin Rafters",
    ...AH_04_grid,
    spawnX: cx(3),
    spawnY: fy(11),
    exits: [
      bottomExit('exit_AH_04_down', 13, 3, 2, 'AH_02', cx(10), fy(2), 'Kitchen Feast Hall'),
      rightExit('exit_AH_04_right', 22, 3, 2, 'AH_05', spawnFromLeft(), fy(8), 'Lodge Belltower Balcony'),
    ],
    pickups: [
      {
        id: 'pk_AH04_tin_cap',
        kind: 'trinket',
        trinketId: 'tin_cap',
        x: cx(13),
        y: py(9),
        label: 'Tin Cap',
      },
      {
        id: 'pk_AH04_spirit_2',
        kind: 'spirit',
        amount: 1,
        x: cx(10),
        y: py(7),
        label: 'Lost Spirit #2',
      },
      {
        id: 'pk_AH04_rusted_prong',
        kind: 'trinket',
        trinketId: 'rusted_prong',
        x: cx(4),
        y: py(5),
        label: 'Rusted Prong',
      },
    ],
    enemies: [
      {
        id: 'en_AH04_moth',
        archetype: 'lantern_moth',
        x: cx(10),
        y: fy(4),
        patrolMinX: cx(6),
        patrolMaxX: cx(15),
      },
      {
        id: 'en_AH04_wisp',
        archetype: 'ash_wisp',
        x: cx(16),
        y: fy(8),
        patrolMinX: cx(11),
        patrolMaxX: cx(19),
      },
    ],
    props: [
      { id: 'prop_AH04_lantern_1', kind: 'lantern', x: cx(7), y: fy(11) },
      { id: 'prop_AH04_lantern_2', kind: 'lantern', x: cx(10), y: fy(7) },
      { id: 'prop_AH04_lantern_3', kind: 'lantern', x: cx(18), y: fy(5) },
      {
        id: 'prop_AH04_sign',
        kind: 'signpost',
        x: cx(7),
        y: fy(11),
        text: 'Cling to knotted twine nets without draining stamina. Climb east toward the Belltower Balcony.',
      },
    ],
    mapPos: { x: 11, y: 0, w: 2, h: 2 },
    darknessLevel: 0.64,
  },

  // 14. AH_05
  {
    id: 'AH_05',
    retailRoomId: 'r_AH_05',
    biomeId: 'AH',
    name: "Trapper's Lodge — Belltower Balcony",
    ...AH_05_grid,
    spawnX: spawnFromLeft(),
    spawnY: fy(8),
    exits: [
      leftExit('exit_AH_05_left', 6, 2, 'AH_04', spawnFromRight(22), fy(5), 'Cabin Rafters'),
    ],
    pickups: [
      {
        id: 'pk_AH05_porcelain_head',
        kind: 'trinket',
        trinketId: 'porcelain_head',
        x: cx(9),
        y: py(5),
        label: 'Porcelain Head',
      },
      {
        id: 'pk_AH05_watchers_lens',
        kind: 'trinket',
        trinketId: 'watchers_lens',
        x: cx(17),
        y: py(8),
        label: "Watcher's Lens",
      },
      {
        id: 'pk_AH05_golden_feather_2',
        kind: 'golden_feather',
        amount: 1,
        x: cx(15),
        y: py(3),
        label: 'Golden Feather #2',
      },
    ],
    enemies: [
      {
        id: 'en_AH05_beetle',
        archetype: 'amber_beetle',
        x: cx(12),
        y: fy(8),
        patrolMinX: cx(8),
        patrolMaxX: cx(15),
      },
      {
        id: 'en_AH05_wisp',
        archetype: 'ash_wisp',
        x: cx(14),
        y: fy(5),
        patrolMinX: cx(9),
        patrolMaxX: cx(17),
      },
    ],
    props: [
      { id: 'prop_AH05_lantern_1', kind: 'lantern', x: cx(3), y: fy(8) },
      { id: 'prop_AH05_lantern_2', kind: 'lantern', x: cx(11), y: fy(8) },
      { id: 'prop_AH05_lantern_3', kind: 'lantern', x: cx(17), y: fy(8) },
      {
        id: 'prop_AH05_deathmatch',
        kind: 'deathmatch_totem',
        x: cx(4),
        y: fy(8),
        text: 'Press E at the Belfry Totem to enter the No-Hit Deathmatch Arena (100 Spark reward).',
      },
      {
        id: 'prop_AH05_goal',
        kind: 'time_trial_goal',
        trialId: 'trial_lodge_rafters',
        x: cx(16),
        y: fy(8),
      },
    ],
    mapPos: { x: 13, y: 0, w: 2, h: 1 },
    darknessLevel: 0.52,
  },
];

export const ROOM_MAP: Record<string, RoomDef> = ROOMS.reduce(
  (acc, room) => {
    acc[room.id] = room;
    return acc;
  },
  {} as Record<string, RoomDef>,
);

export function getRoom(roomId: string): RoomDef {
  return ROOM_MAP[roomId] ?? ROOMS[0];
}

export function getRoomsByBiome(biomeId: BiomeId): RoomDef[] {
  return ROOMS.filter((r) => r.biomeId === biomeId);
}
