import { describe, expect, it } from 'vitest';
import {
  createEmptyInputFrame,
  PHYSICS,
  TILE,
  type InputFrame,
  type RoomDef,
  type SimState,
} from '../src/contracts/index.ts';
import { moveEntitySwept } from '../src/sim/collision.ts';
import { damagePlayer } from '../src/sim/combat.ts';
import { hashSimState } from '../src/sim/hash.ts';
import { stepPlayerPhysics } from '../src/sim/physics.ts';
import { nextRandom, nextRandomInt, nextRandomRange } from '../src/sim/prng.ts';
import { createInitialSimState, grantAbility, grantAllAbilities, stepSim } from '../src/sim/step.ts';
import { loadRoom } from '../src/sim/world.ts';

function input(overrides?: Partial<InputFrame>): InputFrame {
  return { ...createEmptyInputFrame(), ...overrides };
}

function makeTestRoom(lines: string[], overrides?: Partial<RoomDef>): RoomDef {
  const rows = lines.length;
  const cols = lines[0].length;
  const charMap: Record<string, number> = {
    '.': TILE.EMPTY,
    '#': TILE.SOLID,
    '-': TILE.ONEWAY,
    '^': TILE.SPIKE,
    N: TILE.NET,
    B: TILE.BREAKABLE,
    '~': TILE.WATER,
    W: TILE.WIND_UP,
    C: TILE.CRUMBLE,
    G: TILE.GOLDEN_GATE,
    S: TILE.SECRET_WALL,
    P: TILE.BOUNCE_PAD,
    D: TILE.BOSS_GATE,
  };
  const tiles = new Array<number>(cols * rows);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      tiles[r * cols + c] = charMap[lines[r][c]] ?? TILE.EMPTY;
    }
  }
  return {
    id: 'test_room',
    retailRoomId: 'r_test',
    biomeId: 'r_Well',
    name: 'Test Chamber',
    cols,
    rows,
    tiles,
    spawnX: PHYSICS.TILE_SIZE * 3,
    spawnY: (rows - 1) * PHYSICS.TILE_SIZE,
    exits: [],
    pickups: [],
    enemies: [],
    props: [],
    mapPos: { x: 0, y: 0, w: 1, h: 1 },
    ...overrides,
  };
}

function makePlayingState(seed = 42): SimState {
  return createInitialSimState({ seed, difficulty: 'NORMAL', startScreen: 'PLAYING' });
}

describe('PRNG & FNV-1a State Hashing Determinism', () => {
  it('Mulberry32 PRNG produces bit-identical sequences per seed and respects bounds', () => {
    const a = makePlayingState(1337);
    const b = makePlayingState(1337);
    const c = makePlayingState(7331);

    const seqA: number[] = [];
    const seqB: number[] = [];
    const seqC: number[] = [];

    for (let i = 0; i < 40; i++) {
      const ra = nextRandom(a);
      const rb = nextRandom(b);
      const rc = nextRandom(c);
      expect(ra).toBeGreaterThanOrEqual(0);
      expect(ra).toBeLessThan(1);
      seqA.push(ra);
      seqB.push(rb);
      seqC.push(rc);
    }

    expect(seqA).toEqual(seqB);
    expect(seqA).not.toEqual(seqC);

    for (let i = 0; i < 50; i++) {
      const ri = nextRandomInt(a, 3, 9);
      expect(ri).toBeGreaterThanOrEqual(3);
      expect(ri).toBeLessThanOrEqual(9);
      expect(Number.isInteger(ri)).toBe(true);

      const rr = nextRandomRange(a, -5.5, 12.5);
      expect(rr).toBeGreaterThanOrEqual(-5.5);
      expect(rr).toBeLessThan(12.5);
    }
  });

  it('FNV-1a hashSimState is deterministic and sensitive to authoritative state mutations', () => {
    const s1 = makePlayingState(9001);
    const s2 = makePlayingState(9001);
    const h1 = hashSimState(s1);
    const h2 = hashSimState(s2);

    expect(h1).toMatch(/^[0-9a-f]{8}$/);
    expect(h1).toBe(h2);

    for (let t = 0; t < 30; t++) {
      stepSim(s1, input({ moveX: 1, jumpPressed: t === 5, jumpHeld: t >= 5 && t < 15 }));
      stepSim(s2, input({ moveX: 1, jumpPressed: t === 5, jumpHeld: t >= 5 && t < 15 }));
    }
    expect(hashSimState(s1)).toBe(hashSimState(s2));

    // Mutating authoritative position must alter hash
    const beforeMut = hashSimState(s1);
    s1.player.x += 1;
    expect(hashSimState(s1)).not.toBe(beforeMut);
  });
});

