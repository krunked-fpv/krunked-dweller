import { describe, expect, it } from 'vitest';
import {
  createEmptyInputFrame,
  PHYSICS,
  TILE,
  type EnemyState,
  type InputFrame,
  type RoomDef,
  type SimState,
  type TrinketId,
} from '../src/contracts/index.ts';
import { TRINKETS } from '../src/data/trinkets.ts';
import { ROOM_MAP } from '../src/data/world.ts';
import { getTileAt } from '../src/sim/collision.ts';
import { damageEnemy, damagePlayer, explodeFlamingVessel, stepPlayerCombat } from '../src/sim/combat.ts';
import { stepPlayerPhysics } from '../src/sim/physics.ts';
import {
  applyAssistSettings,
  applyDifficultyScaling,
  createInitialSimState,
  grantAbility,
  grantAllAbilities,
  stepSim,
} from '../src/sim/step.ts';
import {
  ALL_TRINKET_IDS,
  canEquipTrinket,
  computeTrinketStats,
  getUsedTrinketSlots,
  toggleEquipTrinket,
  upgradeTrinket,
} from '../src/sim/trinkets.ts';
import { loadRoom } from '../src/sim/world.ts';

function input(overrides?: Partial<InputFrame>): InputFrame {
  return { ...createEmptyInputFrame(), ...overrides };
}

function makeArenaRoom(): RoomDef {
  const lines = [
    '##################',
    '#................#',
    '#................#',
    '#................#',
    '#..........B.....#',
    '#..........B.....#',
    '##################',
  ];
  const rows = lines.length;
  const cols = lines[0].length;
  const tiles = new Array<number>(cols * rows).fill(TILE.EMPTY);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const ch = lines[r][c];
      tiles[r * cols + c] = ch === '#' ? TILE.SOLID : ch === 'B' ? TILE.BREAKABLE : TILE.EMPTY;
    }
  }
  return {
    id: 'combat_arena',
    retailRoomId: 'r_combat',
    biomeId: 'AN',
    name: 'Combat Arena',
    cols,
    rows,
    tiles,
    spawnX: 4 * PHYSICS.TILE_SIZE,
    spawnY: 6 * PHYSICS.TILE_SIZE,
    exits: [],
    pickups: [],
    enemies: [],
    props: [],
    mapPos: { x: 0, y: 0, w: 1, h: 1 },
  };
}

function spawnDummyEnemy(state: SimState, x: number, y: number, hp = 200): EnemyState {
  const e: EnemyState = {
    id: state.nextEntityId++,
    spawnId: `dummy_${state.nextEntityId}`,
    archetype: 'bramble_crawler',
    x,
    y,
    vx: 0,
    vy: 0,
    w: 78,
    h: 64,
    hp,
    maxHp: hp,
    facing: -1,
    grounded: true,
    aiState: 'patrol',
    aiTimer: 40,
    hitFlashTicks: 0,
    burnTicks: 0,
    patrolMinX: x - 200,
    patrolMaxX: x + 200,
    alive: true,
  };
  state.enemies.push(e);
  return e;
}

function equipSingleTrinket(state: SimState, id: TrinketId, tier: 1 | 2 | 3 = 1): void {
  state.player.trinketSlotCapacity = 20;
  state.player.equippedTrinkets = [];
  state.player.ownedTrinkets[id] = tier;
  expect(toggleEquipTrinket(state, id)).toBe(true);
}

