import type {
  MailEntryDef,
  ProgressionState,
  ShopItemDef,
  TimeTrialDef,
} from '../contracts/index.ts';

export const SHOP_ITEMS: readonly ShopItemDef[] = [
  {
    id: 'shop_trinket_slot',
    name: 'Stitched Trinket Pouch',
    description: 'Adds +1 Trinket Slot capacity at every Save Tent bench (expandable to full 80-slot capacity).',
    price: 45,
    kind: 'trinket_slot',
    maxPurchases: 36,
  },
  {
    id: 'shop_oil_vial',
    name: 'Refined Oil Vial',
    description: 'Increases maximum Oil Vial charges by +1 and refills your belt.',
    price: 75,
    kind: 'oil_vial',
    maxPurchases: 3,
  },
  {
    id: 'shop_vessel_slot',
    name: 'Flaming Vessel Bandolier',
    description: 'Adds +1 maximum Flaming Vessel charge slot for rapid incendiary throws.',
    price: 80,
    kind: 'vessel_slot',
    maxPurchases: 2,
  },
  {
    id: 'shop_map_markers',
    name: "Cartographer's Pins",
    description: 'Reveals collectible markers and unvisited exits across your Kingdom Map.',
    price: 30,
    kind: 'map_markers',
    maxPurchases: 1,
  },
  {
    id: 'shop_crown_hat',
    name: 'Gilt Paper Crown',
    description: 'A tiny storybook paper crown worn proudly atop Cinder’s hood.',
    price: 150,
    kind: 'crown_hat',
    maxPurchases: 1,
  },
  {
    id: 'shop_brass_compass',
    name: 'Brass Compass',
    description: 'Trinket (1 slot) — Chimes softly whenever an uncollected secret lies in the room.',
    price: 35,
    kind: 'trinket',
    trinketId: 'brass_compass',
    maxPurchases: 1,
  },
  {
    id: 'shop_iron_thimble',
    name: 'Iron Thimble',
    description: 'Trinket (1 slot) — Cushions bramble and spike hazard damage.',
    price: 40,
    kind: 'trinket',
    trinketId: 'iron_thimble',
    maxPurchases: 1,
  },
  {
    id: 'shop_winged_button',
    name: 'Winged Button',
    description: 'Trinket (1 slot) — Defeated foes drop extra bonus Sparks.',
    price: 45,
    kind: 'trinket',
    trinketId: 'winged_button',
    maxPurchases: 1,
  },
  {
    id: 'shop_tarnished_coin',
    name: 'Tarnished Coin',
    description: 'Trinket (2 slots) — Multiplies Sparks dropped by enemies and caches.',
    price: 60,
    kind: 'trinket',
    trinketId: 'tarnished_coin',
    maxPurchases: 1,
  },
  {
    id: 'shop_silver_ladle',
    name: 'Silver Ladle',
    description: 'Trinket (3 slots) — Shields Cinder from one blow while channeling an Oil Vial.',
    price: 85,
    kind: 'trinket',
    trinketId: 'silver_ladle',
    maxPurchases: 1,
  },
];

