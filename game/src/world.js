// The game's rules and state, with no drawing and no browser in it: the ship, the
// star system's bodies, scanning, docking, mining, fuel, hull, cargo, the discovery
// log, and the win/lose conditions. step() advances one fixed step and returns what
// happened as bit flags, so the caller can react (sound, announcements) without the
// world knowing about screens. Nothing here allocates after createWorld returns.
import { BODIES, ECONOMY, HAZARD, MINE, SCAN, SHIP, WORLD } from './config.js';

export const EVENT_SCAN_DONE = 1;
export const EVENT_MINED = 2;
export const EVENT_DOCKED = 4;
export const EVENT_HIT = 8;
export const EVENT_SOLD = 16;
export const EVENT_WIN = 32;
export const EVENT_LOSE = 64;
export const EVENT_REFUEL = 128;
export const EVENT_LOG = 256;

const STAR = { x: 1400, y: 1000, radius: 120 };
const TAU = Math.PI * 2;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}
function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function createWorld(random) {
  // Bodies are fixed by config; each gets live scan/mined state and a slow drift for
  // anomalies so the map feels alive without moving the places a player must reach.
  const bodies = BODIES.map((def) => ({
    ...def,
    scanned: false,
    scanProgress: 0,
    minedOre: 0,
    minedIce: 0,
    minedData: 0,
    driftAngle: random() * TAU,
    driftSpeed: def.kind === 'anomaly' ? 0.02 + random() * 0.02 : 0,
    baseX: def.x,
    baseY: def.y,
  }));

  // Asteroids live in a belt ring around the star; each drifts slowly and spins.
  const asteroids = [];
  for (let i = 0; i < HAZARD.asteroidCount; i += 1) {
    const angle = random() * TAU;
    const radius = 420 + random() * 620;
    asteroids.push({
      x: STAR.x + Math.cos(angle) * radius,
      y: STAR.y + Math.sin(angle) * radius * 0.8,
      vx: (random() - 0.5) * 14,
      vy: (random() - 0.5) * 14,
      radius: 9 + random() * 16,
      spin: random() * TAU,
      spinSpeed: (random() - 0.5) * 1.2,
    });
  }

  // The background starfield: three depth layers of fixed points across the world.
  const stars = [];
  for (let layer = 0; layer < 3; layer += 1) {
    const count = 90 - layer * 22;
    for (let i = 0; i < count; i += 1) {
      stars.push({
        x: random() * WORLD.width,
        y: random() * WORLD.height,
        size: 0.6 + layer * 0.7 + random() * 0.9,
        twinkle: random() * TAU,
        layer,
      });
    }
  }

  const ship = {
    x: BODIES[0].x, y: BODIES[0].y + 130, vx: 0, vy: 0, angle: -Math.PI / 2,
    fuel: SHIP.fuelMax, hull: SHIP.hullMax, thrusting: false,
  };
  const cargo = { ore: 0, ice: 0, data: 0 };
  const log = [];
  const state = {
    ship, cargo, bodies, asteroids, stars, star: STAR,
    credits: ECONOMY.startCredits,
    elapsed: 0,
    charted: 0,
    score: 0,
    docked: null,
    dockedBody: null,
    scanning: null,
    scanFlash: 0,
    hitCooldown: 0,
    minedTotal: 0,
    over: false,
    won: false,
    loseReason: '',
    log,
  };

  function logLine(text) {
    log.push({ t: state.elapsed, text });
    if (log.length > 40) log.shift();
    return EVENT_LOG;
  }

  function cargoUnits() {
    return cargo.ore + cargo.ice + cargo.data;
  }

  function chartPercent() {
    let done = 0;
    for (const body of bodies) {
      if (body.kind === 'station') continue;
      if (body.scanned) done += 1;
    }
    return Math.round((done / (bodies.length - 1)) * 100);
  }

  function updateScore() {
    const cargoValue = cargo.ore * ECONOMY.oreValue + cargo.ice * ECONOMY.iceValue + cargo.data * ECONOMY.dataValue;
    state.score = Math.round(state.credits + cargoValue + state.charted * 10);
  }

  // Win: every world scanned AND at least a 10-unit sample mined — a chart with
  // no samples is a rumour, not a survey. Returns EVENT_WIN when it fires.
  function checkWin() {
    if (state.over || state.charted < 100 || state.minedTotal < 10) return 0;
    state.over = true;
    state.won = true;
    updateScore();
    return EVENT_WIN | logLine('CHART COMPLETE — every world mapped and sampled. Survey done!');
  }

  function reset() {
    // Launch from the station's berth, clear of the star's heat and the belt.
    ship.x = bodies[0].x;
    ship.y = bodies[0].y + 130;
    ship.vx = 0;
    ship.vy = 0;
    ship.angle = -Math.PI / 2;
    ship.fuel = SHIP.fuelMax;
    ship.hull = SHIP.hullMax;
    ship.thrusting = false;
    cargo.ore = 0;
    cargo.ice = 0;
    cargo.data = 0;
    for (const body of bodies) {
      body.scanned = false;
      body.scanProgress = 0;
      body.minedOre = 0;
      body.minedIce = 0;
      body.minedData = 0;
      body.x = body.baseX;
      body.y = body.baseY;
    }
    state.credits = ECONOMY.startCredits;
    state.elapsed = 0;
    state.charted = 0;
    state.score = 0;
    state.docked = null;
    state.dockedBody = null;
    state.scanning = null;
    state.scanFlash = 0;
    state.hitCooldown = 0;
    state.minedTotal = 0;
    state.over = false;
    state.won = false;
    state.loseReason = '';
    log.length = 0;
    logLine('Survey launched from Waystation Kestrel. Chart the Ember system.');
    logLine('Scan every world, mine what you find, sell at the station.');
    updateScore();
  }

  function nearestBody(maxRange) {
    let best = null;
    let bestD = maxRange;
    for (const body of bodies) {
      const d = dist(ship.x, ship.y, body.x, body.y) - body.radius;
      if (d < bestD) {
        bestD = d;
        best = body;
      }
    }
    return best;
  }

  /** Dock, refuel, repair and sell — only at the station, only when slow and close. */
  function tryDock() {
    const station = bodies[0];
    const d = dist(ship.x, ship.y, station.x, station.y) - station.radius;
    const speed = Math.hypot(ship.vx, ship.vy);
    if (d < SHIP.dockRange && speed < SHIP.dockSpeed) {
      state.docked = 'station';
      state.dockedBody = station;
      ship.vx = 0;
      ship.vy = 0;
      return EVENT_DOCKED;
    }
    return 0;
  }

  function stationServices() {
    let events = 0;
    const soldOre = cargo.ore;
    const soldIce = cargo.ice;
    const soldData = cargo.data;
    const earned = Math.round(soldOre * ECONOMY.oreValue + soldIce * ECONOMY.iceValue + soldData * ECONOMY.dataValue);
    if (earned > 0) {
      state.credits += earned;
      cargo.ore = 0;
      cargo.ice = 0;
      cargo.data = 0;
      events |= logLine(`Sold cargo at Kestrel: +${earned} cr (${Math.round(soldOre)} ore, ${Math.round(soldIce)} ice, ${Math.round(soldData)} data).`) | EVENT_SOLD;
    }
    const fuelNeed = SHIP.fuelMax - ship.fuel;
    // Buy as much fuel as the credits cover, so a broke pilot is never stranded
    // at the station with an empty tank and no way to earn.
    const fuelAfford = Math.min(fuelNeed, Math.floor(state.credits / ECONOMY.fuelPrice));
    if (fuelAfford > 0.5) {
      const fuelCost = Math.ceil(fuelAfford * ECONOMY.fuelPrice);
      state.credits -= fuelCost;
      ship.fuel += fuelAfford;
      events |= logLine(`Refuelled +${Math.round(fuelAfford)} fuel at Kestrel (-${fuelCost} cr).`) | EVENT_REFUEL;
    }
    const hullNeed = SHIP.hullMax - ship.hull;
    const hullAfford = Math.min(hullNeed, Math.floor(state.credits / ECONOMY.repairPrice));
    if (hullAfford > 0.5) {
      const repairCost = Math.ceil(hullAfford * ECONOMY.repairPrice);
      state.credits -= repairCost;
      ship.hull += hullAfford;
      events |= logLine(`Hull patched +${Math.round(hullAfford)} at Kestrel (-${repairCost} cr).`);
    }
    updateScore();
    return events;
  }

  /**
   * One fixed step. `input` carries thrust axes (-1..1), a turn axis, scan/dock
   * requests and the mouse position in world coordinates. Returns event flags.
   */
  function step(dt, input) {
    if (state.over) return 0;
    let events = 0;
    state.elapsed += dt;
    if (state.hitCooldown > 0) state.hitCooldown -= dt;
    if (state.scanFlash > 0) state.scanFlash -= dt;

    // Anomalies drift on slow circles around their anchor point.
    for (const body of bodies) {
      if (body.driftSpeed > 0) {
        body.driftAngle += body.driftSpeed * dt;
        body.x = body.baseX + Math.cos(body.driftAngle) * 26;
        body.y = body.baseY + Math.sin(body.driftAngle) * 26;
      }
    }
    for (const rock of asteroids) {
      rock.x += rock.vx * dt;
      rock.y += rock.vy * dt;
      rock.spin += rock.spinSpeed * dt;
      if (rock.x < 60 || rock.x > WORLD.width - 60) rock.vx *= -1;
      if (rock.y < 60 || rock.y > WORLD.height - 60) rock.vy *= -1;
    }

    // Docked: the ship sits still; mining or station services run instead of flight.
    if (state.docked) {
      const body = state.dockedBody;
      if (input.undock) {
        state.docked = null;
        state.dockedBody = null;
        events |= logLine(`Undocked from ${body.name}.`);
      } else if (state.docked === 'station') {
        events |= stationServices();
      } else if (cargoUnits() < SHIP.cargoMax) {
        const oreLeft = body.ore - body.minedOre;
        const iceLeft = body.ice - body.minedIce;
        const dataLeft = body.data - body.minedData;
        let mined = false;
        if (oreLeft > 0) {
          const take = Math.min(MINE.orePerSec * dt, oreLeft, SHIP.cargoMax - cargoUnits());
          cargo.ore += take;
          body.minedOre += take;
          state.minedTotal += take;
          mined = true;
        }
        if (iceLeft > 0 && cargoUnits() < SHIP.cargoMax) {
          const take = Math.min(MINE.icePerSec * dt, iceLeft, SHIP.cargoMax - cargoUnits());
          cargo.ice += take;
          body.minedIce += take;
          state.minedTotal += take;
          mined = true;
        }
        if (dataLeft > 0 && cargoUnits() < SHIP.cargoMax) {
          const take = Math.min(MINE.dataPerSec * dt, dataLeft, SHIP.cargoMax - cargoUnits());
          cargo.data += take;
          body.minedData += take;
          state.minedTotal += take;
          mined = true;
        }
        if (mined) events |= EVENT_MINED;
        if (oreLeft <= 0 && iceLeft <= 0 && dataLeft <= 0) {
          events |= logLine(`${body.name} is picked clean. Nothing left to mine here.`);
          state.docked = null;
          state.dockedBody = null;
        }
      }
      state.charted = chartPercent();
      events |= checkWin();
      updateScore();
      return events;
    }

    // Flight: rotate toward the mouse when one is given, else steer with keys.
    if (input.mouseActive) {
      const want = Math.atan2(input.mouseY - ship.y, input.mouseX - ship.x);
      let diff = want - ship.angle;
      while (diff > Math.PI) diff -= TAU;
      while (diff < -Math.PI) diff += TAU;
      ship.angle += clamp(diff, -SHIP.turnRate * dt, SHIP.turnRate * dt);
    } else if (input.turn !== 0) {
      ship.angle += input.turn * SHIP.turnRate * dt;
    }

    const thrusting = input.thrust > 0 && ship.fuel > 0;
    ship.thrusting = thrusting;
    if (thrusting) {
      ship.vx += Math.cos(ship.angle) * SHIP.accel * input.thrust * dt;
      ship.vy += Math.sin(ship.angle) * SHIP.accel * input.thrust * dt;
      ship.fuel = Math.max(0, ship.fuel - SHIP.fuelBurn * input.thrust * dt);
    }
    if (input.brake) {
      const speed = Math.hypot(ship.vx, ship.vy);
      if (speed > 0) {
        const drop = Math.min(speed, SHIP.brake * dt);
        ship.vx -= (ship.vx / speed) * drop;
        ship.vy -= (ship.vy / speed) * drop;
      }
    }
    // Gentle drag keeps drift controllable without killing the feeling of momentum.
    ship.vx *= 1 - 0.12 * dt;
    ship.vy *= 1 - 0.12 * dt;
    const speed = Math.hypot(ship.vx, ship.vy);
    if (speed > SHIP.maxSpeed) {
      ship.vx = (ship.vx / speed) * SHIP.maxSpeed;
      ship.vy = (ship.vy / speed) * SHIP.maxSpeed;
    }
    ship.x = clamp(ship.x + ship.vx * dt, 24, WORLD.width - 24);
    ship.y = clamp(ship.y + ship.vy * dt, 24, WORLD.height - 24);
    if ((ship.x === 24 || ship.x === WORLD.width - 24) && Math.abs(ship.vx) > 4) ship.vx *= -0.4;
    if ((ship.y === 24 || ship.y === WORLD.height - 24) && Math.abs(ship.vy) > 4) ship.vy *= -0.4;

    // The star is solid: flying into Ember bounces the ship off its surface.
    const starD2 = dist(ship.x, ship.y, STAR.x, STAR.y);
    if (starD2 < STAR.radius + SHIP.radius) {
      const nx = (ship.x - STAR.x) / (starD2 || 1);
      const ny = (ship.y - STAR.y) / (starD2 || 1);
      ship.x = STAR.x + nx * (STAR.radius + SHIP.radius);
      ship.y = STAR.y + ny * (STAR.radius + SHIP.radius);
      const dot = ship.vx * nx + ship.vy * ny;
      if (dot < 0) {
        ship.vx -= 2 * dot * nx;
        ship.vy -= 2 * dot * ny;
        ship.vx *= 0.5;
        ship.vy *= 0.5;
      }
      if (state.hitCooldown <= 0) {
        ship.hull -= 5;
        state.hitCooldown = HAZARD.collisionCooldown;
        events |= EVENT_HIT | logLine('Hull grazed the surface of Ember. -5 hull.');
      }
    }

    // The star cooks the hull when the ship flies too close to it.
    const starD = dist(ship.x, ship.y, STAR.x, STAR.y) - STAR.radius;
    if (starD < HAZARD.starHeatRadius) {
      ship.hull -= HAZARD.starHeatDps * dt;
      if (state.hitCooldown <= 0) {
        state.hitCooldown = 1.2;
        events |= logLine('Warning: hull temperature critical near Ember. Pull away!');
      }
    }

    // Asteroid impacts: a bounce, hull damage, and a log line.
    if (state.hitCooldown <= 0) {
      for (const rock of asteroids) {
        const d = dist(ship.x, ship.y, rock.x, rock.y);
        if (d < rock.radius + SHIP.radius) {
          const nx = (ship.x - rock.x) / (d || 1);
          const ny = (ship.y - rock.y) / (d || 1);
          ship.vx = nx * 170 + rock.vx;
          ship.vy = ny * 170 + rock.vy;
          ship.hull -= HAZARD.asteroidDamage;
          state.hitCooldown = HAZARD.collisionCooldown;
          events |= EVENT_HIT | logLine(`Asteroid strike! Hull -${HAZARD.asteroidDamage}.`);
          break;
        }
      }
    }

    // Scanning: hold the scan key (or mouse) inside range of an unscanned body.
    const target = nearestBody(SHIP.scanRange);
    state.scanning = null;
    if (input.scan && target && !target.scanned) {
      state.scanning = target;
      target.scanProgress += dt / SCAN.seconds;
      state.scanFlash = 0.12;
      if (target.scanProgress >= 1) {
        target.scanned = true;
        target.scanProgress = 1;
        state.charted = chartPercent();
        const yields = [];
        if (target.ore > 0) yields.push(`${target.ore} ore`);
        if (target.ice > 0) yields.push(`${target.ice} ice`);
        if (target.data > 0) yields.push(`${target.data} data`);
        events |= EVENT_SCAN_DONE | logLine(`Surveyed ${target.name}: ${yields.length > 0 ? yields.join(', ') : 'no resources'}. ${target.note}`);
        updateScore();
      }
    }

    // Docking: slow and close to any body, press the dock key.
    if (input.dock) {
      const body = nearestBody(SHIP.dockRange);
      if (body && body.kind !== 'station') {
        const bodySpeed = Math.hypot(ship.vx, ship.vy);
        if (bodySpeed < SHIP.dockSpeed) {
          if (!body.scanned) {
            events |= logLine(`${body.name} is unscanned — scan it first (hold E in range).`);
          } else {
            state.docked = 'mine';
            state.dockedBody = body;
            ship.vx = 0;
            ship.vy = 0;
            events |= EVENT_DOCKED | logLine(`Docked at ${body.name}. Mining...`);
          }
        } else {
          events |= logLine('Too fast to dock — brake first (S).');
        }
      } else if (body && body.kind === 'station') {
        events |= tryDock();
        if (state.docked === 'station') events |= logLine('Docked at Waystation Kestrel. Cargo sold, tanks filled.');
      }
    }

    // Lose: hull gone, or fuel gone while adrift away from the station.
    if (ship.hull <= 0) {
      ship.hull = 0;
      state.over = true;
      state.won = false;
      state.loseReason = 'Hull destroyed. The survey ends in the dark.';
      events |= EVENT_LOSE | logLine(state.loseReason);
    } else if (ship.fuel <= 0 && !state.docked) {
      const station = bodies[0];
      const d = dist(ship.x, ship.y, station.x, station.y) - station.radius;
      if (d > SHIP.dockRange + 40 && Math.hypot(ship.vx, ship.vy) < 12) {
        state.over = true;
        state.won = false;
        state.loseReason = 'Fuel exhausted, adrift far from Kestrel. The survey ends here.';
        events |= EVENT_LOSE | logLine(state.loseReason);
      }
    }

    state.charted = chartPercent();
    events |= checkWin();
    updateScore();
    return events;
  }

  reset();
  return { state, reset, step, star: STAR, cargoUnits, chartPercent };
}
