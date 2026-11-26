import {
  PHYSICS,
  TILE,
  type FamilyMemberId,
  type InputFrame,
  type RoomDef,
  type RoomPropDef,
  type SimState,
} from '../contracts/index.ts';
import { getAbility } from '../data/abilities.ts';
import { SHOP_ITEMS } from '../data/shopAndMail.ts';
import { getTrinket } from '../data/trinkets.ts';
import { ROOM_MAP, ROOMS, getRoom } from '../data/world.ts';
import { spawnRoomBoss, startBossEncounter } from './bosses.ts';
import { checkAabbOverlap, getTileAt } from './collision.ts';
import { spawnRoomEnemies } from './enemies.ts';
import { startDeathmatchArena, startTimeTrial } from './modes.ts';
import { emitEvent } from './physics.ts';
import { computeTrinketStats } from './trinkets.ts';

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function showToast(state: SimState, text: string, ticks = 160): void {
  state.toastText = text;
  state.toastTicks = ticks;
}

function getFamilyRescueToast(familyId: FamilyMemberId, fallbackLabel?: string): string {
  switch (familyId) {
    case 'pip':
      return 'Pip Rescued! Little Pip flutters safely home to the campfire!';
    case 'bramble_briar':
      return 'Bramble & Briar Rescued! The twins hurry back to the Save Tent!';
    case 'wren':
      return 'Wren Rescued! Wren glides safely back to camp!';
    case 'mother_finch':
      return 'Mother Finch Reunited! Your songbird kin are whole at last!';
    default:
      return fallbackLabel ?? 'Family Member Rescued!';
  }
}

function getScroungeDiscountMult(scroungeParts: number): number {
  const parts = Math.max(0, scroungeParts);
  return Math.max(0.75, 1 - parts * 0.05);
}

function handleElevatorInteraction(state: SimState, room: RoomDef, prop: RoomPropDef): boolean {
  if (!state.progression.elevatorRepaired) {
    state.progression.elevatorRepaired = true;
    emitEvent(state, 'switch_flip', prop.x, prop.y, 1, 'elevator_repaired');
    showToast(
      state,
      'Ancient Abyss Elevator Repaired! Press E again to ride between Spire & Abyss.',
      220,
    );
    return false;
  }

  // 1. Explicit room link via prop.targetSwitchTag if valid
  if (prop.targetSwitchTag && ROOM_MAP[prop.targetSwitchTag]) {
    const dest = ROOM_MAP[prop.targetSwitchTag];
    const destElev = dest.props.find((p) => p.kind === 'elevator');
    emitEvent(state, 'door_transition', prop.x, prop.y, 1, dest.id);
    loadRoom(
      state,
      dest.id,
      destElev ? destElev.x : dest.spawnX,
      destElev ? destElev.y : dest.spawnY,
    );
    showToast(state, `Elevator arrived at ${dest.name}`, 150);
    return true;
  }

  // 2. Paired elevator prop in another room
  const pairedRoom = ROOMS.find(
    (r) => r.id !== room.id && r.props.some((p) => p.kind === 'elevator'),
  );
  if (pairedRoom) {
    const destElev = pairedRoom.props.find((p) => p.kind === 'elevator');
    emitEvent(state, 'door_transition', prop.x, prop.y, 1, pairedRoom.id);
    loadRoom(
      state,
      pairedRoom.id,
      destElev ? destElev.x : pairedRoom.spawnX,
      destElev ? destElev.y : pairedRoom.spawnY,
    );
    showToast(state, `Elevator arrived at ${pairedRoom.name}`, 150);
    return true;
  }

  // 3. Smart Abyss <-> Spire / Save Tent fast-shortcut routing
  const hasSevenfoldAccess =
    state.progression.goldenFeathers >= 7 || state.progression.goldenKeyOwned;
  let targetRoomId: string | null = null;
  if (room.id === 'AC_AQ_02') {
    if (hasSevenfoldAccess && ROOM_MAP['AC_AQ_04']) {
      targetRoomId = 'AC_AQ_04';
    } else if (ROOM_MAP['AC_AQ_01']) {
      targetRoomId = 'AC_AQ_01';
    } else if (ROOM_MAP['AN_01']) {
      targetRoomId = 'AN_01';
    }
  } else if (room.id === 'AC_AQ_04' && ROOM_MAP['AC_AQ_02']) {
    targetRoomId = 'AC_AQ_02';
  } else if (room.id === 'AC_AQ_01' && ROOM_MAP['AC_AQ_02']) {
    targetRoomId = 'AC_AQ_02';
  }

  if (targetRoomId && ROOM_MAP[targetRoomId]) {
    const dest = ROOM_MAP[targetRoomId];
    emitEvent(state, 'door_transition', prop.x, prop.y, 1, dest.id);
    loadRoom(state, dest.id, dest.spawnX, dest.spawnY);
    showToast(state, `Elevator arrived at ${dest.name}`, 150);
    return true;
  }

  // 4. Intra-room vertical shaft transport fallback
  const T = PHYSICS.TILE_SIZE;
  const upperY = Math.round(3 * T);
  const lowerY = Math.round((room.rows - 2) * T);
  state.player.y = Math.abs(state.player.y - lowerY) < T * 2 ? upperY : lowerY;
  state.player.vy = 0;
  emitEvent(state, 'door_transition', state.player.x, state.player.y, 1, room.id);
  showToast(state, 'Elevator glides smoothly along the shaft.', 130);
  return false;
}