describe('Movement, Run-Ramp, Jump, Variable Cut, Coyote & Jump Buffer', () => {
  it('enforces walk->sprint 30-tick ramp (10 -> 16) and ground friction stop deadzone', () => {
    const state = makePlayingState(101);
    const flatRoom = makeTestRoom([
      '########################',
      '#......................#',
      '#......................#',
      '#......................#',
      '#......................#',
      '########################',
    ]);
    state.player.x = PHYSICS.TILE_SIZE * 2;
    state.player.y = 5 * PHYSICS.TILE_SIZE;
    state.player.grounded = true;

    // First 30 ticks stay capped at WALK_SP = 10
    for (let t = 1; t <= 30; t++) {
      stepPlayerPhysics(state, flatRoom, input({ moveX: 1 }));
      expect(state.player.currentMoveCap).toBeCloseTo(PHYSICS.WALK_SP, 5);
      expect(state.player.vx).toBeLessThanOrEqual(PHYSICS.WALK_SP + 1e-6);
    }
    expect(state.player.vx).toBeCloseTo(10, 5);

    // Ticks 31..95 ramp up to RUN_SP = 16 at +0.1/tick
    for (let t = 0; t < 65; t++) {
      stepPlayerPhysics(state, flatRoom, input({ moveX: 1 }));
    }
    expect(state.player.currentMoveCap).toBeCloseTo(PHYSICS.RUN_SP, 5);
    expect(state.player.vx).toBeCloseTo(16, 5);

    // Releasing input decelerates smoothly and stops cleanly below STOP_DEADZONE
    stepPlayerPhysics(state, flatRoom, input());
    expect(state.player.vx).toBeCloseTo(16 * PHYSICS.GROUND_FRICTION, 3);
    expect(state.player.runHoldTicks).toBe(0);
    expect(state.player.currentMoveCap).toBe(PHYSICS.WALK_SP);
  });

  it('applies exact -25 jump impulse and 0.55 variable jump height cut', () => {
    const fullJump = makePlayingState(202);
    const cutJump = makePlayingState(202);
    const room = makeTestRoom([
      '############',
      '#..........#',
      '#..........#',
      '#..........#',
      '#..........#',
      '#..........#',
      '############',
    ]);
    for (const s of [fullJump, cutJump]) {
      s.player.x = PHYSICS.TILE_SIZE * 4;
      s.player.y = 6 * PHYSICS.TILE_SIZE;
      s.player.grounded = true;
    }

    // Tick 1: Jump pressed -> vy = -25 + GRV (0.65) = -24.35
    stepPlayerPhysics(fullJump, room, input({ jumpPressed: true, jumpHeld: true }));
    stepPlayerPhysics(cutJump, room, input({ jumpPressed: true, jumpHeld: true }));
    expect(fullJump.player.vy).toBeCloseTo(PHYSICS.JUMP_IMPULSE + PHYSICS.GRV, 5);

    // Tick 2: Cut jump releases early -> vy *= 0.55 then + GRV
    const preCutVy = cutJump.player.vy;
    stepPlayerPhysics(fullJump, room, input({ jumpHeld: true }));
    stepPlayerPhysics(cutJump, room, input({ jumpReleased: true }));
    expect(cutJump.player.jumpCutApplied).toBe(true);
    expect(cutJump.player.vy).toBeCloseTo(preCutVy * PHYSICS.CUT_JUMP + PHYSICS.GRV, 5);

    // Track apex heights
    let fullMinY = fullJump.player.y;
    let cutMinY = cutJump.player.y;
    for (let t = 0; t < 50; t++) {
      stepPlayerPhysics(fullJump, room, input({ jumpHeld: true }));
      stepPlayerPhysics(cutJump, room, input());
      fullMinY = Math.min(fullMinY, fullJump.player.y);
      cutMinY = Math.min(cutMinY, cutJump.player.y);
    }
    // Lower Y means higher jump apex
    expect(fullMinY).toBeLessThan(cutMinY - 120);
  });

  it('honors 8-tick coyote time and 9-tick pre-landing jump buffer', () => {
    const room = makeTestRoom([
      '############',
      '#..........#',
      '#..........#',
      '#..........#',
      '#...---....#',
      '#..........#',
      '############',
    ]);

    // 1. Coyote time = 8 ticks
    const coyoteOk = makePlayingState(301);
    coyoteOk.player.x = PHYSICS.TILE_SIZE * 6.5;
    coyoteOk.player.y = 4 * PHYSICS.TILE_SIZE;
    coyoteOk.player.grounded = true;
    coyoteOk.player.coyoteTicks = PHYSICS.COYOTE_TICKS;

    // Step off platform cleanly (move right into open air)
    coyoteOk.player.x = PHYSICS.TILE_SIZE * 7.5;
    coyoteOk.player.grounded = false;
    // Wait 6 airborne ticks (coyoteTicks decrements from 8 -> 2; on tick 7 it decrements to 1 > 0)
    for (let t = 0; t < 6; t++) {
      stepPlayerPhysics(coyoteOk, room, input());
    }
    expect(coyoteOk.player.coyoteTicks).toBe(2);
    // Press jump while coyoteTicks is still active -> coyote jump succeeds!
    stepPlayerPhysics(coyoteOk, room, input({ jumpPressed: true, jumpHeld: true }));
    expect(coyoteOk.player.vy).toBeCloseTo(PHYSICS.JUMP_IMPULSE + PHYSICS.GRV, 5);

    // Expired coyote (>8 ticks) fails to jump midair
    const coyoteExpired = makePlayingState(302);
    coyoteExpired.player.x = PHYSICS.TILE_SIZE * 7.5;
    coyoteExpired.player.y = 2.5 * PHYSICS.TILE_SIZE;
    coyoteExpired.player.grounded = false;
    coyoteExpired.player.coyoteTicks = PHYSICS.COYOTE_TICKS;
    for (let t = 0; t < 9; t++) {
      stepPlayerPhysics(coyoteExpired, room, input());
    }
    expect(coyoteExpired.player.coyoteTicks).toBe(0);
    const vyBefore = coyoteExpired.player.vy;
    stepPlayerPhysics(coyoteExpired, room, input({ jumpPressed: true, jumpHeld: true }));
    expect(coyoteExpired.player.vy).toBeGreaterThan(vyBefore);

    // 2. Jump buffer = 9 ticks
    const buf = makePlayingState(303);
    buf.player.x = PHYSICS.TILE_SIZE * 5;
    buf.player.y = 6 * PHYSICS.TILE_SIZE - 80;
    buf.player.vy = 14;
    buf.player.grounded = false;
    buf.player.coyoteTicks = 0;

    // Press jump midair several ticks before touching the floor
    stepPlayerPhysics(buf, room, input({ jumpPressed: true, jumpHeld: true }));
    expect(buf.player.jumpBufferTicks).toBe(PHYSICS.JUMP_BUFFER_TICKS);

    let jumpedOnLanding = false;
    for (let t = 0; t < 8; t++) {
      stepPlayerPhysics(buf, room, input({ jumpHeld: true }));
      if (buf.events.some((e) => e.type === 'jump')) {
        jumpedOnLanding = true;
        break;
      }
    }
    expect(jumpedOnLanding).toBe(true);
    expect(buf.player.vy).toBeLessThan(-20);
  });
});