export const MAIL_ENTRIES: readonly MailEntryDef[] = [
  {
    id: 'mail_mother_finch_start',
    sender: 'Mother Finch',
    subject: 'Keep Your Flame High, Little Cinder',
    body: 'The Briar Empress took Pip, Wren, and the twins before sunrise. Guard your matchstick flame well—when it dims, dip into your Oil Vial and strike cleanly in the golden ring to rekindle your strength. Climb from the Hollow Well into Twilight Garden and light the Save Tents along your road.',
    unlockCondition: 'start',
  },
  {
    id: 'mail_scrounge_shop',
    sender: 'Scrounge',
    subject: 'Free From the Cellar Cage!',
    body: 'Ha! Nothing like a well-batted Flaming Vessel to rattle a trapper’s padlock. I have hauled my wares up to every Save Tent canvas in the realm. Bring me Sparks for Trinket Pouches, Oil Vials, and curios, and bring Workshop Tokens to temper your favorite Trinkets up to Tier III!',
    unlockCondition: 'scrounge_rescued',
  },
  {
    id: 'mail_pip_note',
    sender: 'Pip',
    subject: 'Warm By the Campfire Again',
    body: 'The sluice gates were so cold and noisy, Cinder! Thank you for braving the drains to pull me out. Mother Finch baked hearth-cakes by the Save Tent whenever you need a breather.',
    unlockCondition: 'pip_rescued',
  },
  {
    id: 'mail_twins_note',
    sender: 'Bramble & Briar',
    subject: 'Captain Keel Sends Regards!',
    body: 'We counted every lantern along the harbor piers while waiting for your skiff! We sketched shortcuts onto your map—watch for cracked masonry along the waterlines.',
    unlockCondition: 'twins_rescued',
  },
  {
    id: 'mail_wren_note',
    sender: 'Wren',
    subject: 'Shadows in the Looking-Glass',
    body: 'The Atelier mirrors showed the Empress atop the Deep Spire. Her thorns bend whenever seven Golden Feathers sing together. Stay swift on your feet, Cinder.',
    unlockCondition: 'wren_rescued',
  },
  {
    id: 'mail_vesper_feathers_3',
    sender: 'Vesper',
    subject: 'Three Feathers Answered',
    body: 'Three Golden Feathers already hum in your satchel. Each feather steadies your cloak in the night breeze and lengthens your midair hover. Four more remain scattered across the outer provinces.',
    unlockCondition: 'feathers_3',
  },
  {
    id: 'mail_whisperer_feathers_7',
    sender: 'The Whisperer',
    subject: 'The Sevenfold Gate Yields',
    body: 'Seven Golden Feathers burn as one. The gilded barrier at the foot of the Deep Abyss will open at your step. Ascend to the Empress’s Spire and return dawn to the hollow.',
    unlockCondition: 'feathers_7',
  },
];

export const TIME_TRIALS: readonly TimeTrialDef[] = [
  {
    id: 'trial_well_ascent',
    name: 'Hollow Well Ascent',
    biomeId: 'r_Well',
    startRoomId: 'r_Well_01',
    goalRoomId: 'r_Well_03',
    parSeconds: 38,
    goldSeconds: 24,
  },
  {
    id: 'trial_garden_sprint',
    name: 'Twilight Hedge Dash',
    biomeId: 'AN',
    startRoomId: 'AN_01',
    goalRoomId: 'AN_05',
    parSeconds: 45,
    goldSeconds: 28,
  },
  {
    id: 'trial_lodge_rafters',
    name: 'Lodge Rafters Climb',
    biomeId: 'AH',
    startRoomId: 'AH_01',
    goalRoomId: 'AH_05',
    parSeconds: 50,
    goldSeconds: 32,
  },
  {
    id: 'trial_bog_bubbles',
    name: 'Bog Bubble Run',
    biomeId: 'AB',
    startRoomId: 'AB_01',
    goalRoomId: 'AB_06',
    parSeconds: 48,
    goldSeconds: 30,
  },
  {
    id: 'trial_amber_glide',
    name: 'Amber Gale Glide',
    biomeId: 'AK',
    startRoomId: 'AK_01',
    goalRoomId: 'AK_04',
    parSeconds: 46,
    goldSeconds: 28,
  },
  {
    id: 'trial_spire_climb',
    name: 'Spire Vertical Climb',
    biomeId: 'AE',
    startRoomId: 'AE_01',
    goalRoomId: 'AE_04',
    parSeconds: 55,
    goldSeconds: 34,
  },
];

export function getUnlockedMail(progression: ProgressionState): MailEntryDef[] {
  return MAIL_ENTRIES.filter((entry) => {
    switch (entry.unlockCondition) {
      case 'start':
        return true;
      case 'scrounge_rescued':
        return progression.scroungeRescued;
      case 'pip_rescued':
        return progression.rescuedFamily.includes('pip');
      case 'twins_rescued':
        return progression.rescuedFamily.includes('bramble_briar');
      case 'wren_rescued':
        return progression.rescuedFamily.includes('wren');
      case 'feathers_3':
        return progression.goldenFeathers >= 3;
      case 'feathers_7':
        return progression.goldenFeathers >= 7;
      default:
        return false;
    }
  });
}