export function loadRoom(
  state: SimState,
  roomId: string,
  spawnX?: number,
  spawnY?: number,
): void {
  const room = getRoom(roomId);
  state.roomId = room.id;
  state.biomeId = room.biomeId;

  const player = state.player;
  player.x = spawnX ?? room.spawnX;
  player.y = spawnY ?? room.spawnY;
  player.vx = 0;
  player.vy = 0;
  player.grounded = false;
  player.onWallDir = 0;
  player.onNet = false;
  player.climbing = false;
  player.slamming = false;
  player.soaring = false;
  player.soarTicks = 0;
  player.ridingWaterVessel = false;
  player.healingActive = false;
  player.healProgress = 0;
  player.healBarrierActive = false;

  // Recall matchstick and clear transient room projectiles/vessels
  state.matchstick.active = false;
  state.matchstick.flying = false;
  state.vessels = [];
  state.projectiles = [];
  state.bubbles = [];
  state.crumbleTiles = [];

  // Initialize crumble tiles from grid
  for (let r = 0; r < room.rows; r++) {
    for (let c = 0; c < room.cols; c++) {
      if (room.tiles[r * room.cols + c] === TILE.CRUMBLE) {
        state.crumbleTiles.push({
          col: c,
          row: r,
          state: 'solid',
          timer: 0,
        });
      }
    }
  }

  // Initialize bubble spawners from props
  for (const prop of room.props) {
    if (prop.kind === 'bubble_spawner') {
      state.bubbles.push({
        id: state.nextEntityId++,
        x: prop.x,
        y: prop.y,
        baseX: prop.x,
        baseY: prop.y,
        phase: (state.bubbles.length * 1.3) % (Math.PI * 2),
        respawnTicks: 0,
      });
    }
  }

  if (!state.progression.visitedRooms.includes(room.id)) {
    state.progression.visitedRooms.push(room.id);
  }

  spawnRoomEnemies(state, room);
  spawnRoomBoss(state, room);

  // Snap camera immediately within room bounds (viewport CENTER contract #8)
  const roomW = room.cols * PHYSICS.TILE_SIZE;
  const roomH = room.rows * PHYSICS.TILE_SIZE;
  const zoom = state.assist.cameraZoom || 1.0;
  const viewW = PHYSICS.CAMERA_W / zoom;
  const viewH = PHYSICS.CAMERA_H / zoom;
  const targetX = player.x + player.facing * 96;
  const targetY = player.y - 120;
  state.cameraX = roomW > viewW ? clamp(targetX, viewW * 0.5, roomW - viewW * 0.5) : roomW * 0.5;
  state.cameraY = roomH > viewH ? clamp(targetY, viewH * 0.5, roomH - viewH * 0.5) : roomH * 0.5;

  if (state.toastTicks <= 30 || state.toastText.includes(' — ')) {
    showToast(state, room.name, 120);
  }
}

