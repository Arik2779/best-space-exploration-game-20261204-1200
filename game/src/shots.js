// The screenshot scenes behind ?shot=start|play|mid|end. Each one plays the real
// rules forward from a fresh world for a fixed number of steps, steered by a simple
// autopilot (fly to the nearest unscanned body, scan it, dock and mine, refuel at
// the station when low), so every frame is what a real game looks like and the same
// seed always gives the same frame.
import { ECONOMY, SHIP, STEP } from './config.js';
import { SCREEN_OVER, SCREEN_PLAY, SCREEN_TITLE } from './render.js';

const START_SECONDS = 5;
const PLAY_SECONDS = 34;
const MID_LIMIT_SECONDS = 240;
const END_LIMIT_SECONDS = 900;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

/**
 * The point to steer at when flying from `from` to `to`: the target itself, unless
 * the straight line would cross the star's heat zone, in which case a detour point
 * pushed radially out from the star to a safe distance. Keeps the autopilot (and
 * the screenshots) out of the cooking zone.
 */
function steerPoint(from, to, star) {
  const SAFE = 580;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) return to;
  let t = ((star.x - from.x) * dx + (star.y - from.y) * dy) / lenSq;
  t = clamp(t, 0, 1);
  const cx = from.x + dx * t;
  const cy = from.y + dy * t;
  const cd = Math.hypot(cx - star.x, cy - star.y);
  if (cd >= SAFE) return to;
  const ox = cx - star.x;
  const oy = cy - star.y;
  const od = Math.hypot(ox, oy) || 1;
  return { x: star.x + (ox / od) * SAFE, y: star.y + (oy / od) * SAFE };
}

/**
 * One autopilot decision for the current state: returns the input the world eats.
 * The pilot aims at a point, thrusts when the nose is roughly on it, brakes when
 * close or fast, scans in range, docks when slow and close, and undocks when the
 * hold is full or the body is picked clean.
 */
function autopilot(world) {
  const state = world.state;
  const ship = state.ship;
  const bodies = state.bodies;
  const input = {
    thrust: 0, turn: 0, brake: false, scan: false, dock: false, undock: false,
    mouseActive: true, mouseX: ship.x, mouseY: ship.y,
  };
  if (state.docked) {
    if (state.docked === 'station') {
      // Station services run on their own; leave once the tanks are full, or once
      // there is enough fuel to fly and nothing left to sell or buy with.
      const broke = state.credits < ECONOMY.fuelPrice;
      if (ship.fuel > 98 && ship.hull > 98) input.undock = true;
      else if (ship.fuel >= 55 && broke && state.cargo.ore + state.cargo.ice + state.cargo.data <= 0) input.undock = true;
      return input;
    }
    const body = state.dockedBody;
    const done = body.ore - body.minedOre <= 0 && body.ice - body.minedIce <= 0 && body.data - body.minedData <= 0;
    if (done || state.cargo.ore + state.cargo.ice + state.cargo.data >= SHIP.cargoMax - 0.5) input.undock = true;
    return input;
  }

  // Choose a target: the station when fuel is low or the hold is full, else the
  // nearest unscanned body — unless a scanned body with resources left is clearly
  // closer, in which case mine it first. That interleaves surveying and mining
  // instead of saving all the mining for the end.
  const station = bodies[0];
  const cargoUnits = state.cargo.ore + state.cargo.ice + state.cargo.data;
  let target = null;
  if (ship.fuel < 32 || cargoUnits >= SHIP.cargoMax - 0.5) {
    target = station;
  } else {
    let unscanned = null;
    let du = Infinity;
    let mineable = null;
    let dm = Infinity;
    for (const body of bodies) {
      if (body.kind === 'station') continue;
      const d = Math.hypot(body.x - ship.x, body.y - ship.y);
      if (!body.scanned) {
        if (d < du) { du = d; unscanned = body; }
      } else {
        const left = (body.ore - body.minedOre) + (body.ice - body.minedIce) + (body.data - body.minedData);
        if (left > 0 && d < dm) { dm = d; mineable = body; }
      }
    }
    if (mineable && (!unscanned || dm < du * 0.75)) target = mineable;
    else target = unscanned || mineable || station;
  }

  const dx = target.x - ship.x;
  const dy = target.y - ship.y;
  const distance = Math.hypot(dx, dy);
  const speed = Math.hypot(ship.vx, ship.vy);
  const stopDistance = (speed * speed) / (2 * SHIP.accel * 0.8) + 30;

  // Steer at the detour point when the straight line would cross the star's heat.
  const aim = steerPoint(ship, target, state.star);
  input.mouseX = aim.x;
  input.mouseY = aim.y;

  // In scan range of an unscanned body: hold still-ish and scan.
  if (target.kind !== 'station' && !target.scanned && distance - target.radius < SHIP.scanRange) {
    input.scan = true;
    if (speed > 60) input.brake = true;
    return input;
  }
  // Close and slow to a body: dock.
  if (distance - target.radius < SHIP.dockRange && speed < SHIP.dockSpeed) {
    input.dock = true;
    return input;
  }
  // Otherwise fly: thrust toward the aim point unless we must brake to arrive slow.
  const wantAngle = Math.atan2(aim.y - ship.y, aim.x - ship.x);
  let diff = wantAngle - ship.angle;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  input.turn = clamp(diff * 2.2, -1, 1);
  if (distance < stopDistance && speed > 60) input.brake = true;
  else if (Math.abs(diff) < 0.9) input.thrust = 1;
  return input;
}

/**
 * Set `world` to the named scene (start, play, mid or end; any other name is start)
 * and return the screen to draw over it, the best chart to show, and the nav target
 * the autopilot was chasing (so the play frames show the route line).
 */
export function stageShot(name, world) {
  world.reset();
  if (name !== 'play' && name !== 'mid' && name !== 'end') {
    // Start: the title screen over a calm berth — the ship idles at the station,
    // nothing thrusts, nothing takes damage.
    const idle = { thrust: 0, turn: 0, brake: false, scan: false, dock: false, undock: false, mouseActive: false, mouseX: 0, mouseY: 0 };
    for (let i = 0; i < START_SECONDS / STEP; i += 1) world.step(STEP, idle);
    return { screen: SCREEN_TITLE, best: 0, navTarget: world.state.bodies[1] };
  }
  if (name === 'mid') {
    // Mid: fly until the first mining dock, then mine a while so the hold visibly
    // fills and the log shows real discoveries.
    let navTarget = null;
    for (let i = 0; i < MID_LIMIT_SECONDS / STEP; i += 1) {
      const input = autopilot(world);
      navTarget = { x: input.mouseX, y: input.mouseY };
      world.step(STEP, input);
      if (world.state.over) break;
      if (world.state.docked === 'mine') {
        for (let j = 0; j < 9 / STEP; j += 1) world.step(STEP, autopilot(world));
        break;
      }
    }
    return { screen: world.state.over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.charted, navTarget };
  }
  const limit = name === 'end' ? END_LIMIT_SECONDS : PLAY_SECONDS;
  let navTarget = null;
  for (let i = 0; i < limit / STEP; i += 1) {
    const input = autopilot(world);
    navTarget = input.mouseActive ? { x: input.mouseX, y: input.mouseY } : null;
    world.step(STEP, input);
    if (world.state.over) break;
  }
  const over = world.state.over;
  return { screen: over ? SCREEN_OVER : SCREEN_PLAY, best: world.state.charted, navTarget };
}
