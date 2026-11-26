import type { AbilityDef, AbilityId } from '../contracts/index.ts';

export const ABILITIES: readonly AbilityDef[] = [
  {
    id: 'matchstick',
    retailId: 'ab_matchstick',
    name: 'Matchstick Staff',
    description: 'Strike in four directions with a living ember flame; slash downward midair to pogo off foes and hazards.',
    controlHint: 'Attack (J / X) + Direction',
    unlockBiome: 'r_Well',
  },
  {
    id: 'slide',
    retailId: 'ab_slide',
    name: 'Shadow Slide',
    description: 'Duck into an invincible swift dash that slips beneath low thorny hedges and dodges incoming blows.',
    controlHint: 'Slide (Shift / K / C)',
    unlockBiome: 'r_Well',
  },
  {
    id: 'oil_vial',
    retailId: 'ab_oil_vial',
    name: 'Oil Vial',
    description: 'Channel oil onto your flame and release inside the golden strike zone to heal 40% HP and gain a 6s +35% Relight attack buff.',
    controlHint: 'Hold & Release Heal (I / Q)',
    unlockBiome: 'r_Well',
  },
  {
    id: 'slingshot',
    retailId: 'ab_slingshot',
    name: 'Matchstick Slingshot',
    description: 'Fling your matchstick into solid masonry to form a blazing springboard perch, then leap off it for soaring height.',
    controlHint: 'Hold & Release Slingshot (L / V)',
    unlockBiome: 'AN',
  },
  {
    id: 'flaming_vessel',
    retailId: 'ab_molotov',
    name: 'Flaming Vessel',
    description: 'Lob an explosive fire flask. Slash it midair with your matchstick to blast it horizontally and shatter cracked stone walls.',
    controlHint: 'Special (U / F), then Attack midair to bat',
    unlockBiome: 'AH',
  },
  {
    id: 'climb',
    retailId: 'ab_climb',
    name: 'Briar Grip',
    description: 'Cling to sheer stone walls using stamina, leap cleanly from walls, and climb knotted twine nets effortlessly.',
    controlHint: 'Hold Up / Jump against walls or nets',
    unlockBiome: 'AB',
  },
  {
    id: 'water_vessel',
    retailId: 'ab_boat',
    name: 'Water Vessel',
    description: 'Board moored lantern skiffs to glide across dark waterways and launch explosive Torpedoes once unlocked.',
    controlHint: 'Interact (E) at docks; Special (U / F) for Torpedo',
    unlockBiome: 'AD',
  },
  {
    id: 'wind_ride',
    retailId: 'ab_wind_ride',
    name: 'Wind Ride',
    description: 'Spread your cloak inside rising cinder updrafts to lift effortlessly toward high ledges and spires.',
    controlHint: 'Hold Jump (Space / Z) inside wind drafts',
    unlockBiome: 'AG',
  },
  {
    id: 'hover',
    retailId: 'ab_hover',
    name: 'Feather Hover',
    description: 'Flutter briefly in midair to cross wide chasms. Each Golden Feather claimed extends your hover duration.',
    controlHint: 'Hold Jump (Space / Z) while airborne',
    unlockBiome: 'AK',
  },
  {
    id: 'wall_sling',
    retailId: 'ab_wall_sling',
    name: 'Wall Sling',
    description: 'Drive your matchstick directly into a sheer wall while climbing to anchor a mid-climb springboard.',
    controlHint: 'Tap Slingshot (L / V) while wall-climbing',
    unlockBiome: 'AE',
  },
  {
    id: 'endless_climb',
    retailId: 'ab_endless_climb',
    name: 'Tireless Claws',
    description: 'Wall-climbing no longer drains stamina, enabling limitless ascents across vertical shafts and towers.',
    controlHint: 'Passive upgrade to Briar Grip',
    unlockBiome: 'AL',
  },
  {
    id: 'ground_slam_soar',
    retailId: 'ab_slam_soar',
    name: 'Ground Slam & Soar',
    description: 'Plunge downward in a crushing shockwave. Hold Jump on impact to rocket skyward in a blazing vertical ascent.',
    controlHint: 'Down + Attack midair; hold Jump on landing to Soar',
    unlockBiome: 'AT',
  },
];

export const ABILITY_MAP: Record<AbilityId, AbilityDef> = ABILITIES.reduce(
  (acc, ability) => {
    acc[ability.id] = ability;
    return acc;
  },
  {} as Record<AbilityId, AbilityDef>,
);

export function getAbility(id: AbilityId): AbilityDef {
  return ABILITY_MAP[id] ?? ABILITIES[0];
}
