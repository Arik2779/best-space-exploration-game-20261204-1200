// STARFALL CARTOGRAPHER — every tuning number, colour and body in one place.
// The world is a fixed 2800x2000 star system; the camera follows the ship, so no rule
// below depends on the window size. The renderer scales a 1280x720 view to the window.
export const VIEW = { width: 1280, height: 720 };
export const WORLD = { width: 2800, height: 2000 };
export const STEP = 1 / 60;

// Ship handling: thrust acceleration, drag, and the speeds that count as "slow enough".
export const SHIP = {
  radius: 14,
  accel: 260,
  maxSpeed: 320,
  brake: 300,
  turnRate: 4.2,
  fuelBurn: 2.6, // fuel per second of full thrust
  fuelMax: 100,
  hullMax: 100,
  cargoMax: 40, // units of ore+ice the hold can carry
  scanRange: 260,
  dockRange: 78,
  dockSpeed: 46,
};

export const ECONOMY = {
  oreValue: 12, // credits per unit of ore sold at the station
  iceValue: 9, // credits per unit of ice sold at the station
  dataValue: 25, // credits per unit of survey data sold at the station
  fuelPrice: 0.6, // credits per unit of fuel bought at the station
  repairPrice: 0.8, // credits per unit of hull repaired at the station
  startCredits: 40,
};

// Scan takes this long (seconds) held inside scan range; mining yields per second docked.
export const SCAN = { seconds: 3.0, ringSpeed: 2.4 };
export const MINE = { orePerSec: 1.6, icePerSec: 1.6, dataPerSec: 1.0 };

// Hazards: asteroids drift and hurt on impact; the star cooks the hull up close.
export const HAZARD = {
  asteroidCount: 20,
  asteroidDamage: 7,
  asteroidBounce: 0.6,
  starHeatRadius: 330,
  starHeatDps: 7,
  collisionCooldown: 0.8,
};

// A body is a place worth reaching: a planet, a moon, the station or an anomaly.
// x/y are world coordinates, radius the drawn size, kind what it yields.
// ore/ice/data are the units hidden there; anomaly is flavour text revealed by a scan.
export const BODIES = [
  { id: 'kestrel', name: 'Waystation Kestrel', kind: 'station', x: 1400, y: 1560, radius: 46, ore: 0, ice: 0, data: 0, colour: '#9fd8ff', note: 'Fuel, repairs and a buyer for everything you haul.' },
  { id: 'vermilion', name: 'Vermilion', kind: 'planet', x: 560, y: 520, radius: 74, ore: 26, ice: 0, data: 0, colour: '#e0653a', note: 'Rust-red deserts. Rich veins of ferric ore under the dust.' },
  { id: 'glacier', name: 'Glacier', kind: 'planet', x: 2280, y: 480, radius: 66, ore: 0, ice: 30, data: 0, colour: '#bfe9ff', note: 'A frozen ocean world. Ice cores cut clean and sell well.' },
  { id: 'thistle', name: 'Thistle', kind: 'planet', x: 2240, y: 1560, radius: 58, ore: 6, ice: 8, data: 12, colour: '#7ddba3', note: 'Thick green cloud decks. Old beacons hum under the storms.' },
  { id: 'cinder', name: 'Cinder', kind: 'moon', x: 830, y: 1620, radius: 40, ore: 16, ice: 0, data: 6, colour: '#c9a06a', note: 'A scorched moon. Ore seams and one dead relay, still warm.' },
  { id: 'choir', name: 'The Choir', kind: 'anomaly', x: 1420, y: 330, radius: 34, ore: 0, ice: 0, data: 16, colour: '#d9a7ff', note: 'A drifting signal that answers back in your own callsign.' },
  { id: 'hollow', name: 'Hollow Reef', kind: 'anomaly', x: 2620, y: 1120, radius: 30, ore: 10, ice: 6, data: 8, colour: '#ffd28a', note: 'A reef of dead ships, picked clean except for the holds.' },
];

export const PALETTE = {
  backdrop: '#05070f',
  deep: '#0a0f1e',
  star: '#e8ecff',
  panel: 'rgba(10, 16, 32, 0.86)',
  panelEdge: '#2c3a5e',
  text: '#e8ecff',
  muted: '#93a0c4',
  dim: '#5d6b8f',
  fuel: '#ffb454',
  hull: '#6fe3a5',
  credits: '#ffd76a',
  ore: '#ff8a5c',
  ice: '#8fd8ff',
  data: '#d9a7ff',
  scan: '#7df9d8',
  danger: '#ff5d5d',
  nav: '#7df9d8',
};

export const FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Where the best chart percentage is kept between visits (this browser only). */
export const BEST_KEY = 'starfall-cartographer.best';