describe('4-Directional Slash, Downward Pogo, Hitstop, Flaming Vessel & Oil Vial Active-Reload', () => {
  it('supports 4-directional melee slashes, downward pogo bounce, and 3-tick hitstop', () => {
    const room = makeArenaRoom();
    const state = createInitialSimState({ seed: 11, startScreen: 'PLAYING' });
    state.player.x = 5 * PHYSICS.TILE_SIZE;
    state.player.y = 6 * PHYSICS.TILE_SIZE;
    state.player.grounded = true;
    state.player.facing = 1;

    // 1. Right slash hits enemy to the right and triggers 3-tick hitstop
    const rightEnemy = spawnDummyEnemy(state, state.player.x + 85, state.player.y, 100);
    state.player.attackBufferTicks = 10;
    stepPlayerCombat(state, room, input({ attackPressed: true }));
    expect(state.player.attackDirX).toBe(1);
    expect(state.player.attackDirY).toBe(0);
    expect(rightEnemy.hp).toBe(100 - PHYSICS.BASE_ATTACK_DMG);
    expect(state.hitstopTicks).toBe(PHYSICS.HITSTOP_TICKS);

    // 2. Left slash
    state.player.attackTicks = 0;
    state.player.attackCooldownTicks = 0;
    state.player.facing = -1;
    state.player.attackBufferTicks = 10;
    const leftEnemy = spawnDummyEnemy(state, state.player.x - 85, state.player.y, 100);
    stepPlayerCombat(state, room, input({ attackPressed: true }));
    expect(state.player.attackDirX).toBe(-1);
    expect(leftEnemy.hp).toBe(100 - PHYSICS.BASE_ATTACK_DMG);

    // 3. Up slash
    state.player.attackTicks = 0;
    state.player.attackCooldownTicks = 0;
    state.player.attackBufferTicks = 10;
    const upEnemy = spawnDummyEnemy(state, state.player.x, state.player.y - 140, 100);
    stepPlayerCombat(state, room, input({ moveY: -1, attackPressed: true }));
    expect(state.player.attackDirX).toBe(0);
    expect(state.player.attackDirY).toBe(-1);
    expect(upEnemy.hp).toBe(100 - PHYSICS.BASE_ATTACK_DMG);

    // 4. Downward midair slash pogo-bounces off enemy at -20.5 vsp and refills stamina
    state.player.attackTicks = 0;
    state.player.attackCooldownTicks = 0;
    state.player.grounded = false;
    state.player.stamina = 10;
    state.player.vy = 6;
    state.player.y = 4 * PHYSICS.TILE_SIZE;
    state.player.attackBufferTicks = 10;
    const belowEnemy = spawnDummyEnemy(state, state.player.x, state.player.y + 90, 100);
    stepPlayerCombat(state, room, input({ moveY: 1, attackPressed: true }));
    expect(state.player.attackDirY).toBe(1);
    expect(belowEnemy.hp).toBe(100 - PHYSICS.BASE_ATTACK_DMG);
    expect(state.player.vy).toBe(PHYSICS.POGO_BOUNCE_VSP);
    expect(state.player.stamina).toBe(PHYSICS.STAMINA_MAX);

    // 5. Downward slash also pogos off TILE.SPIKE hazards
    const spikeRoom: RoomDef = {
      ...room,
      tiles: room.tiles.slice(),
    };
    const spikeCol = Math.floor(state.player.x / PHYSICS.TILE_SIZE);
    const spikeRow = 5;
    spikeRoom.tiles[spikeRow * spikeRoom.cols + spikeCol] = TILE.SPIKE;
    state.enemies = [];
    state.player.attackTicks = 0;
    state.player.attackCooldownTicks = 0;
    state.player.y = spikeRow * PHYSICS.TILE_SIZE - 20;
    state.player.vy = 8;
    state.player.grounded = false;
    state.player.attackBufferTicks = 10;
    stepPlayerCombat(state, spikeRoom, input({ moveY: 1, attackPressed: true }));
    expect(state.player.vy).toBe(PHYSICS.POGO_BOUNCE_VSP);
  });

  it('tosses Flaming Vessel at (10, -15), bats midair at (20, -2), and shatters breakable walls', () => {
    const room = makeArenaRoom();
    const state = createInitialSimState({ seed: 22, startScreen: 'PLAYING' });
    grantAbility(state, 'flaming_vessel');
    state.player.x = 8.5 * PHYSICS.TILE_SIZE;
    state.player.y = 6 * PHYSICS.TILE_SIZE;
    state.player.facing = 1;
    state.player.vesselCharge = PHYSICS.VESSEL_MAX_CHARGE;

    // 1. Toss vessel -> exact launch velocity (10, -15)
    stepPlayerCombat(state, room, input({ specialPressed: true }));
    expect(state.vessels.length).toBe(1);
    expect(state.vessels[0].vx).toBe(PHYSICS.VESSEL_TOSS_VX);
    expect(state.vessels[0].vy).toBe(PHYSICS.VESSEL_TOSS_VY);
    expect(state.vessels[0].batted).toBe(false);
    expect(state.player.vesselCharge).toBe(0);
    expect(state.events.some((e) => e.type === 'vessel_throw')).toBe(true);

    // 2. Slash midair -> bats vessel to (20, -2) with 3-tick hitstop!
    state.player.attackBufferTicks = 10;
    stepPlayerCombat(state, room, input({ attackPressed: true }));
    expect(state.vessels[0].batted).toBe(true);
    expect(state.vessels[0].vx).toBe(PHYSICS.VESSEL_BAT_VX);
    expect(state.vessels[0].vy).toBe(PHYSICS.VESSEL_BAT_VY);
    expect(state.hitstopTicks).toBe(PHYSICS.HITSTOP_TICKS);
    expect(state.events.some((e) => e.type === 'vessel_bat')).toBe(true);

    // 3. Let batted vessel streak right into the TILE.BREAKABLE column (col 11, rows 4..5) -> shatters it!
    expect(getTileAt(room, state, 11, 4)).toBe(TILE.BREAKABLE);
    for (let t = 0; t < 40 && state.vessels.length > 0; t++) {
      stepPlayerCombat(state, room, input());
    }
    expect(state.events.some((e) => e.type === 'vessel_explode')).toBe(true);
    expect(getTileAt(room, state, 11, 5)).toBe(TILE.EMPTY);
    expect(state.progression.brokenWalls.some((w) => w.startsWith('combat_arena:11,'))).toBe(true);
  });

  it('validates Oil Vial DEFAULT active-reload heal +35% 360-tick Relight buff and HOLD_TO_HEAL mode', () => {
    const room = makeArenaRoom();

    // 1. DEFAULT active-reload mode
    const s = createInitialSimState({ seed: 33, startScreen: 'PLAYING' });
    grantAbility(s, 'oil_vial');
    s.player.hp = 40;
    s.player.oilVials = 2;

    // Early release (< 0.54) fails cleanly without spending vial
    stepPlayerCombat(s, room, input({ healPressed: true, healHeld: true }));
    for (let t = 0; t < 15; t++) {
      stepPlayerCombat(s, room, input({ healHeld: true }));
    }
    stepPlayerCombat(s, room, input({ healReleased: true }));
    expect(s.player.hp).toBe(40);
    expect(s.player.oilVials).toBe(2);
    expect(s.events.some((e) => e.type === 'heal_fail')).toBe(true);

    // Releasing inside golden strike zone [0.54, 0.78] (tick ~45 of 68 => progress ~0.66) succeeds!
    stepPlayerCombat(s, room, input({ healPressed: true, healHeld: true }));
    for (let t = 0; t < 44; t++) {
      stepPlayerCombat(s, room, input({ healHeld: true }));
    }
    expect(s.player.healProgress).toBeGreaterThanOrEqual(PHYSICS.HEAL_ZONE_START);
    expect(s.player.healProgress).toBeLessThanOrEqual(PHYSICS.HEAL_ZONE_END);
    stepPlayerCombat(s, room, input({ healReleased: true }));
    expect(s.player.hp).toBe(40 + Math.round(s.player.maxHp * PHYSICS.OIL_VIAL_HEAL_FRAC));
    expect(s.player.oilVials).toBe(1);
    expect(s.player.relightBuffTicks).toBe(PHYSICS.RELIGHT_BUFF_TICKS);
    expect(s.events.some((e) => e.type === 'heal_success')).toBe(true);

    // Verify +35% Relight attack buff deals Math.round(14 * 1.35) = 19 damage
    const e = spawnDummyEnemy(s, s.player.x + 80, s.player.y, 100);
    s.player.attackBufferTicks = 10;
    stepPlayerCombat(s, room, input({ attackPressed: true }));
    expect(e.hp).toBe(100 - Math.round(PHYSICS.BASE_ATTACK_DMG * PHYSICS.RELIGHT_BUFF_MULT));

    // 2. HOLD_TO_HEAL mode completes automatically after HEAL_CHANNEL_TICKS (68)
    const hold = createInitialSimState({
      seed: 34,
      startScreen: 'PLAYING',
      assist: { healingMode: 'HOLD_TO_HEAL' },
    });
    grantAbility(hold, 'oil_vial');
    hold.player.hp = 50;
    hold.player.oilVials = 2;

    stepPlayerCombat(hold, room, input({ healPressed: true, healHeld: true }));
    for (let t = 0; t < PHYSICS.HEAL_CHANNEL_TICKS; t++) {
      stepPlayerCombat(hold, room, input({ healHeld: true }));
    }
    expect(hold.player.hp).toBe(50 + Math.round(hold.player.maxHp * PHYSICS.OIL_VIAL_HEAL_FRAC));
    expect(hold.player.oilVials).toBe(1);
    expect(hold.player.relightBuffTicks).toBe(PHYSICS.RELIGHT_BUFF_TICKS);
  });
});