describe('Slide, Wall-Climb/Jump, Hover, Wind Ride, Bubble Flight, Slingshot, Slam->Soar, Water Vessel & Tunneling', () => {
  it('enforces Shadow Slide 20-tick invulnerability and 28-tick dodge cooldown', () => {
    const state = makePlayingState(401);
    grantAbility(state, 'slide');
    const room = makeTestRoom([
      '################',
      '#..............#',
      '#..............#',
      '################',
    ]);
    state.player.x = PHYSICS.TILE_SIZE * 2;
    state.player.y = 3 * PHYSICS.TILE_SIZE;
    state.player.grounded = true;

    stepPlayerPhysics(state, room, input({ slidePressed: true, moveX: 1 }));
    expect(state.player.slideInvulnTicks).toBe(PHYSICS.SLIDE_INVULN_TICKS);
    expect(state.player.dodgeCooldownTicks).toBe(PHYSICS.DODGE_COOLDOWN_TICKS);
    expect(state.player.vx).toBeCloseTo(PHYSICS.SLIDE_SPEED, 5);

    // Invulnerable to damage during slideInvulnTicks
    const hpBefore = state.player.hp;
    expect(damagePlayer(state, 25, -1, 'test')).toBe(false);
    expect(state.player.hp).toBe(hpBefore);

    // Step 20 ticks: slide finishes and invulnerability expires, but cooldown remains > 0
    for (let t = 0; t < 20; t++) {
      stepPlayerPhysics(state, room, input());
    }
    expect(state.player.slideInvulnTicks).toBe(0);
    expect(state.player.dodgeCooldownTicks).toBe(8);

    // Trying to slide during cooldown is blocked on that tick (and buffered via SLIDE_BUFFER_TICKS=13)
    const slideEventsBefore = state.events.filter((e) => e.type === 'slide').length;
    stepPlayerPhysics(state, room, input({ slidePressed: true }));
    expect(state.events.filter((e) => e.type === 'slide').length).toBe(slideEventsBefore);
    expect(state.player.slideBufferTicks).toBe(PHYSICS.SLIDE_BUFFER_TICKS);

    // Advance remaining 7 cooldown ticks -> buffered slide fires cleanly the instant cooldown reaches 0!
    for (let t = 0; t < 7; t++) {
      stepPlayerPhysics(state, room, input());
    }
    expect(state.events.filter((e) => e.type === 'slide').length).toBe(slideEventsBefore + 1);
    expect(state.player.dodgeCooldownTicks).toBe(PHYSICS.DODGE_COOLDOWN_TICKS);
  });

  it('drains 70 stamina while wall-climbing and permits zero-stamina wall-jump (-23 / ±8)', () => {
    const state = makePlayingState(501);
    grantAbility(state, 'climb');
    const wallRoom = makeTestRoom([
      '##########',
      '#........#',
      '#........#',
      '#........#',
      '#........#',
      '#........#',
      '#........#',
      '##########',
    ]);
    // Place Cinder airborne pressed flush against right wall (col 9)
    state.player.x = 9 * PHYSICS.TILE_SIZE - PHYSICS.PLAYER_W / 2;
    state.player.y = 5 * PHYSICS.TILE_SIZE;
    state.player.grounded = false;
    state.player.coyoteTicks = 0;
    state.player.onWallDir = 1;
    state.player.stamina = PHYSICS.STAMINA_MAX;

    // Climb for 70 ticks -> drains stamina from 70 to 0
    for (let t = 0; t < PHYSICS.STAMINA_MAX; t++) {
      stepPlayerPhysics(state, wallRoom, input({ moveX: 1, moveY: -1 }));
    }
    expect(state.player.stamina).toBe(0);
    expect(state.player.climbing).toBe(false);

    // Even at 0 stamina, pressing jump triggers crisp wall-jump (-23, -8)
    state.player.x = 9 * PHYSICS.TILE_SIZE - PHYSICS.PLAYER_W / 2;
    state.player.onWallDir = 1;
    stepPlayerPhysics(state, wallRoom, input({ jumpPressed: true, jumpHeld: true }));
    expect(state.player.vy).toBeCloseTo(PHYSICS.WALL_JUMP_VSP + PHYSICS.GRV, 5);
    expect(state.player.vx).toBeCloseTo(-PHYSICS.WALL_JUMP_HSP, 5);
    expect(state.player.facing).toBe(-1);
    expect(state.player.hoverJumpFixTicks).toBe(PHYSICS.HOVER_JUMP_FIX_TICKS);
    expect(state.events.some((e) => e.type === 'wall_jump')).toBe(true);

    // Endless Climb preserves full 70 stamina
    grantAbility(state, 'endless_climb');
    state.player.x = 9 * PHYSICS.TILE_SIZE - PHYSICS.PLAYER_W / 2;
    state.player.y = 5 * PHYSICS.TILE_SIZE;
    state.player.onWallDir = 1;
    state.player.hoverJumpFixTicks = 0;
    state.player.stamina = PHYSICS.STAMINA_MAX;
    for (let t = 0; t < 20; t++) {
      stepPlayerPhysics(state, wallRoom, input({ moveX: 1, moveY: -1 }));
    }
    expect(state.player.stamina).toBe(PHYSICS.STAMINA_MAX);
  });

  it('supports Hover (20 ticks + feather bonus), Wind Ride updrafts, and Bubble Flight', () => {
    const hoverRoom = makeTestRoom([
      '############',
      '#..........#',
      '#..........#',
      '#..........#',
      '#..........#',
      '#..........#',
      '#..........#',
      '############',
    ]);
    const hs = makePlayingState(601);
    grantAbility(hs, 'hover');
    hs.player.x = PHYSICS.TILE_SIZE * 5;
    hs.player.y = PHYSICS.TILE_SIZE * 2;
    hs.player.vy = 2;
    hs.player.grounded = false;
    hs.player.coyoteTicks = 0;
    hs.player.hoverDelayTicks = PHYSICS.HOVER_DELAY_TICKS;
    hs.player.hoverTicksLeft = PHYSICS.BASE_HOVER_TICKS;

    // 5 delay ticks before hover engages
    for (let t = 0; t < PHYSICS.HOVER_DELAY_TICKS; t++) {
      stepPlayerPhysics(hs, hoverRoom, input({ jumpHeld: true }));
      expect(hs.player.hovering).toBe(false);
    }
    // Next 20 ticks actively hover with vy clamped <= HOVER_MAX_VSP (1.35)
    for (let t = 0; t < PHYSICS.BASE_HOVER_TICKS; t++) {
      stepPlayerPhysics(hs, hoverRoom, input({ jumpHeld: true }));
      expect(hs.player.hovering).toBe(true);
      expect(hs.player.vy).toBeLessThanOrEqual(PHYSICS.HOVER_MAX_VSP + 1e-6);
    }
    expect(hs.player.hoverTicksLeft).toBe(0);

    // Wind Ride inside TILE.WIND_UP lifts upward
    const windRoom = makeTestRoom([
      '##########',
      '#...WW...#',
      '#...WW...#',
      '#...WW...#',
      '#...WW...#',
      '##########',
    ]);
    const ws = makePlayingState(602);
    grantAbility(ws, 'wind_ride');
    ws.player.x = 4.5 * PHYSICS.TILE_SIZE;
    ws.player.y = 4.5 * PHYSICS.TILE_SIZE;
    ws.player.grounded = false;
    ws.player.inWind = true;
    const startY = ws.player.y;
    for (let t = 0; t < 20; t++) {
      stepPlayerPhysics(ws, windRoom, input({ jumpHeld: true }));
    }
    expect(ws.player.vy).toBeLessThan(0);
    expect(ws.player.vy).toBeGreaterThanOrEqual(PHYSICS.WIND_MAX_UP_VSP - 1e-6);
    expect(ws.player.y).toBeLessThan(startY - 80);

    // Bubble Flight bounces at -22 and grants 90 ticks of buoyant flight
    const bs = makePlayingState(603);
    bs.player.x = 5 * PHYSICS.TILE_SIZE;
    bs.player.y = 4 * PHYSICS.TILE_SIZE;
    bs.player.vy = 2;
    bs.player.grounded = false;
    bs.bubbles = [
      {
        id: 99,
        x: bs.player.x,
        y: bs.player.y - PHYSICS.PLAYER_H * 0.5,
        baseX: bs.player.x,
        baseY: bs.player.y - PHYSICS.PLAYER_H * 0.5,
        phase: 0,
        respawnTicks: 0,
      },
    ];
    stepPlayerPhysics(bs, hoverRoom, input());
    expect(bs.player.vy).toBe(PHYSICS.BUBBLE_BOUNCE_VSP);
    expect(bs.player.bubbleFlightTicks).toBe(PHYSICS.BUBBLE_FLIGHT_TICKS);
    expect(bs.bubbles[0].respawnTicks).toBeGreaterThan(0);
  });

  it('executes Matchstick Slingshot & Wall-Sling springboarding at -26.5 vsp', () => {
    const room = makeTestRoom([
      '############',
      '#..........#',
      '#..........#',
      '#..........#',
      '#..........#',
      '############',
    ]);

    // 1. Standard Slingshot fire -> stick -> springboard (within SLINGSHOT_MAX_RANGE = 960)
    const s = makePlayingState(701);
    grantAbility(s, 'slingshot');
    s.player.x = 7 * PHYSICS.TILE_SIZE;
    s.player.y = 5 * PHYSICS.TILE_SIZE;
    s.player.grounded = true;

    stepPlayerPhysics(s, room, input({ slingshotHeld: true, aimAngle: 0 }));
    expect(s.player.slingshotAiming).toBe(true);
    stepPlayerPhysics(s, room, input({ slingshotReleased: true }));
    expect(s.matchstick.active).toBe(true);
    expect(s.events.some((e) => e.type === 'slingshot_fire')).toBe(true);

    // Advance until embedded in right wall (col 11)
    for (let t = 0; t < 60 && s.matchstick.flying; t++) {
      stepPlayerPhysics(s, room, input());
    }
    expect(s.matchstick.active).toBe(true);
    expect(s.matchstick.flying).toBe(false);
    expect(s.events.some((e) => e.type === 'slingshot_stick')).toBe(true);

    // Position Cinder next to stuck perch and press jump -> launches at -26.5 (+ float gravity 0.42)
    s.player.x = s.matchstick.x - 24;
    s.player.y = s.matchstick.y + 10;
    s.player.grounded = false;
    s.player.coyoteTicks = 0;
    stepPlayerPhysics(s, room, input({ jumpPressed: true, jumpHeld: true }));
    expect(s.events.some((e) => e.type === 'slingshot_spring')).toBe(true);
    expect(s.player.vy).toBeCloseTo(PHYSICS.SLINGSHOT_LAUNCH_VSP + PHYSICS.SLINGSHOT_FLOAT_GRV, 4);
    expect(s.matchstick.active).toBe(false);

    // 2. Wall-Sling while wall-climbing -> sticks immediately -> springboards at -26.5
    const ws = makePlayingState(702);
    grantAbility(ws, 'climb');
    grantAbility(ws, 'wall_sling');
    ws.player.x = 11 * PHYSICS.TILE_SIZE - PHYSICS.PLAYER_W / 2;
    ws.player.y = 4 * PHYSICS.TILE_SIZE;
    ws.player.grounded = false;
    ws.player.coyoteTicks = 0;
    ws.player.onWallDir = 1;
    ws.player.climbing = true;

    stepPlayerPhysics(ws, room, input({ moveX: 1, slingshotPressed: true }));
    expect(ws.matchstick.active).toBe(true);
    expect(ws.matchstick.flying).toBe(false);
    expect(ws.events.some((e) => e.type === 'slingshot_stick' && e.tag === 'wall_sling')).toBe(true);

    // Wait 1 tick so lifeTicks < 479, then jump off the wall-slung matchstick
    // (Note: uses jumpPressed tap without holding into wall to avoid same-tick wantsWallClimb re-grab)
    stepPlayerPhysics(ws, room, input({ moveX: 1 }));
    stepPlayerPhysics(ws, room, input({ jumpPressed: true, jumpHeld: false }));
    expect(ws.events.some((e) => e.type === 'slingshot_spring')).toBe(true);
    expect(ws.player.vy).toBeCloseTo(PHYSICS.SLINGSHOT_LAUNCH_VSP + PHYSICS.SLINGSHOT_FLOAT_GRV, 4);
  });

  it('executes Ground Slam (30) -> Soar (-22) on Jump-hold and cancels Soar on release', () => {
    const room = makeTestRoom([
      '##########',
      '#........#',
      '#........#',
      '#........#',
      '#........#',
      '#........#',
      '##########',
    ]);
    const state = makePlayingState(801);
    grantAbility(state, 'ground_slam_soar');
    state.player.x = 5 * PHYSICS.TILE_SIZE;
    state.player.y = 4.5 * PHYSICS.TILE_SIZE;
    state.player.grounded = false;
    state.player.coyoteTicks = 0;

    // Initiate Ground Slam with Down + Attack midair
    stepPlayerPhysics(state, room, input({ moveY: 1, attackPressed: true }));
    expect(state.player.slamming).toBe(true);
    expect(state.player.vy).toBe(PHYSICS.SLAM_VSP);

    // Fall into floor while holding Jump -> triggers slam_impact + soar_start (-22)
    let soared = false;
    for (let t = 0; t < 20; t++) {
      stepPlayerPhysics(state, room, input({ jumpHeld: true }));
      if (state.player.soaring) {
        soared = true;
        break;
      }
    }
    expect(soared).toBe(true);
    expect(state.player.vy).toBe(PHYSICS.SOAR_VSP);
    expect(state.events.some((e) => e.type === 'slam_impact')).toBe(true);
    expect(state.events.some((e) => e.type === 'soar_start')).toBe(true);

    // Releasing Jump mid-soar cancels Soar cleanly
    stepPlayerPhysics(state, room, input({ jumpHeld: false }));
    expect(state.player.soaring).toBe(false);
  });

  it('boards Water Vessel at docks, steers in 2D, and fires explosive Torpedoes', () => {
    const state = makePlayingState(901);
    grantAllAbilities(state);
    loadRoom(state, 'AD_01');
    // Move to the water vessel dock in AD_01 (prop_AD01_dock)
    const dockRoom = state.roomId;
    expect(dockRoom).toBe('AD_01');

    // Step interact at dock coordinates
    loadRoom(state, 'AC_AQ_01');
    // prop_ACAQ01_dock is at cx(4), fy(8)
    state.player.x = Math.round(4.5 * PHYSICS.TILE_SIZE);
    state.player.y = 8 * PHYSICS.TILE_SIZE;
    stepSim(state, input({ interactPressed: true }));
    expect(state.player.ridingWaterVessel).toBe(true);

    // Steer horizontally on skiff
    for (let t = 0; t < 15; t++) {
      stepSim(state, input({ moveX: 1 }));
    }
    expect(state.player.vx).toBeGreaterThan(8);
    expect(state.player.vx).toBeLessThanOrEqual(PHYSICS.WATER_VESSEL_SPEED + 0.1);

    // Fire Torpedo
    stepSim(state, input({ specialPressed: true }));
    const torpedo = state.projectiles.find((pr) => pr.kind === 'torpedo');
    expect(torpedo).toBeDefined();
    expect(Math.abs(torpedo!.vx)).toBe(PHYSICS.TORPEDO_SPEED);
    expect(torpedo!.damage).toBe(PHYSICS.TORPEDO_DMG);
    expect(state.player.torpedoCooldownTicks).toBe(PHYSICS.TORPEDO_COOLDOWN_TICKS);

    // Jump disembarks
    stepSim(state, input({ jumpPressed: true }));
    expect(state.player.ridingWaterVessel).toBe(false);
  });

  it('prevents floor tunneling at terminal downward speed vy = 35 (MAX_VSP)', () => {
    const thinFloorRoom = makeTestRoom([
      '##########',
      '#........#',
      '#........#',
      '#........#',
      '##########',
      '#........#',
      '#........#',
      '##########',
    ]);
    const state = makePlayingState(1001);
    state.player.x = 5 * PHYSICS.TILE_SIZE;
    state.player.y = 4 * PHYSICS.TILE_SIZE - 5;
    state.player.vx = 0;
    state.player.vy = PHYSICS.MAX_VSP; // 35 px/tick > MAX_SWEEP_STEP (16)

    const res = moveEntitySwept(
      thinFloorRoom,
      state,
      state.player,
      PHYSICS.PLAYER_W / 2,
      PHYSICS.PLAYER_H,
      { isPlayer: true },
    );
    expect(res.grounded).toBe(true);
    expect(state.player.y).toBe(4 * PHYSICS.TILE_SIZE);
    expect(state.player.vy).toBe(0);

    // Also test thin ONEWAY platform at vy = 35
    const onewayRoom = makeTestRoom([
      '##########',
      '#........#',
      '#..----..#',
      '#........#',
      '##########',
    ]);
    state.player.x = 4.5 * PHYSICS.TILE_SIZE;
    state.player.y = 2 * PHYSICS.TILE_SIZE - 6;
    state.player.vy = PHYSICS.MAX_VSP;

    const owRes = moveEntitySwept(
      onewayRoom,
      state,
      state.player,
      PHYSICS.PLAYER_W / 2,
      PHYSICS.PLAYER_H,
      { isPlayer: true },
    );
    expect(owRes.grounded).toBe(true);
    expect(state.player.y).toBe(2 * PHYSICS.TILE_SIZE);
    expect(state.player.vy).toBe(0);
  });
});
