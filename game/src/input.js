// Keyboard and pointer input. Held keys give thrust/turn/brake and a scan hold;
// one-shot presses (dock, undock, pause, confirm) are queued as bit flags and taken
// once by the loop, so a press between two frames is never lost or counted twice.
// The mouse steers the ship (it points where the nose points) and holding the left
// button scans; the loop converts screen coordinates to world coordinates itself.
export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_DOCK = 4;
export const ACTION_UNDOCK = 8;

const THRUST = new Set(['KeyW', 'ArrowUp']);
const BRAKE = new Set(['KeyS', 'ArrowDown']);
const TURN_LEFT = new Set(['KeyA', 'ArrowLeft']);
const TURN_RIGHT = new Set(['KeyD', 'ArrowRight']);
const SCAN = new Set(['KeyE']);
const DOCK = new Set(['KeyF', 'Space']);
const CONFIRM = new Set(['Enter', 'Space']);
const PAUSE = new Set(['KeyP', 'Escape']);

export function createInput(canvas) {
  let thrustKey = false;
  let brakeKey = false;
  let turnLeft = false;
  let turnRight = false;
  let scanKey = false;
  let mouseDown = false;
  let mouseX = 0;
  let mouseY = 0;
  let mouseSeen = false;
  let actions = 0;

  window.addEventListener('keydown', (event) => {
    let handled = true;
    if (THRUST.has(event.code)) thrustKey = true;
    else if (BRAKE.has(event.code)) brakeKey = true;
    else if (TURN_LEFT.has(event.code)) turnLeft = true;
    else if (TURN_RIGHT.has(event.code)) turnRight = true;
    else if (SCAN.has(event.code)) scanKey = true;
    else handled = false;
    // Dock and confirm are separate one-shot bits: Space is both (dock while
    // flying, launch/restart on the title and game-over screens).
    if (DOCK.has(event.code) && !event.repeat) actions |= ACTION_DOCK;
    if (CONFIRM.has(event.code) && !event.repeat) actions |= ACTION_CONFIRM;
    if (PAUSE.has(event.code) && !event.repeat) actions |= ACTION_PAUSE;
    if (handled || DOCK.has(event.code) || CONFIRM.has(event.code) || PAUSE.has(event.code)) event.preventDefault();
  });
  window.addEventListener('keyup', (event) => {
    if (THRUST.has(event.code)) thrustKey = false;
    else if (BRAKE.has(event.code)) brakeKey = false;
    else if (TURN_LEFT.has(event.code)) turnLeft = false;
    else if (TURN_RIGHT.has(event.code)) turnRight = false;
    else if (SCAN.has(event.code)) scanKey = false;
  });
  // A key released while the tab is hidden never sends keyup: let go on blur.
  window.addEventListener('blur', () => {
    thrustKey = false;
    brakeKey = false;
    turnLeft = false;
    turnRight = false;
    scanKey = false;
    mouseDown = false;
  });
  canvas.addEventListener('pointermove', (event) => {
    const rect = canvas.getBoundingClientRect();
    mouseX = event.clientX - rect.left;
    mouseY = event.clientY - rect.top;
    mouseSeen = true;
  });
  canvas.addEventListener('pointerdown', (event) => {
    const rect = canvas.getBoundingClientRect();
    mouseX = event.clientX - rect.left;
    mouseY = event.clientY - rect.top;
    mouseSeen = true;
    if (event.button === 0) {
      mouseDown = true;
      actions |= ACTION_CONFIRM; // click launches / restarts, and holds to thrust
    }
    if (event.button === 2) actions |= ACTION_DOCK;
  });
  window.addEventListener('pointerup', (event) => {
    if (event.button === 0) mouseDown = false;
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  /**
   * The one-shot presses in `mask` since the last call, as ACTION_* flags.
   * Bits outside the mask are left queued for whoever owns them.
   */
  function takeActions(mask) {
    const taken = actions & mask;
    actions &= ~mask;
    return taken;
  }

  return {
    /** The per-step input the world consumes: thrust 0..1, turn -1..1, holds, flags. */
    read() {
      // Only the dock bit is consumed here; confirm/pause are the loop's business
      // and are taken by takeActions, so a dock press is never eaten by the frame
      // handler that runs before the steps.
      const dock = takeActions(ACTION_DOCK);
      return {
        thrust: thrustKey || mouseDown ? 1 : 0,
        turn: (turnRight ? 1 : 0) - (turnLeft ? 1 : 0),
        brake: brakeKey,
        scan: scanKey || mouseDown,
        dock: Boolean(dock & ACTION_DOCK),
        undock: Boolean(dock & ACTION_DOCK),
        mouseActive: mouseSeen,
        mouseX,
        mouseY,
      };
    },
    takeActions,
  };
}
