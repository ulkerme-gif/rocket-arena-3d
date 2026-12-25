/**
 * Car list: five original rocket cars (public/cars/cars.glb), four paint jobs each, + the secret banana car
 * (banana.glb). Shapes, names and liveries were made for this game.
 * shape: model coordinates (ground y = 0, nose to -Z, body centred on z = 0) used by the physics
 * (src/game/carPhysics.js) and by CarView, so the hitbox is exactly where the car is drawn.
 * nozzles: mouth of every rocket nozzle and its radius; the boost flame starts there.
 */
const DESIGNS = Object.freeze({
  // mid-engine coupe, twin tail fins joined by a blade wing
  kartal: { name: 'KARTAL', size: {"length": 1.963, "width": 0.862, "height": 0.575},
    shape: {"hitbox": {"halfWidth": 0.431, "halfLength": 0.981, "bottom": 0.095, "top": 0.575}, "wheelRadius": 0.158, "front": {"x": 0.33, "z": -0.602}, "rear": {"x": 0.337, "z": 0.568}},
    nozzles: [{"x": 0.0, "y": 0.262, "z": 0.978, "r": 0.104}] },
  // long-tail endurance racer, central fin, two rockets
  poyraz: { name: 'POYRAZ', size: {"length": 2.047, "width": 0.847, "height": 0.527},
    shape: {"hitbox": {"halfWidth": 0.423, "halfLength": 1.024, "bottom": 0.095, "top": 0.527}, "wheelRadius": 0.158, "front": {"x": 0.35, "z": -0.658}, "rear": {"x": 0.35, "z": 0.572}},
    nozzles: [{"x": -0.15, "y": 0.25, "z": 0.997, "r": 0.074}, {"x": 0.15, "y": 0.25, "z": 0.997, "r": 0.074}] },
  // desert racer on big tyres, rocket in an open bed
  pars: { name: 'PARS', size: {"length": 1.872, "width": 0.873, "height": 0.762},
    shape: {"hitbox": {"halfWidth": 0.437, "halfLength": 0.936, "bottom": 0.123, "top": 0.762}, "wheelRadius": 0.2, "front": {"x": 0.366, "z": -0.564}, "rear": {"x": 0.366, "z": 0.611}},
    nozzles: [{"x": 0.0, "y": 0.505, "z": 0.936, "r": 0.112}] },
  // pre-war style streamliner with pontoon wings
  lodos: { name: 'LODOS', size: {"length": 2.022, "width": 0.798, "height": 0.626},
    shape: {"hitbox": {"halfWidth": 0.399, "halfLength": 1.011, "bottom": 0.095, "top": 0.626}, "wheelRadius": 0.16, "front": {"x": 0.318, "z": -0.605}, "rear": {"x": 0.312, "z": 0.525}},
    nozzles: [{"x": 0.0, "y": 0.27, "z": 0.935, "r": 0.094}] },
  // cab-over truck with a rocket strapped to its bed
  manda: { name: 'MANDA', size: {"length": 1.889, "width": 0.877, "height": 0.799},
    shape: {"hitbox": {"halfWidth": 0.438, "halfLength": 0.944, "bottom": 0.104, "top": 0.799}, "wheelRadius": 0.172, "front": {"x": 0.342, "z": -0.541}, "rear": {"x": 0.342, "z": 0.569}},
    nozzles: [{"x": 0.0, "y": 0.545, "z": 0.944, "r": 0.15}] },
});

/** id, design, colour name, main paint, second paint. The picture order in thumbs.webp follows this list. */
const PAINTS = [
  ['kartal-kirmizi', 'kartal', 'Kırmızı', '#b80f26', '#dfe1e4'],
  ['kartal-gece', 'kartal', 'Gece mavisi', '#152a6b', '#ff8a1f'],
  ['kartal-grafit', 'kartal', 'Grafit', '#3b4149', '#b9ea2c'],
  ['kartal-inci', 'kartal', 'İnci beyazı', '#cdd1d8', '#c8102e'],
  ['poyraz-beyaz', 'poyraz', 'Beyaz', '#cdd1d8', '#1457d6'],
  ['poyraz-siyah', 'poyraz', 'Siyah', '#1a1c21', '#e0a81c'],
  ['poyraz-turuncu', 'poyraz', 'Turuncu', '#e2550d', '#22252b'],
  ['poyraz-turkuaz', 'poyraz', 'Turkuaz', '#0c9a9c', '#e6e6e0'],
  ['pars-kum', 'pars', 'Kum', '#c39d63', '#33302d'],
  ['pars-zeytin', 'pars', 'Zeytin', '#58652f', '#e07a22'],
  ['pars-mavi', 'pars', 'Mavi', '#1d5fc4', '#dfe1e0'],
  ['pars-kirmizi', 'pars', 'Kırmızı', '#ad1c26', '#1a1c20'],
  ['lodos-bordo', 'lodos', 'Bordo', '#7a1022', '#d3c9b2'],
  ['lodos-lacivert', 'lodos', 'Lacivert', '#17295a', '#a9b1bc'],
  ['lodos-nane', 'lodos', 'Nane yeşili', '#5aa893', '#ddd6c2'],
  ['lodos-siyah', 'lodos', 'Siyah', '#17171a', '#b3872e'],
  ['manda-yesil', 'manda', 'Yeşil', '#1f7a5c', '#d8d0bd'],
  ['manda-sari', 'manda', 'Sarı', '#dc9b0a', '#d8d4cb'],
  ['manda-mavi', 'manda', 'Mavi', '#2a6cb5', '#d8d0bd'],
  ['manda-kirmizi', 'manda', 'Kırmızı', '#a8202a', '#d8d0bd'],
];

export const CAR_LIST = Object.freeze([
  // Hand-made: the banana car (public/cars/banana.glb, built from Banan.fbx with added chassis, wheels, glass).
  // Secret: hidden in the garage until unlocked with a code (src/game/unlocks.js); bots never get it.
  {"id": "muz", "node": "banana_car", "name": "MUZ", "color": "Sarı", "thumb": 20, "secret": true, "size": {"length": 2.065, "width": 0.78, "height": 0.83}, "shape": {"hitbox": {"halfWidth": 0.39, "halfLength": 1.032, "bottom": 0.105, "top": 0.83}, "wheelRadius": 0.165, "front": {"x": 0.36, "z": -0.612}, "rear": {"x": 0.36, "z": 0.608}}},
  ...PAINTS.map(([id, node, color, main, accent], thumb) => {
    const { name, size, shape, nozzles } = DESIGNS[node];
    return { id, node, name, color, thumb, size, shape, nozzles, paint: { main, accent } };
  }),
].map((car) => Object.freeze(car)));

export const THUMB = Object.freeze({ width: 240, height: 150, columns: 6, file: 'cars/thumbs.webp' });
