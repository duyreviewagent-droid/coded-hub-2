// How each world looks and sounds: surfaces, what platforms are made of, the props around you,
// the creatures, the light and the weather.
import * as THREE from 'three';
import { surface, plain } from './assets.js';

export function makeKit(wi) {
  const S = surface, P = plain;
  const K = [
    // 0 WORKSHOP — the workbench: planks, rulers, tool boxes, sawdust. Warm tungsten light.
    () => ({
      floor: S('wood_planks', { tile: 42 }), plat: [S('wood_table_worn', { tile: 18 }), S('plywood', { tile: 15 }), S('oak_veneer_01', { tile: 15 })],
      support: S('oak_veneer_01', { tile: 12 }), supportStyle: 'post', accent: S('rusty_metal_02', { metal: 1, tile: 12 }), metal: S('metal_plate', { metal: 1, tile: 9 }),
      stepProps: ['metal_toolbox', 'wooden_crate_01', 'hand_plane_no4', 'cardboard_box_01'], cylProps: ['can_rusted', 'small_oil_can_01'],
      decor: ['bench_vice_01', 'vintage_hand_drill', 'desk_lamp_arm_01', 'handsaw_wood', 'sledgehammer_01', 'mantel_clock_01', 'metal_toolbox', 'wooden_crate_01', 'hatchet', 'measuring_tape_01'],
      small: ['wooden_hammer_01', 'cross_pein_hammer', 'flathead_screwdriver', 'pliers', 'adjustable_wrench', 'combination_wrench', 'lightbulb_01', 'measuring_tape_01'],
      enemies: { crawler: 'tinbeetle', flyer: 'moth', turret: 'cannon' }, dust: [0.75, 0.62, 0.45], debris: [0.55, 0.4, 0.22],
      light: { exp: 1.0, sun: 0xffd9a8, sunI: 2.6, env: 0.9, bg: 1.0, fog: [0x3a2c1e, 0.0035] }, weather: 'motes', water: 0x3a5a6a, floorY: -18,
    }),
    // 1 SHED — concrete, shelves, paint tins, flower pots
    () => ({
      floor: S('concrete_floor_worn_001', { tile: 48 }), plat: [S('worn_planks', { tile: 15 }), S('wood_planks', { tile: 18 }), S('rusty_corrugated_iron', { metal: 0.6, tile: 15 })],
      support: S('rusty_metal_02', { metal: 1, tile: 12 }), supportStyle: 'pipe', accent: S('rusty_corrugated_iron', { metal: 0.6, tile: 12 }), metal: S('rusty_metal_02', { metal: 1, tile: 9 }),
      stepProps: ['cardboard_box_01', 'wooden_crate_01', 'power_box_01', 'compost_bag_02'], cylProps: ['can_rusted', 'cleaner_tin_01', 'planter_pot_clay'],
      decor: ['barrel_03', 'watering_can_metal_01', 'rusted_spade_01', 'tire_pump', 'compost_bag_02', 'multi_cleaner_5_litre', 'planter_pot_clay', 'seeding_tray_01', 'garden_gloves_01'],
      small: ['spray_paint_bottles', 'all_purpose_cleaner', 'bleach_bottle', 'lubricant_spray', 'leather_cleaner_can', 'trowel_01', 'can_rusted'],
      enemies: { crawler: 'beetle', flyer: 'wasp', turret: 'cannon' }, dust: [0.6, 0.58, 0.55], debris: [0.4, 0.36, 0.3],
      light: { exp: 0.95, sun: 0xdfe6ff, sunI: 2.2, env: 0.9, bg: 0.95, fog: [0x2a2a28, 0.004] }, weather: 'motes', water: 0x334048, floorY: -16,
    }),
    // 2 GARDEN — soil, leaves, moss, bricks, garden things, dew
    () => ({
      floor: S('forest_ground_04', { tile: 30 }), plat: [S('bark_brown_02', { tile: 15 }), S('mossy_rock', { tile: 18 }), S('red_brick_03', { tile: 18 })],
      support: S('bark_brown_02', { tile: 12 }), supportStyle: 'stem', accent: S('mossy_rock', { tile: 15 }), metal: S('rusty_metal_02', { metal: 1, tile: 9 }),
      stepProps: ['planter_box_01', 'wooden_crate_01'], cylProps: ['planter_pot_clay', 'tree_stump_01'],
      decor: ['garden_gnome', 'potted_plant_02', 'fern_02', 'rock_moss_set_01', 'tree_stump_01', 'garden_sprinkler_01', 'football', 'rubber_duck_toy', 'anthurium_botany_01', 'calathea_orbifolia_01', 'planter_box_01'],
      small: ['dandelion_01', 'shrub_sorrel_01', 'nettle_plant', 'weed_plant_02'],
      enemies: { crawler: 'beetle', flyer: 'moth', turret: 'cannon' }, dust: [0.45, 0.38, 0.28], debris: [0.35, 0.3, 0.18], grass: true,
      light: { exp: 1.0, sun: 0xfff1d6, sunI: 3.2, env: 1.0, bg: 1.0, fog: [0x8aa0a8, 0.0022] }, weather: null, water: 0x2f4a3a, floorY: -12,
    }),
    // 3 KITCHEN — marble counters, wooden boards, tiles, food
    () => ({
      floor: S('long_white_tiles', { tile: 48 }), plat: [S('marble_01', { tile: 24 }), S('kitchen_wood', { tile: 15 }), S('wood_table_worn', { tile: 18 })],
      support: S('kitchen_wood', { tile: 12 }), supportStyle: 'stack', accent: S('marble_01', { tile: 18 }), metal: S('metal_plate', { metal: 1, tile: 9 }),
      stepProps: ['wooden_cutting_board', 'vintage_microwave', 'hamburger_buns'], cylProps: ['carrot_cake', 'strawberry_chocolate_cake', 'pot_enamel_01'],
      decor: ['vintage_electric_kettle', 'jug_01', 'tea_set_01', 'wine_bottles_01', 'wooden_bowl_01', 'brass_pan_01', 'croissant', 'food_apple_01', 'lemon', 'food_avocado_01', 'yellow_onion', 'food_pomegranate_01', 'food_kiwi_01', 'sweet_potato', 'russian_food_cans_01'],
      small: ['wooden_spoon', 'lemon', 'food_kiwi_01', 'croissant'],
      enemies: { crawler: 'roach', flyer: 'moth', turret: 'toaster' }, dust: [0.85, 0.82, 0.78], debris: [0.6, 0.55, 0.5],
      light: { exp: 0.75, sun: 0xbfd2ff, sunI: 1.6, env: 0.65, bg: 0.6, bgTint: 0xb8c8ff, fog: [0x1c2230, 0.0045] }, weather: 'motes', water: 0x506878, floorY: -20,
    }),
    // 4 CLOCK ROOM — dark wood, brass, gears, books
    () => ({
      floor: S('dark_wood', { tile: 30 }), plat: [S('wood_cabinet_worn_long', { tile: 18 }), S('dark_wood', { tile: 15 })],
      support: P({ color: 0xc9953e, metal: 1, rough: 0.3 }), supportStyle: 'rod', accent: P({ color: 0xc9953e, metal: 1, rough: 0.3 }), metal: P({ color: 0xc9953e, metal: 1, rough: 0.3 }),
      stepProps: ['binder_notebook', 'wooden_crate_01'], cylProps: ['wall_clock'],
      decor: ['vintage_grandfather_clock_01', 'vintage_microscope', 'magnifying_glass_01', 'seadogs_compass', 'brass_vase_01', 'vintage_oil_lamp', 'round_spectacles', 'vintage_telephone_wall_clock', 'alarm_clock_01', 'mantel_clock_01', 'postcard_set_01'],
      small: ['round_spectacles', 'alarm_clock_01'],
      enemies: { crawler: 'mouse', flyer: 'moth', turret: 'cannon' }, dust: [0.6, 0.5, 0.35], debris: [0.7, 0.55, 0.25], gears: true,
      light: { exp: 0.95, sun: 0xffe2b0, sunI: 2.4, env: 0.9, bg: 0.9, fog: [0x2a2418, 0.0035] }, weather: 'motes', water: 0x3a4a50, floorY: -18,
    }),
    // 5 TOY ROOM — wooden blocks, rug, toys
    () => ({
      floor: S('wood_floor_worn', { tile: 42 }), plat: [S('plywood', { tile: 12 }), S('denim_fabric', { tile: 9, sound: 'cloth' }), S('oak_veneer_01', { tile: 12 })],
      support: S('plywood', { tile: 12 }), supportStyle: 'blocks', accent: S('denim_fabric', { tile: 9 }), metal: S('metal_plate', { metal: 1, tile: 9 }),
      stepProps: ['boombox', 'wooden_crate_01', 'cardboard_box_01'], cylProps: ['wooden_bucket_02'],
      decor: ['rubber_duck_toy', 'football', 'american_football', 'baseball_bat', 'gamepad', 'Ukulele_01', 'dartboard', 'kite_shield', 'throw_pillows_01', 'chess_set', 'horse_statue_01', 'carved_wooden_elephant', 'cassette_player'],
      small: ['baseball_01', 'carved_wooden_elephant', 'rubber_duck_toy'],
      enemies: { crawler: 'soldier', flyer: 'moth', turret: 'corkgun' }, dust: [0.75, 0.7, 0.62], debris: [0.8, 0.3, 0.2], blocks: true,
      light: { exp: 1.0, sun: 0xfff4e0, sunI: 2.8, env: 1.0, bg: 1.0, fog: [0x8a8070, 0.0025] }, weather: 'motes', water: 0x3a6a8a, floorY: -14,
    }),
    // 6 SNOW GLOBE — snow, ice, little pines, a glass sky
    () => ({
      floor: S('snow_02', { tile: 36, sound: 'snow' }), plat: [S('snow_02', { tile: 18, sound: 'snow' }), S('bark_willow', { tile: 12 })],
      support: P({ color: 0xbfe0ff, rough: 0.1, physical: true, clearcoat: 1, transmission: 0.0 }), supportStyle: 'ice', accent: S('bark_willow', { tile: 12 }), metal: S('rusty_metal_02', { metal: 1, tile: 9 }),
      stepProps: ['wooden_crate_02'], cylProps: ['wooden_bucket_01', 'tree_stump_01'],
      decor: ['rock_moss_set_02', 'Lantern_01', 'wooden_lantern_01', 'wooden_bucket_01', 'tree_stump_01', 'wooden_axe'],
      small: ['wooden_lantern_01'],
      enemies: { crawler: 'snowcrab', flyer: 'bat', turret: 'snowman' }, dust: [0.95, 0.97, 1], debris: [0.9, 0.93, 1], pines: true, ice: true,
      light: { exp: 0.95, sun: 0xeaf2ff, sunI: 2.0, env: 1.1, bg: 1.0, fog: [0xd8e4f0, 0.006] }, weather: 'snow', water: 0x6a8aa0, floorY: -11, globe: true,
    }),
    // 7 ROOFTOPS — wet roof tiles, brick chimneys, ducts, rain, lightning
    () => ({
      floor: S('asphalt_02', { tile: 48, sound: 'stone' }), plat: [S('clay_roof_tiles', { tile: 12, sound: 'stone' }), S('concrete_floor_02', { tile: 18 }), S('rusty_metal_sheet', { metal: 0.7, tile: 12 })],
      support: S('red_brick_03', { tile: 15 }), supportStyle: 'chimney', accent: S('rusty_metal_sheet', { metal: 0.7, tile: 12 }), metal: S('rusty_metal_sheet', { metal: 0.7, tile: 9 }),
      stepProps: ['exterior_aircon_unit', 'utility_box_01', 'trashbag'], cylProps: ['metal_trash_can', 'barrel_stove'],
      decor: ['modular_airduct_circular_01', 'exterior_aircon_unit', 'street_lamp_01', 'security_camera_01', 'pull_chain_light_socket', 'old_tyre', 'rusted_wheel_rim_01', 'water_manhole_cover', 'utility_box_01', 'modular_fire_escape'],
      small: ['street_rat', 'pull_chain_light_socket'],
      enemies: { crawler: 'rat', flyer: 'gull', turret: 'pipe' }, dust: [0.5, 0.5, 0.52], debris: [0.55, 0.3, 0.22], wet: true,
      light: { exp: 0.8, sun: 0xa8b8ff, sunI: 1.4, env: 0.8, bg: 0.75, bgTint: 0xa0b0d0, fog: [0x232838, 0.006] }, weather: 'rain', water: 0x2a3440, floorY: -40, lightning: true,
    }),
    // 8 LIGHTHOUSE — sea-worn stone, weathered planks, buoys, fog, the sea below
    () => ({
      floor: null, sea: true, plat: [S('weathered_planks', { tile: 15 }), S('seaworn_stone_tiles', { tile: 18, sound: 'stone' }), S('white_plaster_rough_01', { tile: 18, sound: 'stone' })],
      support: S('weathered_planks', { tile: 12 }), supportStyle: 'pile', accent: S('rock_wall', { tile: 18 }), metal: S('rusty_metal_02', { metal: 1, tile: 9 }),
      stepProps: ['old_military_crate', 'wooden_crate_02'], cylProps: ['wooden_bucket_02'],
      decor: ['lifebuoy', 'ocean_buoy', 'lateral_sea_marker', 'life_jacket', 'rubber_boots', 'wooden_barrels_01', 'metal_jerrycan_green', 'portable_searchlight', 'caged_hanging_light', 'lambis_shell', 'vintage_binocular'],
      small: ['lambis_shell', 'signal_flashlight', 'vintage_binocular'],
      enemies: { crawler: 'crab', flyer: 'gull', turret: 'cannon' }, dust: [0.75, 0.75, 0.72], debris: [0.5, 0.48, 0.42],
      light: { exp: 0.9, sun: 0xffd2a8, sunI: 2.0, env: 0.95, bg: 0.95, fog: [0x8a96a2, 0.009] }, weather: null, water: 0x2a4450, floorY: -14, fogBank: true,
    }),
    // 9 PIER at sunrise — the pier, the sea, the ferry
    () => ({
      floor: null, sea: true, plat: [S('weathered_brown_planks', { tile: 15 }), S('weathered_planks', { tile: 15 })],
      support: S('weathered_brown_planks', { tile: 12 }), supportStyle: 'pile', accent: S('rusty_metal_02', { metal: 1, tile: 12 }), metal: S('rusty_metal_02', { metal: 1, tile: 9 }),
      stepProps: ['old_military_crate', 'wooden_crate_02', 'vintage_suitcase'], cylProps: ['wooden_bucket_02'],
      decor: ['painted_wooden_bench', 'lifebuoy', 'wooden_bucket_02', 'fishermans_hat', 'Lantern_01', 'modified_thermos', 'ocean_buoy', 'wooden_barrels_01'],
      small: ['fishermans_hat', 'modified_thermos'],
      enemies: { crawler: 'crab', flyer: 'gull', turret: 'cannon' }, dust: [0.8, 0.75, 0.68], debris: [0.5, 0.42, 0.32],
      light: { exp: 1.0, sun: 0xffc890, sunI: 3.2, env: 1.0, bg: 1.0, fog: [0xd8b8a0, 0.0028] }, weather: null, water: 0x35586a, floorY: -10,
    }),
  ];
  return K[wi]();
}