describe('All 32 Trinkets: Individual Mechanical Effects, Tier 1-3 Upgrades & Slot Capacity', () => {
  it('enforces Trinket slot capacity and Tier 1->3 Workshop Token upgrades', () => {
    const state = createInitialSimState({ seed: 44, startScreen: 'PLAYING' });
    state.player.trinketSlotCapacity = 3;
    state.player.ownedTrinkets.rusted_prong = 1; // cost 2
    state.player.ownedTrinkets.winged_button = 1; // cost 1
    state.player.ownedTrinkets.silver_band = 1; // cost 2
    state.player.ownedTrinkets.cobalt_ribbon = 1; // maxTier 1, cost 4

    expect(canEquipTrinket(state, 'rusted_prong')).toBe(true);
    expect(toggleEquipTrinket(state, 'rusted_prong')).toBe(true);
    expect(getUsedTrinketSlots(state)).toBe(2);

    // Cost 2 exceeds remaining 1 slot
    expect(canEquipTrinket(state, 'silver_band')).toBe(false);
    expect(toggleEquipTrinket(state, 'silver_band')).toBe(false);

    // Cost 1 fits exactly
    expect(toggleEquipTrinket(state, 'winged_button')).toBe(true);
    expect(getUsedTrinketSlots(state)).toBe(3);

    // Unequipping frees slots
    expect(toggleEquipTrinket(state, 'rusted_prong')).toBe(true);
    expect(getUsedTrinketSlots(state)).toBe(1);
    expect(toggleEquipTrinket(state, 'silver_band')).toBe(true);
    expect(getUsedTrinketSlots(state)).toBe(3);

    // Unowned trinket cannot be equipped or upgraded
    expect(canEquipTrinket(state, 'bone_keychain')).toBe(false);
    expect(upgradeTrinket(state, 'bone_keychain')).toBe(false);

    // Upgrade rusted_prong T1 -> T2 (1 token) -> T3 (2 tokens) -> capped
    state.player.workshopTokens = 3;
    expect(upgradeTrinket(state, 'rusted_prong')).toBe(true);
    expect(state.player.ownedTrinkets.rusted_prong).toBe(2);
    expect(state.player.workshopTokens).toBe(2);

    expect(upgradeTrinket(state, 'rusted_prong')).toBe(true);
    expect(state.player.ownedTrinkets.rusted_prong).toBe(3);
    expect(state.player.workshopTokens).toBe(0);

    // Max tier reached -> false
    state.player.workshopTokens = 5;
    expect(upgradeTrinket(state, 'rusted_prong')).toBe(false);
    // Max tier 1 trinket cannot upgrade
    expect(upgradeTrinket(state, 'cobalt_ribbon')).toBe(false);
  });

  it('verifies ALL 32 trinkets individually produce active mechanical stat & gameplay effects', () => {
    expect(ALL_TRINKET_IDS.length).toBe(32);
    expect(TRINKETS.length).toBe(32);
    const room = makeArenaRoom();

    // Helper for fresh playing state with all abilities
    const fresh = (): SimState => {
      const s = createInitialSimState({ seed: 555, startScreen: 'PLAYING' });
      grantAllAbilities(s);
      s.player.x = 5 * PHYSICS.TILE_SIZE;
      s.player.y = 6 * PHYSICS.TILE_SIZE;
      s.player.grounded = true;
      return s;
    };

    // 1. bone_keychain — retaliatory embers when damaged + tier scaling
    {
      const s = fresh();
      equipSingleTrinket(s, 'bone_keychain', 1);
      expect(computeTrinketStats(s).hitEmberCount).toBe(4);
      s.player.ownedTrinkets.bone_keychain = 3;
      expect(computeTrinketStats(s).hitEmberCount).toBe(8);
      damagePlayer(s, 10, -1, 'test');
      expect(s.projectiles.filter((p) => p.fromPlayer && p.kind === 'ember').length).toBe(8);
    }

    // 2. tiny_hex_idol — Oil Vial heal refills Flaming Vessel charge
    {
      const s = fresh();
      s.assist.healingMode = 'HOLD_TO_HEAL';
      equipSingleTrinket(s, 'tiny_hex_idol', 2);
      s.player.vesselCharge = 0;
      s.player.hp = 50;
      stepPlayerCombat(s, room, input({ healPressed: true, healHeld: true }));
      for (let t = 0; t < PHYSICS.HEAL_CHANNEL_TICKS; t++) {
        stepPlayerCombat(s, room, input({ healHeld: true }));
      }
      expect(s.player.vesselCharge).toBe(100);
    }

    // 3. winged_button — bonus Sparks on enemy kill + tier scaling
    {
      const base = fresh();
      const boosted = fresh();
      equipSingleTrinket(boosted, 'winged_button', 3);
      expect(computeTrinketStats(boosted).extraSparkFlat).toBe(10);
      const e1 = spawnDummyEnemy(base, 500, 500, 10);
      const e2 = spawnDummyEnemy(boosted, 500, 500, 10);
      damageEnemy(base, e1, 20, 1);
      damageEnemy(boosted, e2, 20, 1);
      expect(boosted.player.sparks).toBeGreaterThan(base.player.sparks + 9);
    }

    // 4. trappers_locket — widens Oil Vial active-reload strike zone
    {
      const s = fresh();
      equipSingleTrinket(s, 'trappers_locket', 3);
      expect(computeTrinketStats(s).healZoneHalfWidthBonus).toBeCloseTo(0.14, 5);
      // Succeed at progress ~0.46 (outside default 0.54, inside 0.54 - 0.14 = 0.40)
      s.player.hp = 50;
      stepPlayerCombat(s, room, input({ healPressed: true, healHeld: true }));
      for (let t = 0; t < 31; t++) {
        stepPlayerCombat(s, room, input({ healHeld: true }));
      }
      expect(s.player.healProgress).toBeLessThan(PHYSICS.HEAL_ZONE_START);
      stepPlayerCombat(s, room, input({ healReleased: true }));
      expect(s.player.hp).toBeGreaterThan(50);
    }

    // 5. rusted_prong — melee multiplier + high-HP bonus + tier scaling
    {
      const s = fresh();
      equipSingleTrinket(s, 'rusted_prong', 1);
      s.player.hp = 40;
      const lowHpMult = computeTrinketStats(s).attackDamageMult;
      s.player.hp = 100;
      const highHpMult = computeTrinketStats(s).attackDamageMult;
      expect(lowHpMult).toBeGreaterThan(1.1);
      expect(highHpMult).toBeGreaterThan(lowHpMult);
      s.player.ownedTrinkets.rusted_prong = 3;
      expect(computeTrinketStats(s).attackDamageMult).toBeGreaterThan(highHpMult);
    }

    // 6. twined_nails — slain enemy explodes damaging adjacent foe
    {
      const s = fresh();
      equipSingleTrinket(s, 'twined_nails', 2);
      expect(computeTrinketStats(s).deathExplosionDmg).toBe(38);
      const e1 = spawnDummyEnemy(s, 700, 1000, 10);
      const e2 = spawnDummyEnemy(s, 790, 1000, 100);
      damageEnemy(s, e1, 20, 1);
      expect(e1.alive).toBe(false);
      expect(e2.hp).toBe(100 - 38);
    }

    // 7. mothwing_scrap — stronger aerial melee bonus than ground
    {
      const s = fresh();
      equipSingleTrinket(s, 'mothwing_scrap', 2);
      s.player.grounded = true;
      const groundMult = computeTrinketStats(s).attackDamageMult;
      s.player.grounded = false;
      const airMult = computeTrinketStats(s).attackDamageMult;
      expect(airMult).toBeGreaterThan(groundMult);
    }

    // 8. cinder_molar — sliding emits scorching embers
    {
      const s = fresh();
      equipSingleTrinket(s, 'cinder_molar', 1);
      expect(computeTrinketStats(s).slideEmbers).toBe(true);
      stepPlayerPhysics(s, room, input({ slidePressed: true, moveX: 1 }));
      expect(s.projectiles.some((p) => p.fromPlayer && p.kind === 'ember')).toBe(true);
    }

    // 9. barbed_hook — flat attack bonus + downward pogo bonus
    {
      const s = fresh();
      equipSingleTrinket(s, 'barbed_hook', 3);
      s.player.attackDirY = 0;
      const flat = computeTrinketStats(s);
      expect(flat.flatAttackBonus).toBe(10);
      s.player.attackDirY = 1;
      expect(computeTrinketStats(s).attackDamageMult).toBeGreaterThan(flat.attackDamageMult);
    }

    // 10. prism_shard — overhealing extends Relight Buff beyond 360 ticks
    {
      const s = fresh();
      s.assist.healingMode = 'HOLD_TO_HEAL';
      equipSingleTrinket(s, 'prism_shard', 2);
      s.player.hp = 95; // healing 40 overheals by 35!
      stepPlayerCombat(s, room, input({ healPressed: true, healHeld: true }));
      for (let t = 0; t < PHYSICS.HEAL_CHANNEL_TICKS; t++) {
        stepPlayerCombat(s, room, input({ healHeld: true }));
      }
      expect(s.player.relightBuffTicks).toBeGreaterThan(PHYSICS.RELIGHT_BUFF_TICKS);
    }

    // 11. nacre_pendant — direct vessel explosion on foe refills vessel charge
    {
      const s = fresh();
      equipSingleTrinket(s, 'nacre_pendant', 2);
      s.player.vesselCharge = 0;
      spawnDummyEnemy(s, 700, 900, 200);
      explodeFlamingVessel(s, room, 700, 880, 42, PHYSICS.VESSEL_AOE_RADIUS);
      expect(s.player.vesselCharge).toBe(45);
    }

    // 12. bound_clasp — increases Flaming Vessel damage & charge gain
    {
      const s = fresh();
      equipSingleTrinket(s, 'bound_clasp', 3);
      const st = computeTrinketStats(s);
      expect(st.vesselDamageMult).toBeCloseTo(1.7, 5);
      expect(st.vesselChargeMult).toBeCloseTo(1.55, 5);
    }

    // 13. tarnished_coin — multiplies Spark drops across Tiers 1-3
    {
      const s = fresh();
      equipSingleTrinket(s, 'tarnished_coin', 1);
      expect(computeTrinketStats(s).sparkDropMult).toBeCloseTo(1.35, 5);
      s.player.ownedTrinkets.tarnished_coin = 3;
      expect(computeTrinketStats(s).sparkDropMult).toBeCloseTo(2.15, 5);
    }

    // 14. wax_seal — steady Spark multiplier + flat extra Sparks
    {
      const s = fresh();
      equipSingleTrinket(s, 'wax_seal', 2);
      const st = computeTrinketStats(s);
      expect(st.sparkDropMult).toBeCloseTo(1.4, 5);
      expect(st.extraSparkFlat).toBe(5);
    }

    // 15. cracked_glass — fierce melee surge at <= 50% HP
    {
      const s = fresh();
      equipSingleTrinket(s, 'cracked_glass', 3);
      s.player.hp = 100;
      const fullMult = computeTrinketStats(s).attackDamageMult;
      s.player.hp = 45;
      const lowMult = computeTrinketStats(s).attackDamageMult;
      expect(lowMult).toBeCloseTo(1.8, 5);
      expect(lowMult).toBeGreaterThan(fullMult);
    }

    // 16. silver_band — scales flat melee damage with no-hit kill streak
    {
      const s = fresh();
      equipSingleTrinket(s, 'silver_band', 2);
      s.player.noHitKillStreak = 0;
      const baseBonus = computeTrinketStats(s).flatAttackBonus;
      s.player.noHitKillStreak = 5;
      const streakBonus = computeTrinketStats(s).flatAttackBonus;
      expect(streakBonus).toBe(baseBonus + 10);
    }

    // 17. cracked_chime — refunds Vessel charge on whiffed explosion
    {
      const s = fresh();
      equipSingleTrinket(s, 'cracked_chime', 1);
      s.player.vesselCharge = 0;
      explodeFlamingVessel(s, room, 500, 500, 42, PHYSICS.VESSEL_AOE_RADIUS);
      expect(s.player.vesselCharge).toBe(45);
    }

    // 18. iron_thimble — reduces spike damage taken
    {
      const base = fresh();
      const shielded = fresh();
      equipSingleTrinket(shielded, 'iron_thimble', 3);
      expect(computeTrinketStats(shielded).spikeDamageMult).toBeCloseTo(0.15, 5);
      damagePlayer(base, PHYSICS.SPIKE_DAMAGE, -1, 'spike');
      damagePlayer(shielded, PHYSICS.SPIKE_DAMAGE, -1, 'spike');
      expect(shielded.player.hp).toBeGreaterThan(base.player.hp);
    }

    // 19. woven_tuft — Ground Slam unleashes radial ember shockwave
    {
      const s = fresh();
      equipSingleTrinket(s, 'woven_tuft', 2);
      s.player.y = 5.6 * PHYSICS.TILE_SIZE;
      s.player.grounded = false;
      s.player.slamming = true;
      s.player.vy = PHYSICS.SLAM_VSP;
      for (let t = 0; t < 10 && s.player.slamming; t++) {
        stepPlayerPhysics(s, room, input());
      }
      expect(s.projectiles.filter((p) => p.fromPlayer && p.kind === 'ember').length).toBe(8);
    }

    // 20. tin_cap — Flaming Vessel bounces off walls and grows bounceDamageMult
    {
      const s = fresh();
      equipSingleTrinket(s, 'tin_cap', 2);
      s.player.x = 16 * PHYSICS.TILE_SIZE;
      s.player.y = 3 * PHYSICS.TILE_SIZE;
      s.player.facing = 1;
      s.player.vesselCharge = PHYSICS.VESSEL_MAX_CHARGE;
      stepPlayerCombat(s, room, input({ specialPressed: true }));
      expect(s.vessels[0].bouncesLeft).toBe(2);
      for (let t = 0; t < 35; t++) {
        stepPlayerCombat(s, room, input());
        if (s.vessels[0] && s.vessels[0].bouncesLeft < 2) break;
      }
      expect(s.vessels.length).toBe(1);
      expect(s.vessels[0].bouncesLeft).toBe(1);
      expect(s.vessels[0].bounceDamageMult).toBeGreaterThan(1.0);
    }

    // 21. watchers_lens — sets revealSecrets = true
    {
      const s = fresh();
      expect(computeTrinketStats(s).revealSecrets).toBe(false);
      equipSingleTrinket(s, 'watchers_lens', 1);
      expect(computeTrinketStats(s).revealSecrets).toBe(true);
    }

    // 22. silk_spool — launches Flaming Vessel in fast slingshot arc
    {
      const s = fresh();
      equipSingleTrinket(s, 'silk_spool', 2);
      s.player.vesselCharge = PHYSICS.VESSEL_MAX_CHARGE;
      stepPlayerCombat(s, room, input({ specialPressed: true }));
      expect(s.vessels[0].slingshotBoosted).toBe(true);
      expect(s.vessels[0].vx).toBeCloseTo(PHYSICS.VESSEL_TOSS_VX * 1.75, 5);
    }

    // 23. silver_ladle — protective ward absorbs a hit while channeling Oil Vial
    {
      const s = fresh();
      equipSingleTrinket(s, 'silver_ladle', 1);
      s.player.hp = 60;
      stepPlayerCombat(s, room, input({ healPressed: true, healHeld: true }));
      expect(s.player.healBarrierActive).toBe(true);
      expect(damagePlayer(s, 30, -1, 'test')).toBe(false);
      expect(s.player.hp).toBe(60);
      expect(s.player.healBarrierActive).toBe(false);
    }

    // 24. tallow_stub — grants post-heal invulnerability ticks
    {
      const s = fresh();
      s.assist.healingMode = 'HOLD_TO_HEAL';
      equipSingleTrinket(s, 'tallow_stub', 3);
      s.player.hp = 50;
      stepPlayerCombat(s, room, input({ healPressed: true, healHeld: true }));
      for (let t = 0; t < PHYSICS.HEAL_CHANNEL_TICKS; t++) {
        stepPlayerCombat(s, room, input({ healHeld: true }));
      }
      expect(s.player.hurtInvulnTicks).toBe(150);
    }

    // 25. ember_phial — airborne Flaming Vessel drops ember trail
    {
      const s = fresh();
      equipSingleTrinket(s, 'ember_phial', 1);
      s.player.vesselCharge = PHYSICS.VESSEL_MAX_CHARGE;
      stepPlayerCombat(s, room, input({ specialPressed: true }));
      for (let t = 0; t < 10; t++) {
        stepPlayerCombat(s, room, input());
      }
      expect(s.projectiles.some((p) => p.fromPlayer && p.kind === 'ember')).toBe(true);
    }

    // 26. brass_compass — chimes in rooms containing uncollected pickups
    {
      const s = createInitialSimState({ seed: 556, startScreen: 'PLAYING' });
      equipSingleTrinket(s, 'brass_compass', 1);
      expect(computeTrinketStats(s).compassActive).toBe(true);
      loadRoom(s, 'r_Well_01');
      s.tick = 119;
      const evs = stepSim(s, input());
      expect(evs.some((e) => e.type === 'compass_chime')).toBe(true);
    }

    // 27. gilt_needle — summons orbiting needles below 35% HP that intercept enemy projectiles
    {
      const s = fresh();
      equipSingleTrinket(s, 'gilt_needle', 3);
      s.player.hp = 100;
      expect(computeTrinketStats(s).orbitingNeedles).toBe(0);
      s.player.hp = 30;
      expect(computeTrinketStats(s).orbitingNeedles).toBe(4);
      // Place enemy projectile right on first needle orbit coordinate (angle = tick*0.11)
      const angle = s.tick * 0.11;
      const nx = s.player.x + Math.cos(angle) * 96;
      const ny = s.player.y - PHYSICS.PLAYER_H * 0.5 + Math.sin(angle) * 96;
      s.projectiles.push({
        id: s.nextEntityId++,
        fromPlayer: false,
        kind: 'orb',
        x: nx,
        y: ny,
        vx: 0,
        vy: 0,
        radius: 16,
        damage: 10,
        lifeTicks: 50,
        tint: '#f00',
      });
      stepPlayerCombat(s, room, input());
      expect(s.projectiles.length).toBe(0);
    }

    // 28. cicada_wing — extends Feather Hover duration
    {
      const s = fresh();
      equipSingleTrinket(s, 'cicada_wing', 3);
      expect(computeTrinketStats(s).hoverBonusTicks).toBe(48);
      stepPlayerPhysics(s, room, input());
      expect(s.player.hoverTicksLeft).toBe(PHYSICS.BASE_HOVER_TICKS + 48);
    }

    // 29. briar_pin — doubles next strike after 240 ticks without swinging
    {
      const s = fresh();
      equipSingleTrinket(s, 'briar_pin', 1);
      s.player.ticksSinceAttack = PHYSICS.HAIR_PIN_WAIT_TICKS;
      expect(computeTrinketStats(s).hairPinReady).toBe(true);
      const e = spawnDummyEnemy(s, s.player.x + 80, s.player.y, 100);
      s.player.attackBufferTicks = 10;
      stepPlayerCombat(s, room, input({ attackPressed: true }));
      expect(e.hp).toBe(100 - PHYSICS.BASE_ATTACK_DMG * 2);
      // After swing finishes, ticksSinceAttack resets -> hairPinReady becomes false
      for (let t = 0; t < PHYSICS.ATTACK_DURATION_TICKS; t++) {
        stepPlayerCombat(s, room, input());
      }
      expect(computeTrinketStats(s).hairPinReady).toBe(false);
    }

    // 30. cobalt_ribbon — auto-spends Oil Vial to survive lethal blow
    {
      const s = fresh();
      equipSingleTrinket(s, 'cobalt_ribbon', 1);
      s.player.hp = 10;
      s.player.oilVials = 2;
      damagePlayer(s, 50, -1, 'lethal_test');
      expect(s.screen).toBe('PLAYING');
      expect(s.player.hp).toBe(Math.round(s.player.maxHp * PHYSICS.OIL_VIAL_HEAL_FRAC));
      expect(s.player.oilVials).toBe(1);
      expect(s.events.some((e) => e.type === 'trinket_proc' && e.tag === 'cobalt_ribbon')).toBe(true);
    }

    // 31. porcelain_head — extends melee reach to hit distant foe outside base range
    {
      const base = fresh();
      const long = fresh();
      equipSingleTrinket(long, 'porcelain_head', 3);
      expect(computeTrinketStats(long).attackReachMult).toBeCloseTo(1.56, 5);
      // Enemy centered 210px to the right (hitbox starts at 171px > base range 138px, < 138*1.56 = 215px)
      const eBase = spawnDummyEnemy(base, base.player.x + 210, base.player.y, 100);
      const eLong = spawnDummyEnemy(long, long.player.x + 210, long.player.y, 100);
      base.player.attackBufferTicks = 10;
      long.player.attackBufferTicks = 10;
      stepPlayerCombat(base, room, input({ attackPressed: true }));
      stepPlayerCombat(long, room, input({ attackPressed: true }));
      expect(eBase.hp).toBe(100);
      expect(eLong.hp).toBe(100 - PHYSICS.BASE_ATTACK_DMG);
    }

    // 32. singed_lace — sprinting at top speed drops trailing embers
    {
      const s = fresh();
      equipSingleTrinket(s, 'singed_lace', 2);
      s.player.runHoldTicks = 90;
      s.player.currentMoveCap = PHYSICS.RUN_SP;
      s.player.vx = PHYSICS.RUN_SP;
      s.tick = 16; // tick % 8 === 0
      stepPlayerPhysics(s, room, input({ moveX: 1 }));
      expect(s.projectiles.some((p) => p.fromPlayer && p.kind === 'ember')).toBe(true);
    }
  });
});

