// Boot and the one loop: input is read every frame, the world advances in fixed
// 1/60 s steps (several in a slow frame, none in a fast one), and the renderer paints
// what is there. The game moves between four screens: title, play, paused and over.
// The mouse position is converted to world coordinates here, so the ship steers
// toward the pointer wherever the camera sits.
//
// ?seed=N fixes the starfield and asteroid drift. ?shot=start|play|mid|end (with
// &seed=N) stages that scene instead of running the loop, paints it twice and sets
// window.__shotReady for a screenshot.
import { BEST_KEY, STEP, VIEW, WORLD } from './config.js';
import { createRandom } from './random.js';
import { createWorld, EVENT_HIT, EVENT_LOSE, EVENT_MINED, EVENT_SCAN_DONE, EVENT_SOLD, EVENT_WIN } from './world.js';
import { ACTION_CONFIRM, ACTION_PAUSE, createInput } from './input.js';
import { createAudio } from './audio.js';
import { createRenderer, SCREEN_OVER, SCREEN_PAUSED, SCREEN_PLAY, SCREEN_TITLE } from './render.js';
import { stageShot } from './shots.js';

/** The longest frame the loop catches up on; a longer stall (a hidden tab) is dropped. */
const MAX_FRAME = 0.25;

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const seedParam = Number.parseInt(params.get('seed') ?? '', 10);
const seed = Number.isInteger(seedParam) ? seedParam : Math.floor(Math.random() * 4294967296);

const canvas = document.getElementById('game');
const status = document.getElementById('status');
const world = createWorld(createRandom(seed));
const renderer = createRenderer(canvas);
const audio = createAudio();
const input = createInput(canvas);

// Test hook: lets an automated play-test read the live state. Harmless in play.
window.__starfall = { world };

function readBest() {
  try {
    return Number.parseInt(window.localStorage.getItem(BEST_KEY) ?? '0', 10) || 0;
  } catch {
    return 0;
  }
}

function saveBest(value) {
  try {
    window.localStorage.setItem(BEST_KEY, String(value));
  } catch {
    // Storage can be off (private windows): the best chart then lasts this visit only.
  }
}

// The camera's top-left corner in world coordinates, recomputed each frame so the
// pointer's screen position converts to the world point under it.
function cameraOrigin() {
  const ship = world.state.ship;
  const x = Math.min(Math.max(ship.x - VIEW.width / 2, 0), WORLD.width - VIEW.width);
  const y = Math.min(Math.max(ship.y - VIEW.height / 2, 0), WORLD.height - VIEW.height);
  return { x, y };
}

function runShot(name) {
  const scene = stageShot(name, world);
  let painted = 0;
  function paint() {
    renderer.draw(world.state, scene.screen, scene.best, scene.navTarget, world.state.elapsed);
    painted += 1;
    if (painted < 2) requestAnimationFrame(paint);
    else window.__shotReady = true;
  }
  requestAnimationFrame(paint);
}

function runGame() {
  let screen = SCREEN_TITLE;
  let best = readBest();
  let accumulator = 0;
  let last = performance.now();
  let navTarget = null;
  let scanSoundAt = 0;

  // Screen readers (and anyone watching the page's text) hear screen changes.
  function announce(message) {
    status.textContent = message;
  }

  function startGame() {
    world.reset();
    accumulator = 0;
    navTarget = null;
    screen = SCREEN_PLAY;
    audio.unlock();
    announce('Playing. Scan every world, mine what you find, sell it at Kestrel.');
  }

  function endGame() {
    screen = SCREEN_OVER;
    if (world.state.charted > best) {
      best = world.state.charted;
      saveBest(best);
    }
    if (world.state.won) {
      audio.win();
      announce(`Chart complete. Score ${world.state.score}.`);
    } else {
      audio.lose();
      announce(`Survey lost. ${world.state.loseReason} Score ${world.state.score}.`);
    }
  }

  function handleActions() {
    const actions = input.takeActions(ACTION_CONFIRM | ACTION_PAUSE);
    if (actions & ACTION_CONFIRM && (screen === SCREEN_TITLE || screen === SCREEN_OVER)) startGame();
    else if (actions & ACTION_PAUSE && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      audio.setThrust(false);
      announce('Paused.');
    } else if (actions & (ACTION_PAUSE | ACTION_CONFIRM) && screen === SCREEN_PAUSED) {
      screen = SCREEN_PLAY;
      announce('Playing.');
    }
  }

  function step() {
    if (screen === SCREEN_TITLE) {
      // The title screen's backdrop drifts: the ship idles near the station.
      const idle = { thrust: 0, turn: 0, brake: false, scan: false, dock: false, undock: false, mouseActive: false, mouseX: 0, mouseY: 0 };
      world.step(STEP, idle);
      return;
    }
    const raw = input.read();
    const cam = cameraOrigin();
    const scale = canvas.clientWidth / VIEW.width;
    const stepInput = {
      thrust: raw.thrust,
      turn: raw.turn,
      brake: raw.brake,
      scan: raw.scan,
      dock: raw.dock,
      undock: raw.undock,
      mouseActive: raw.mouseActive,
      // The pointer steers in screen pixels; the world wants world coordinates.
      mouseX: cam.x + raw.mouseX / scale,
      mouseY: cam.y + raw.mouseY / scale,
    };
    const events = world.step(STEP, stepInput);
    audio.setThrust(world.state.ship.thrusting && screen === SCREEN_PLAY);
    if (events & EVENT_SCAN_DONE) audio.scanDone();
    else if (world.state.scanning && world.state.elapsed - scanSoundAt > 0.5) {
      scanSoundAt = world.state.elapsed;
      audio.scanTick();
    }
    if (events & EVENT_MINED) audio.mineTick();
    if (events & EVENT_SOLD) audio.sell();
    if (events & EVENT_HIT) audio.hit();
    if (events & EVENT_LOSE || events & EVENT_WIN) endGame();
    // Nav target: the nearest unscanned body, so the player always sees the next job.
    navTarget = null;
    let bestD = Infinity;
    for (const body of world.state.bodies) {
      if (body.kind === 'station' || body.scanned) continue;
      const d = Math.hypot(body.x - world.state.ship.x, body.y - world.state.ship.y);
      if (d < bestD) { bestD = d; navTarget = body; }
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    accumulator += Math.min((now - last) / 1000, MAX_FRAME);
    last = now;
    handleActions();
    if (screen === SCREEN_TITLE || screen === SCREEN_PLAY) {
      while (accumulator >= STEP && (screen === SCREEN_TITLE || screen === SCREEN_PLAY)) {
        step();
        accumulator -= STEP;
      }
    } else {
      accumulator = 0;
    }
    renderer.draw(world.state, screen, best, navTarget, world.state.elapsed);
  }

  // Leaving the tab pauses a running game rather than letting fuel burn unseen.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && screen === SCREEN_PLAY) {
      screen = SCREEN_PAUSED;
      audio.setThrust(false);
      announce('Paused.');
    }
  });

  announce('Starfall Cartographer. Press Space or click to launch.');
  requestAnimationFrame(frame);
}

if (shot) runShot(shot);
else runGame();