export function stepWorldInteractions(
  state: SimState,
  room: RoomDef,
  input: InputFrame,
): void {
  const player = state.player;
  const playerH = player.slideTicks > 0 ? PHYSICS.PLAYER_SLIDE_H : PHYSICS.PLAYER_H;
  const playerCenterY = player.y - playerH * 0.5;
  const stats = computeTrinketStats(state);

  // 1. Update bubbles & player bounce flight
  for (const bubble of state.bubbles) {
    if (bubble.respawnTicks > 0) {
      bubble.respawnTicks--;
      continue;
    }
    bubble.phase += 0.05;
    bubble.x = bubble.baseX + Math.sin(bubble.phase) * 18;
    bubble.y = bubble.baseY + Math.cos(bubble.phase * 1.3) * 22;

    const dist = Math.hypot(player.x - bubble.x, playerCenterY - bubble.y);
    if (dist < 78) {
      bubble.respawnTicks = 150;
      player.vy = PHYSICS.BUBBLE_BOUNCE_VSP;
      player.bubbleFlightTicks = PHYSICS.BUBBLE_FLIGHT_TICKS;
      player.grounded = false;
      emitEvent(state, 'jump', bubble.x, bubble.y, 0, 'bubble_bounce');
    }
  }

  // 2. TILE.GOLDEN_GATE bump feedback toast when locked (< 7 feathers and no Golden Key)
  if (
    state.progression.goldenFeathers < 7 &&
    !state.progression.goldenKeyOwned &&
    state.toastTicks <= 15
  ) {
    const T = PHYSICS.TILE_SIZE;
    const halfW = PHYSICS.PLAYER_W * 0.5;
    const probes: ReadonlyArray<readonly [number, number]> = [
      [player.x + halfW + 14, playerCenterY],
      [player.x - halfW - 14, playerCenterY],
      [player.x, player.y - playerH - 12],
      [player.x, player.y + 12],
    ];
    for (let i = 0; i < probes.length; i++) {
      const col = Math.floor(probes[i][0] / T);
      const row = Math.floor(probes[i][1] / T);
      if (getTileAt(room, state, col, row) === TILE.GOLDEN_GATE) {
        showToast(state, 'THE SEVENFOLD GATE REQUIRES 7 GOLDEN FEATHERS', 165);
        break;
      }
    }
  }

  // 3. Collect pickups
  for (const pickup of room.pickups) {
    if (state.progression.collectedPickups.includes(pickup.id)) continue;

    // Guard Golden Feather behind active boss in boss arenas
    if (
      pickup.kind === 'golden_feather' &&
      state.boss &&
      state.boss.active &&
      !state.boss.defeated
    ) {
      continue;
    }

    const dist = Math.hypot(player.x - pickup.x, playerCenterY - pickup.y);
    if (dist <= 96) {
      state.progression.collectedPickups.push(pickup.id);
      emitEvent(state, 'pickup', pickup.x, pickup.y, pickup.amount ?? 1, pickup.kind);

      switch (pickup.kind) {
        case 'ability': {
          if (pickup.abilityId) {
            player.abilities[pickup.abilityId] = true;
            const abDef = getAbility(pickup.abilityId);
            if (pickup.abilityId === 'oil_vial') {
              player.maxOilVials = Math.max(2, player.maxOilVials);
              player.oilVials = player.maxOilVials;
            }
            if (pickup.abilityId === 'flaming_vessel') {
              player.maxVesselSlots = Math.max(1, player.maxVesselSlots);
              player.vesselCharge = player.maxVesselSlots * PHYSICS.VESSEL_MAX_CHARGE;
            }
            showToast(state, `Unlocked ${abDef.name}! (${abDef.controlHint})`, 220);
          }
          break;
        }
        case 'torpedo': {
          player.torpedoUnlocked = true;
          showToast(state, 'UNLOCKED TORPEDO LAUNCHER!', 220);
          break;
        }
        case 'trinket': {
          if (pickup.trinketId) {
            const cur = player.ownedTrinkets[pickup.trinketId] ?? 0;
            player.ownedTrinkets[pickup.trinketId] = Math.max(1, cur);
            const tDef = getTrinket(pickup.trinketId);
            showToast(state, `Acquired Trinket: ${tDef.name} (Equip at Save Tent)`, 210);
          }
          break;
        }
        case 'golden_feather': {
          state.progression.goldenFeathers += pickup.amount ?? 1;
          showToast(
            state,
            `Golden Feather Claimed! (${state.progression.goldenFeathers}/7)`,
            220,
          );
          break;
        }
        case 'spirit': {
          state.progression.spiritsCollected += pickup.amount ?? 1;
          showToast(
            state,
            `Lost Spirit Freed! (${state.progression.spiritsCollected}/20)`,
            190,
          );
          break;
        }
        case 'witch_fragment': {
          const amt = pickup.amount ?? 1;
          state.progression.witchFragments += amt;
          const hpGain = amt * 5;
          player.maxHp += hpGain;
          player.hp = Math.min(player.maxHp, player.hp + hpGain);
          showToast(
            state,
            `Witch Spirit Fragment (${state.progression.witchFragments}/5) — +${hpGain} Max Flame HP!`,
            210,
          );
          break;
        }
        case 'workshop_token': {
          const amt = pickup.amount ?? 1;
          player.workshopTokens += amt;
          showToast(state, `+${amt} Workshop Token (Upgrade Trinkets at Save Tent)`, 190);
          break;
        }
        case 'trinket_slot': {
          const amt = pickup.amount ?? 1;
          player.trinketSlotCapacity += amt;
          showToast(
            state,
            `+${amt} Trinket Slot! Capacity: ${player.trinketSlotCapacity}`,
            200,
          );
          break;
        }
        case 'oil_vial': {
          const amt = pickup.amount ?? 1;
          player.abilities.oil_vial = true;
          player.maxOilVials += amt;
          player.oilVials = player.maxOilVials;
          showToast(state, `+${amt} Oil Vial Capacity! (${player.maxOilVials} total)`, 200);
          break;
        }
        case 'vessel_slot': {
          const amt = pickup.amount ?? 1;
          player.maxVesselSlots += amt;
          player.vesselCharge = player.maxVesselSlots * PHYSICS.VESSEL_MAX_CHARGE;
          showToast(state, `+${amt} Flaming Vessel Slot!`, 200);
          break;
        }
        case 'story_page': {
          if (!state.progression.storyPages.includes(pickup.id)) {
            state.progression.storyPages.push(pickup.id);
          }
          showToast(state, pickup.label ? `Story Page: ${pickup.label}` : 'Story Page Found!', 190);
          break;
        }
        case 'scrounge_part': {
          const amt = pickup.amount ?? 1;
          state.progression.scroungePartsCollected += amt;
          const bonusSparks = Math.round(25 * amt * stats.sparkDropMult) + stats.extraSparkFlat;
          player.sparks += bonusSparks;
          const discountPct = Math.round((1 - getScroungeDiscountMult(state.progression.scroungePartsCollected)) * 100);
          showToast(
            state,
            `Scrounge Part Found! (${state.progression.scroungePartsCollected}) +${bonusSparks} Sparks · ${discountPct}% Shop Discount!`,
            210,
          );
          break;
        }
        case 'golden_key': {
          state.progression.goldenKeyOwned = true;
          showToast(state, 'FOUND GOLDEN GATE KEY!', 220);
          break;
        }
        case 'family_rescue': {
          if (pickup.familyId) {
            if (!state.progression.rescuedFamily.includes(pickup.familyId)) {
              state.progression.rescuedFamily.push(pickup.familyId);
            }
            showToast(state, getFamilyRescueToast(pickup.familyId, pickup.label), 240);
          } else {
            showToast(state, pickup.label ?? 'Family Member Rescued!', 220);
          }
          break;
        }
        case 'sparks': {
          const baseAmt = pickup.amount ?? 25;
          const gained = Math.round(baseAmt * stats.sparkDropMult) + stats.extraSparkFlat;
          player.sparks += gained;
          showToast(state, `+${gained} Sparks`, 120);
          break;
        }
      }
    }
  }

  // 4. Interact with room props
  for (const prop of room.props) {
    const dist = Math.hypot(player.x - prop.x, player.y - prop.y);

    if (prop.kind === 'save_tent') {
      if (dist <= 180) {
        if (!state.progression.activatedSaveTents.includes(room.id)) {
          state.progression.activatedSaveTents.push(room.id);
          state.progression.lastSaveTentRoomId = room.id;
          showToast(state, 'Save Tent Lit! Press E to rest & open Bench.', 180);
        }
      }
      if (dist <= 150 && input.interactPressed) {
        restAtSaveTent(state);
        state.screen = 'SAVE_TENT';
        return;
      }
    } else if (prop.kind === 'npc') {
      if (prop.npcId === 'scrounge' && !state.progression.scroungeRescued && dist <= 160) {
        state.progression.scroungeRescued = true;
        emitEvent(state, 'pickup', prop.x, prop.y - 60, 1, 'scrounge_rescue');
        showToast(
          state,
          'Scrounge rescued! His Shop is now open at every Save Tent.',
          240,
        );
      } else if (dist <= 155 && input.interactPressed) {
        showToast(
          state,
          prop.text ?? 'A quiet traveler nods warmly toward your matchstick flame.',
          220,
        );
      }
    } else if (prop.kind === 'signpost') {
      if (dist <= 135 && input.interactPressed && prop.text) {
        showToast(state, prop.text, 210);
      }
    } else if (prop.kind === 'switch') {
      const triggered =
        dist <= 125 && (input.interactPressed || player.attackTicks > 0);
      if (triggered && !state.progression.flippedSwitches.includes(prop.id)) {
        state.progression.flippedSwitches.push(prop.id);
        if (prop.targetSwitchTag === 'elevator' || prop.id.includes('elevator')) {
          state.progression.elevatorRepaired = true;
        }
        emitEvent(state, 'switch_flip', prop.x, prop.y, 1, prop.targetSwitchTag ?? prop.id);
        showToast(state, prop.text ?? 'Ancient switch shifted!', 160);
      }
    } else if (prop.kind === 'elevator') {
      if (dist <= 165 && input.interactPressed) {
        const changedRoom = handleElevatorInteraction(state, room, prop);
        if (changedRoom) return;
      }
    } else if (prop.kind === 'water_vessel_dock') {
      if (dist <= 165 && input.interactPressed) {
        if (player.abilities.water_vessel) {
          player.ridingWaterVessel = !player.ridingWaterVessel;
          player.vx = 0;
          player.vy = player.ridingWaterVessel ? 0 : -6;
          player.x = prop.x;
          player.y = prop.y;
          player.waterVesselX = prop.x;
          player.waterVesselY = prop.y;
          emitEvent(state, 'water_splash', prop.x, prop.y, 1, 'board_skiff');
          showToast(
            state,
            player.ridingWaterVessel
              ? 'Boarded Water Vessel (Arrows/WASD to steer, F for Torpedo, Jump/E to disembark)'
              : 'Disembarked Water Vessel',
            150,
          );
        } else {
          showToast(state, 'Requires Water Vessel ability to steer this skiff.', 150);
        }
      }
    } else if (prop.kind === 'boss_trigger') {
      if (
        state.boss &&
        !state.boss.active &&
        !state.boss.defeated &&
        (player.x >= prop.x - 140 || dist <= 260)
      ) {
        startBossEncounter(state, prop.bossId ?? state.boss.id);
      }
    } else if (prop.kind === 'time_trial_start') {
      if (dist <= 130 && input.interactPressed && prop.trialId) {
        startTimeTrial(state, prop.trialId);
        return;
      }
    } else if (prop.kind === 'deathmatch_totem') {
      if (dist <= 130 && input.interactPressed) {
        startDeathmatchArena(state);
        return;
      }
    }
  }

  // 5. Brass Compass chime for uncollected secrets / pickups
  if (stats.compassActive && state.tick > 0 && state.tick % 120 === 0) {
    let chimeX: number | null = null;
    let chimeY: number | null = null;

    for (const pickup of room.pickups) {
      if (!state.progression.collectedPickups.includes(pickup.id)) {
        chimeX = pickup.x;
        chimeY = pickup.y;
        break;
      }
    }

    if (chimeX === null) {
      outer: for (let r = 0; r < room.rows; r++) {
        for (let c = 0; c < room.cols; c++) {
          const t = room.tiles[r * room.cols + c];
          if (
            t === TILE.SECRET_WALL ||
            (t === TILE.BREAKABLE &&
              !state.progression.brokenWalls.includes(`${room.id}:${c},${r}`))
          ) {
            chimeX = (c + 0.5) * PHYSICS.TILE_SIZE;
            chimeY = (r + 0.5) * PHYSICS.TILE_SIZE;
            break outer;
          }
        }
      }
    }

    if (chimeX !== null && chimeY !== null) {
      emitEvent(state, 'compass_chime', chimeX, chimeY, 1, room.id);
    }
  }

  // 6. Room exit transitions (locked during active boss fight or arena modes)
  const bossLocked = Boolean(state.boss && state.boss.active && !state.boss.defeated);
  const arenaModeLocked =
    state.modeState.mode === 'BOSS_RUSH' || state.modeState.mode === 'DEATHMATCH';

  if (bossLocked || arenaModeLocked) {
    return;
  }

  for (const exit of room.exits) {
    const overlaps = checkAabbOverlap(
      player.x - PHYSICS.PLAYER_W * 0.5,
      player.y - playerH,
      PHYSICS.PLAYER_W,
      playerH,
      exit.x,
      exit.y,
      exit.w,
      exit.h,
    );
    if (!overlaps) continue;

    if (exit.requiredAbility && !player.abilities[exit.requiredAbility]) {
      if (state.toastTicks <= 15) {
        showToast(state, `Path Locked — Requires ${getAbility(exit.requiredAbility).name}!`, 140);
      }
      continue;
    }
    if (
      exit.requiredFeathers &&
      state.progression.goldenFeathers < exit.requiredFeathers &&
      !(exit.requiredFeathers >= 7 && state.progression.goldenKeyOwned)
    ) {
      if (state.toastTicks <= 15) {
        showToast(
          state,
          exit.requiredFeathers >= 7
            ? 'THE SEVENFOLD GATE REQUIRES 7 GOLDEN FEATHERS'
            : `Path Locked — Requires ${exit.requiredFeathers} Golden Feathers!`,
          150,
        );
      }
      continue;
    }
    if (exit.requiresKey && !state.progression.goldenKeyOwned) {
      if (state.toastTicks <= 15) {
        showToast(state, 'Path Locked — Requires the Golden Gate Key!', 140);
      }
      continue;
    }

    if (ROOM_MAP[exit.targetRoomId]) {
      emitEvent(state, 'door_transition', player.x, player.y, 0, exit.targetRoomId);
      loadRoom(state, exit.targetRoomId, exit.targetSpawnX, exit.targetSpawnY);
      return;
    }
  }
}