describe('Difficulty Modes (EASY/NORMAL/HARD) & Assist Multipliers', () => {
  it('scales incoming damage and boss HP across EASY, NORMAL, HARD', () => {
    const easy = createInitialSimState({ seed: 71, difficulty: 'EASY', startScreen: 'PLAYING' });
    const norm = createInitialSimState({ seed: 71, difficulty: 'NORMAL', startScreen: 'PLAYING' });
    const hard = createInitialSimState({ seed: 71, difficulty: 'HARD', startScreen: 'PLAYING' });

    damagePlayer(easy, 20, -1, 'hit');
    damagePlayer(norm, 20, -1, 'hit');
    damagePlayer(hard, 20, -1, 'hit');

    expect(100 - easy.player.hp).toBe(15); // 20 * 0.75
    expect(100 - norm.player.hp).toBe(20); // 20 * 1.0
    expect(100 - hard.player.hp).toBe(27); // 20 * 1.35

    // applyDifficultyScaling updates active boss HP dynamically
    loadRoom(norm, 'AC_AQ_05');
    expect(norm.boss?.maxHp).toBe(1100);
    applyDifficultyScaling(norm, 'EASY');
    expect(norm.boss?.maxHp).toBe(900);
    applyDifficultyScaling(norm, 'HARD');
    expect(norm.boss?.maxHp).toBe(1200);
  });

  it('applies Assist attackMultiplier, damageReceivedMultiplier, and extraMaxHealth', () => {
    const state = createInitialSimState({ seed: 82, startScreen: 'PLAYING' });
    const room = ROOM_MAP['r_Well_01'];

    // extraMaxHealth: +40 HP
    applyAssistSettings(state, {
      attackMultiplier: 2.0,
      damageReceivedMultiplier: 0.25,
      extraMaxHealth: true,
    });
    expect(state.player.maxHp).toBe(PHYSICS.BASE_MAX_HP + PHYSICS.EXTRA_HEALTH_BONUS);
    expect(state.player.hp).toBe(140);

    // attackMultiplier 2.0 doubles melee damage (14 -> 28)
    const e = spawnDummyEnemy(state, state.player.x + 80, state.player.y, 100);
    state.player.attackBufferTicks = 10;
    stepPlayerCombat(state, room, input({ attackPressed: true }));
    expect(e.hp).toBe(100 - PHYSICS.BASE_ATTACK_DMG * 2);

    // damageReceivedMultiplier 0.25 quarters incoming damage (20 -> 5)
    damagePlayer(state, 20, -1, 'assist_test');
    expect(state.player.hp).toBe(135);

    // Turning off extraMaxHealth restores maxHp to 100 and clamps hp
    applyAssistSettings(state, { extraMaxHealth: false });
    expect(state.player.maxHp).toBe(PHYSICS.BASE_MAX_HP);
    expect(state.player.hp).toBe(100);
  });
});
