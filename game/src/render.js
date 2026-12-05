// Drawing only: the world's state and the current screen in, pixels out. A camera
// follows the ship across the 2800x2000 system and paints a 1280x720 view scaled to
// the window; the HUD, minimap and discovery log are drawn in screen space on top.
// Everything is canvas 2D shapes and text — no images, no network.
import { PALETTE, SHIP, VIEW, WORLD } from './config.js';

export const SCREEN_TITLE = 'title';
export const SCREEN_PLAY = 'play';
export const SCREEN_PAUSED = 'paused';
export const SCREEN_OVER = 'over';

const LOG_WIDTH = 320;
const LOG_LINES = 9;
const MAP_SIZE = 168;
const TAU = Math.PI * 2;

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

export function createRenderer(canvas) {
  const context = canvas.getContext('2d');
  const view = { scale: 1, x: 0, y: 0 };
  const cam = { x: 0, y: 0 };

  function resize() {
    const ratio = window.devicePixelRatio || 1;
    const width = Math.round(window.innerWidth * ratio);
    const height = Math.round(window.innerHeight * ratio);
    canvas.width = width;
    canvas.height = height;
    view.scale = Math.min(width / VIEW.width, height / VIEW.height);
    view.x = (width - VIEW.width * view.scale) / 2;
    view.y = (height - VIEW.height * view.scale) / 2;
  }

  const fonts = new Map();
  function text(value, x, y, size, color, align, baseline) {
    if (!fonts.has(size)) fonts.set(size, `${size}px ${PALETTE_FONT}`);
    context.font = fonts.get(size);
    context.fillStyle = color;
    context.textAlign = align || 'left';
    context.textBaseline = baseline || 'alphabetic';
    context.fillText(value, x, y);
  }

  function bar(x, y, width, height, fraction, fill, label, valueText) {
    context.fillStyle = 'rgba(0,0,0,0.55)';
    context.fillRect(x - 1, y - 1, width + 2, height + 2);
    context.fillStyle = '#1a2338';
    context.fillRect(x, y, width, height);
    context.fillStyle = fill;
    context.fillRect(x, y, Math.max(0, width * clamp(fraction, 0, 1)), height);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(x - 0.5, y - 0.5, width + 1, height + 1);
    text(label, x, y - 6, 13, PALETTE.muted, 'left', 'alphabetic');
    if (valueText) text(valueText, x + width, y - 6, 13, PALETTE.text, 'right', 'alphabetic');
  }

  function circle(x, y, radius, fill) {
    context.fillStyle = fill;
    context.beginPath();
    context.arc(x, y, radius, 0, TAU);
    context.fill();
  }

  function drawStarfield(state, time) {
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(cam.x - 40, cam.y - 40, VIEW.width + 80, VIEW.height + 80);
    // Nebula wash: two soft radial glows fixed in the world.
    const nebulae = [
      { x: 500, y: 420, r: 520, c: 'rgba(64, 48, 120, 0.20)' },
      { x: 2350, y: 1500, r: 560, c: 'rgba(16, 90, 90, 0.18)' },
      { x: 1400, y: 1000, r: 700, c: 'rgba(120, 60, 20, 0.10)' },
    ];
    for (const neb of nebulae) {
      const grad = context.createRadialGradient(neb.x, neb.y, 0, neb.x, neb.y, neb.r);
      grad.addColorStop(0, neb.c);
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      context.fillStyle = grad;
      context.fillRect(neb.x - neb.r, neb.y - neb.r, neb.r * 2, neb.r * 2);
    }
    // Parallax: nearer layers move less with the camera. Each star's screen
    // position wraps across the view, so the field is endless in every direction.
    for (const star of state.stars) {
      const depth = 0.25 + star.layer * 0.3;
      const spanX = VIEW.width + 40;
      const spanY = VIEW.height + 40;
      const px = (((star.x - cam.x * depth) % spanX) + spanX) % spanX - 20;
      const py = (((star.y - cam.y * depth) % spanY) + spanY) % spanY - 20;
      const twinkle = 0.55 + 0.45 * Math.sin(time * 1.7 + star.twinkle);
      context.globalAlpha = twinkle;
      circle(cam.x + px, cam.y + py, star.size, star.layer === 2 ? '#cfe4ff' : PALETTE.star);
    }
    context.globalAlpha = 1;
  }

  function drawEmber(state) {
    const star = state.star;
    const glow = context.createRadialGradient(star.x, star.y, star.radius * 0.4, star.x, star.y, star.radius * 3.2);
    glow.addColorStop(0, 'rgba(255, 190, 90, 0.55)');
    glow.addColorStop(0.35, 'rgba(255, 120, 40, 0.22)');
    glow.addColorStop(1, 'rgba(255, 120, 40, 0)');
    context.fillStyle = glow;
    context.fillRect(star.x - star.radius * 3.2, star.y - star.radius * 3.2, star.radius * 6.4, star.radius * 6.4);
    const core = context.createRadialGradient(star.x - 18, star.y - 18, 8, star.x, star.y, star.radius);
    core.addColorStop(0, '#fff3c4');
    core.addColorStop(0.55, '#ffb347');
    core.addColorStop(1, '#e85d04');
    circle(star.x, star.y, star.radius, core);
    // Heat warning ring: the radius inside which the hull cooks.
    context.strokeStyle = 'rgba(255, 93, 93, 0.35)';
    context.setLineDash([8, 10]);
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(star.x, star.y, star.radius + 330, 0, TAU);
    context.stroke();
    context.setLineDash([]);
  }

  function drawBody(state, body, time) {
    const scanned = body.scanned;
    if (body.kind === 'station') {
      // Waystation Kestrel: a ring station with docking arms and blinking beacons.
      context.save();
      context.translate(body.x, body.y);
      context.rotate(time * 0.25);
      context.strokeStyle = '#9fd8ff';
      context.lineWidth = 7;
      context.beginPath();
      context.arc(0, 0, body.radius, 0, TAU);
      context.stroke();
      context.strokeStyle = '#4a6a8a';
      context.lineWidth = 3;
      context.beginPath();
      context.arc(0, 0, body.radius - 12, 0, TAU);
      context.stroke();
      context.restore();
      context.save();
      context.translate(body.x, body.y);
      for (let i = 0; i < 4; i += 1) {
        context.rotate(Math.PI / 2);
        context.fillStyle = '#7fb2d9';
        context.fillRect(-3, -body.radius - 14, 6, 16);
      }
      circle(0, 0, 16, '#cfe8ff');
      circle(0, 0, 7, '#2c4a6a');
      context.restore();
      if (Math.floor(time * 2) % 2 === 0) circle(body.x, body.y - body.radius - 14, 3, '#ff5d5d');
      return;
    }
    if (body.kind === 'anomaly') {
      // A pulsing signal diamond with orbiting motes.
      const pulse = 1 + 0.12 * Math.sin(time * 2.4);
      context.save();
      context.translate(body.x, body.y);
      context.rotate(time * 0.5);
      context.globalAlpha = 0.85;
      context.strokeStyle = body.colour;
      context.lineWidth = 2.5;
      context.beginPath();
      context.moveTo(0, -body.radius * pulse);
      context.lineTo(body.radius * 0.7 * pulse, 0);
      context.lineTo(0, body.radius * pulse);
      context.lineTo(-body.radius * 0.7 * pulse, 0);
      context.closePath();
      context.stroke();
      context.restore();
      for (let i = 0; i < 3; i += 1) {
        const a = time * 0.9 + (i * TAU) / 3;
        circle(body.x + Math.cos(a) * (body.radius + 16), body.y + Math.sin(a) * (body.radius + 16), 2.5, body.colour);
      }
      circle(body.x, body.y, 5, '#ffffff');
      return;
    }
    // Planets and moons: a disc, an atmosphere rim, surface bands and craters.
    const grad = context.createRadialGradient(body.x - body.radius * 0.4, body.y - body.radius * 0.4, body.radius * 0.2, body.x, body.y, body.radius);
    grad.addColorStop(0, lighten(body.colour, 0.55));
    grad.addColorStop(0.6, body.colour);
    grad.addColorStop(1, darken(body.colour, 0.55));
    circle(body.x, body.y, body.radius, grad);
    context.save();
    context.beginPath();
    context.arc(body.x, body.y, body.radius, 0, TAU);
    context.clip();
    context.globalAlpha = 0.22;
    context.fillStyle = '#ffffff';
    const bandGap = body.radius * 0.42;
    for (let i = -2; i <= 2; i += 1) {
      context.fillRect(body.x - body.radius, body.y + i * bandGap - 5, body.radius * 2, 10);
    }
    context.globalAlpha = 0.3;
    context.fillStyle = 'rgba(0,0,0,0.5)';
    const craters = body.kind === 'moon'
      ? [[-0.35, -0.2, 0.16], [0.3, 0.25, 0.12], [0.05, -0.45, 0.09], [-0.1, 0.4, 0.07]]
      : [[-0.3, 0.1, 0.1], [0.35, -0.3, 0.07]];
    for (const [cx, cy, cr] of craters) {
      context.beginPath();
      context.arc(body.x + cx * body.radius, body.y + cy * body.radius, cr * body.radius, 0, TAU);
      context.fill();
    }
    context.restore();
    context.globalAlpha = 0.35;
    context.strokeStyle = body.colour;
    context.lineWidth = 2;
    context.beginPath();
    context.arc(body.x, body.y, body.radius + 3, 0, TAU);
    context.stroke();
    context.globalAlpha = 1;
    if (!scanned) {
      // Unscanned worlds wear a dashed "unknown" ring and a question mark.
      context.strokeStyle = 'rgba(232, 236, 255, 0.5)';
      context.setLineDash([6, 8]);
      context.lineWidth = 1.5;
      context.beginPath();
      context.arc(body.x, body.y, body.radius + 12, 0, TAU);
      context.stroke();
      context.setLineDash([]);
      text('?', body.x, body.y - body.radius - 22, 22, PALETTE.muted, 'center', 'alphabetic');
    } else {
      // Scanned: a small tick and the yields under the name.
      text('✓', body.x, body.y - body.radius - 22, 20, PALETTE.scan, 'center', 'alphabetic');
    }
    text(body.name, body.x, body.y + body.radius + 22, 15, scanned ? PALETTE.text : PALETTE.muted, 'center', 'alphabetic');
    if (scanned && (body.ore > 0 || body.ice > 0 || body.data > 0)) {
      const parts = [];
      if (body.ore > 0) parts.push(`ore ${Math.round(body.ore - body.minedOre)}/${body.ore}`);
      if (body.ice > 0) parts.push(`ice ${Math.round(body.ice - body.minedIce)}/${body.ice}`);
      if (body.data > 0) parts.push(`data ${Math.round(body.data - body.minedData)}/${body.data}`);
      text(parts.join(' · '), body.x, body.y + body.radius + 40, 12, PALETTE.dim, 'center', 'alphabetic');
    }
  }

  function drawAsteroids(state) {
    for (const rock of state.asteroids) {
      context.save();
      context.translate(rock.x, rock.y);
      context.rotate(rock.spin);
      context.fillStyle = '#6b5a48';
      context.beginPath();
      const points = 7;
      for (let i = 0; i < points; i += 1) {
        const a = (i / points) * TAU;
        const r = rock.radius * (0.78 + 0.22 * Math.sin(i * 2.7 + 1.3));
        if (i === 0) context.moveTo(Math.cos(a) * r, Math.sin(a) * r);
        else context.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      }
      context.closePath();
      context.fill();
      context.fillStyle = 'rgba(0,0,0,0.35)';
      context.beginPath();
      context.arc(-rock.radius * 0.25, -rock.radius * 0.2, rock.radius * 0.22, 0, TAU);
      context.fill();
      context.restore();
    }
  }

  function drawShip(state, time) {
    const ship = state.ship;
    context.save();
    context.translate(ship.x, ship.y);
    context.rotate(ship.angle);
    // Engine flame while thrusting, flickering with time.
    if (ship.thrusting) {
      const flicker = 16 + 7 * Math.sin(time * 42) + Math.random() * 4;
      const flame = context.createLinearGradient(-14, 0, -14 - flicker - 12, 0);
      flame.addColorStop(0, 'rgba(255, 220, 120, 0.95)');
      flame.addColorStop(0.5, 'rgba(255, 140, 60, 0.8)');
      flame.addColorStop(1, 'rgba(255, 80, 40, 0)');
      context.fillStyle = flame;
      context.beginPath();
      context.moveTo(-13, -5);
      context.lineTo(-14 - flicker - 12, 0);
      context.lineTo(-13, 5);
      context.closePath();
      context.fill();
    }
    // The survey skiff: a long dart hull, swept wings, a survey dish on top.
    context.fillStyle = '#dfe8ff';
    context.beginPath();
    context.moveTo(20, 0);
    context.lineTo(-8, -7);
    context.lineTo(-16, -16);
    context.lineTo(-12, -3);
    context.lineTo(-16, 0);
    context.lineTo(-12, 3);
    context.lineTo(-16, 16);
    context.lineTo(-8, 7);
    context.closePath();
    context.fill();
    context.fillStyle = '#3d6fb4';
    context.beginPath();
    context.moveTo(14, 0);
    context.lineTo(-4, -4);
    context.lineTo(-4, 4);
    context.closePath();
    context.fill();
    context.fillStyle = '#7df9d8';
    circle(4, 0, 2.6, '#7df9d8');
    context.restore();
    // Scan ring while a scan is running.
    if (state.scanning) {
      const target = state.scanning;
      const progress = target.scanProgress;
      context.strokeStyle = PALETTE.scan;
      context.lineWidth = 2.5;
      context.beginPath();
      context.arc(target.x, target.y, target.radius + 18 + Math.sin(time * 6) * 3, -Math.PI / 2, -Math.PI / 2 + TAU * progress);
      context.stroke();
      context.strokeStyle = 'rgba(125, 249, 216, 0.25)';
      context.beginPath();
      context.arc(target.x, target.y, target.radius + 18, 0, TAU);
      context.stroke();
    }
    // Docked indicator.
    if (state.docked) {
      text('DOCKED', ship.x, ship.y - 30, 13, PALETTE.scan, 'center', 'alphabetic');
    }
  }

  function drawNavLine(state, navTarget) {
    if (!navTarget) return;
    const ship = state.ship;
    const d = Math.hypot(navTarget.x - ship.x, navTarget.y - ship.y);
    if (d < 60) return; // docked or on top of the target: nothing to point at
    context.strokeStyle = 'rgba(125, 249, 216, 0.45)';
    context.setLineDash([4, 8]);
    context.lineWidth = 1.5;
    context.beginPath();
    context.moveTo(ship.x, ship.y);
    context.lineTo(navTarget.x, navTarget.y);
    context.stroke();
    context.setLineDash([]);
    const midX = (ship.x + navTarget.x) / 2;
    const midY = (ship.y + navTarget.y) / 2;
    text(`${Math.round(d)} km`, midX, midY - 8, 12, PALETTE.nav, 'center', 'alphabetic');
  }

  function drawHud(state, screen) {
    const ship = state.ship;
    const cargo = state.cargo;
    const units = cargo.ore + cargo.ice + cargo.data;
    // Top bar: fuel, hull, credits, cargo, chart.
    context.fillStyle = PALETTE.panel;
    context.fillRect(0, 0, VIEW.width, 64);
    context.strokeStyle = PALETTE.panelEdge;
    context.beginPath();
    context.moveTo(0, 64.5);
    context.lineTo(VIEW.width, 64.5);
    context.stroke();
    bar(16, 30, 170, 12, ship.fuel / SHIP.fuelMax, PALETTE.fuel, 'FUEL', `${Math.round(ship.fuel)}`);
    bar(206, 30, 170, 12, ship.hull / SHIP.hullMax, PALETTE.hull, 'HULL', `${Math.round(ship.hull)}`);
    text('CREDITS', 396, 24, 13, PALETTE.muted, 'left', 'alphabetic');
    text(`${Math.round(state.credits)} cr`, 396, 44, 20, PALETTE.credits, 'left', 'alphabetic');
    text('CARGO', 520, 24, 13, PALETTE.muted, 'left', 'alphabetic');
    text(`${units.toFixed(0)}/${SHIP.cargoMax}`, 520, 44, 20, PALETTE.text, 'left', 'alphabetic');
    text(`ore ${Math.floor(cargo.ore)}  ice ${Math.floor(cargo.ice)}  data ${Math.floor(cargo.data)}`, 620, 44, 14, PALETTE.muted, 'left', 'alphabetic');
    text('CHART', 940, 24, 13, PALETTE.muted, 'left', 'alphabetic');
    text(`${state.charted}%`, 940, 44, 22, PALETTE.scan, 'left', 'alphabetic');
    text(`SCORE ${state.score}`, 1060, 44, 18, PALETTE.text, 'left', 'alphabetic');

    // Discovery log, right edge.
    const logX = VIEW.width - LOG_WIDTH - 12;
    const logY = 76;
    const logH = 34 + LOG_LINES * 17;
    context.fillStyle = PALETTE.panel;
    context.fillRect(logX, logY, LOG_WIDTH, logH);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(logX + 0.5, logY + 0.5, LOG_WIDTH - 1, logH - 1);
    text('DISCOVERY LOG', logX + 12, logY + 22, 13, PALETTE.scan, 'left', 'alphabetic');
    const lines = state.log.slice(-LOG_LINES);
    for (let i = 0; i < lines.length; i += 1) {
      const entry = lines[i];
      const minutes = Math.floor(entry.t / 60);
      const seconds = Math.floor(entry.t % 60);
      const stamp = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
      text(stamp, logX + 12, logY + 44 + i * 17, 12, PALETTE.dim, 'left', 'alphabetic');
      const clipped = entry.text.length > 44 ? entry.text.slice(0, 43) + '…' : entry.text;
      text(clipped, logX + 56, logY + 44 + i * 17, 12, i === lines.length - 1 ? PALETTE.text : PALETTE.muted, 'left', 'alphabetic');
    }

    // Minimap, bottom-left: the whole system at a glance.
    const mapX = 16;
    const mapY = VIEW.height - MAP_SIZE - 16;
    const scaleX = MAP_SIZE / WORLD.width;
    const scaleY = MAP_SIZE / WORLD.height;
    context.fillStyle = PALETTE.panel;
    context.fillRect(mapX, mapY, MAP_SIZE, MAP_SIZE);
    context.strokeStyle = PALETTE.panelEdge;
    context.strokeRect(mapX + 0.5, mapY + 0.5, MAP_SIZE - 1, MAP_SIZE - 1);
    circle(mapX + state.star.x * scaleX, mapY + state.star.y * scaleY, 4, '#ffb347');
    for (const body of state.bodies) {
      const bx = mapX + body.x * scaleX;
      const by = mapY + body.y * scaleY;
      circle(bx, by, body.kind === 'station' ? 4 : 3, body.scanned ? PALETTE.scan : body.colour);
    }
    context.strokeStyle = '#ffffff';
    context.lineWidth = 1.5;
    context.beginPath();
    context.arc(mapX + ship.x * scaleX, mapY + ship.y * scaleY, 4, 0, TAU);
    context.stroke();
    text('EMBER SYSTEM', mapX, mapY - 8, 12, PALETTE.muted, 'left', 'alphabetic');

    // Context hint at the bottom centre.
    if (screen === SCREEN_PLAY) {
      let hint = 'W/S thrust & brake · mouse steers · hold E / click to scan · F dock · P pause';
      if (state.docked === 'station') hint = 'Docked at Kestrel — cargo sold, tanks filled. Press F to undock.';
      else if (state.docked) hint = 'Mining… hold still. Press F to undock when the hold is full.';
      else if (state.scanning) hint = `Scanning ${state.scanning.name}… keep holding.`;
      text(hint, VIEW.width / 2, VIEW.height - 12, 14, PALETTE.muted, 'center', 'alphabetic');
    }
  }

  function drawPanel(title, lines, prompt, accent) {
    const width = 640;
    const lineHeight = 26;
    const height = 150 + lines.length * lineHeight;
    const x = (VIEW.width - width) / 2;
    const y = (VIEW.height - height) / 2;
    context.fillStyle = 'rgba(5, 8, 16, 0.72)';
    context.fillRect(0, 0, VIEW.width, VIEW.height);
    context.fillStyle = PALETTE.panel;
    context.fillRect(x, y, width, height);
    context.strokeStyle = accent || PALETTE.panelEdge;
    context.lineWidth = 2;
    context.strokeRect(x + 1, y + 1, width - 2, height - 2);
    text(title, VIEW.width / 2, y + 62, 44, PALETTE.text, 'center', 'alphabetic');
    for (let i = 0; i < lines.length; i += 1) {
      text(lines[i], VIEW.width / 2, y + 108 + i * lineHeight, 18, PALETTE.muted, 'center', 'alphabetic');
    }
    text(prompt, VIEW.width / 2, y + height - 34, 20, PALETTE.credits, 'center', 'alphabetic');
  }

  /** Paint one frame: the world through the camera, then the HUD and any panel. */
  function draw(state, screen, best, navTarget, time) {
    const ship = state.ship;
    cam.x = clamp(ship.x - VIEW.width / 2, 0, WORLD.width - VIEW.width);
    cam.y = clamp(ship.y - VIEW.height / 2, 0, WORLD.height - VIEW.height);
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.fillStyle = PALETTE.backdrop;
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.setTransform(view.scale, 0, 0, view.scale, view.x - cam.x * view.scale, view.y - cam.y * view.scale);
    drawStarfield(state, time);
    drawEmber(state);
    drawAsteroids(state);
    for (const body of state.bodies) drawBody(state, body, time);
    drawNavLine(state, navTarget);
    drawShip(state, time);
    // HUD and panels live in screen space, untransformed by the camera.
    context.setTransform(view.scale, 0, 0, view.scale, view.x, view.y);
    if (screen === SCREEN_TITLE) {
      drawHud(state, screen);
      drawPanel('STARFALL CARTOGRAPHER', [
        'You are the survey pilot of the Ember system.',
        'Scan every world, mine what you find, sell it at Kestrel.',
        'Fuel is finite. The star is hot. The chart is the score.',
        `Best chart so far: ${best}%`,
      ], 'Press Space or click to launch', PALETTE.scan);
      return;
    }
    drawHud(state, screen);
    if (screen === SCREEN_PAUSED) {
      drawPanel('Paused', ['The Ember system waits for no one — except now.'], 'Press P to resume');
    } else if (screen === SCREEN_OVER) {
      if (state.won) {
        drawPanel('CHART COMPLETE', [
          `Every world in the Ember system is mapped.`,
          `Final score ${state.score} · ${state.credits} credits banked`,
          `Chart ${state.charted}% · best ${Math.max(best, state.charted)}%`,
        ], 'Press Space to fly again', PALETTE.scan);
      } else {
        drawPanel('SURVEY LOST', [
          state.loseReason || 'The survey ends here.',
          `Score ${state.score} · chart ${state.charted}%`,
        ], 'Press Space to try again', PALETTE.danger);
      }
    }
  }

  resize();
  window.addEventListener('resize', resize);
  return { draw };
}

function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function lighten(hex, amount) {
  const [r, g, b] = hexToRgb(hex);
  const mix = (v) => Math.round(v + (255 - v) * amount);
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}
function darken(hex, amount) {
  const [r, g, b] = hexToRgb(hex);
  const mix = (v) => Math.round(v * (1 - amount));
  return `rgb(${mix(r)}, ${mix(g)}, ${mix(b)})`;
}

// Referenced by text(): the font stack lives in config, kept here as a local alias
// so the renderer file stays self-contained for its own drawing helpers.
const PALETTE_FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';