export function restAtSaveTent(state: SimState): void {
  const player = state.player;
  player.hp = player.maxHp;
  player.oilVials = player.maxOilVials;
  player.stamina = PHYSICS.STAMINA_MAX;
  player.healingActive = false;
  player.healProgress = 0;
  player.healBarrierActive = false;
  if (player.abilities.flaming_vessel) {
    player.vesselCharge = Math.max(player.vesselCharge, PHYSICS.VESSEL_MAX_CHARGE);
  }

  if (!state.progression.activatedSaveTents.includes(state.roomId)) {
    state.progression.activatedSaveTents.push(state.roomId);
  }
  state.progression.lastSaveTentRoomId = state.roomId;

  const room = getRoom(state.roomId);
  spawnRoomEnemies(state, room);

  emitEvent(state, 'save_tent_rest', player.x, player.y, player.hp, state.roomId);
  showToast(state, 'Rested by the lantern fire. Flame restored.', 140);
}

export function fastTravelToSaveTent(state: SimState, roomId: string): boolean {
  if (state.boss && state.boss.active && !state.boss.defeated) {
    return false;
  }
  if (!state.progression.activatedSaveTents.includes(roomId)) {
    return false;
  }
  const targetRoom = ROOM_MAP[roomId];
  if (!targetRoom) {
    return false;
  }

  const tentProp = targetRoom.props.find((p) => p.kind === 'save_tent');
  loadRoom(
    state,
    roomId,
    tentProp ? tentProp.x : targetRoom.spawnX,
    tentProp ? tentProp.y : targetRoom.spawnY,
  );
  restAtSaveTent(state);
  state.screen = 'PLAYING';
  return true;
}

export function buyShopItem(state: SimState, itemId: string): boolean {
  const item = SHOP_ITEMS.find((entry) => entry.id === itemId);
  if (!item) return false;

  const bought = state.progression.shopPurchases[item.id] ?? 0;
  if (bought >= item.maxPurchases) return false;

  const discountMult = getScroungeDiscountMult(state.progression.scroungePartsCollected);
  const effectivePrice = Math.max(5, Math.round(item.price * discountMult));
  if (state.player.sparks < effectivePrice) return false;

  state.player.sparks -= effectivePrice;
  state.progression.shopPurchases[item.id] = bought + 1;

  switch (item.kind) {
    case 'trinket_slot':
      state.player.trinketSlotCapacity += 1;
      break;
    case 'oil_vial':
      state.player.abilities.oil_vial = true;
      state.player.maxOilVials += 1;
      state.player.oilVials = state.player.maxOilVials;
      break;
    case 'vessel_slot':
      state.player.maxVesselSlots += 1;
      state.player.vesselCharge =
        state.player.maxVesselSlots * PHYSICS.VESSEL_MAX_CHARGE;
      break;
    case 'map_markers':
      state.progression.mapMarkersOwned = true;
      break;
    case 'crown_hat':
      state.player.wearingCrownHat = true;
      break;
    case 'trinket':
      if (item.trinketId) {
        state.player.ownedTrinkets[item.trinketId] = Math.max(
          1,
          state.player.ownedTrinkets[item.trinketId] ?? 0,
        );
      }
      break;
  }

  emitEvent(state, 'pickup', state.player.x, state.player.y, effectivePrice, item.id);
  const saved = item.price - effectivePrice;
  showToast(
    state,
    saved > 0
      ? `Purchased ${item.name}! (Scrounge Discount saved ${saved} Sparks)`
      : `Purchased ${item.name}!`,
    160,
  );
  return true;
}

export function markMailRead(state: SimState, mailId: string): void {
  if (!state.progression.readMailIds.includes(mailId)) {
    state.progression.readMailIds.push(mailId);
  }
}
