export const STORAGE_KEY = 'crandle.settings.v1';

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4.0;
export const SPEED_STEP = 0.05;

export const DEFAULT_SETTINGS = Object.freeze({
  turnsPerSec: 1.0,
  speedUnit: 'tps', // 'tps' (turns/s) | 'spt' (s/turn)
  direction: 'cw', // 'cw' | 'ccw'
  theme: 'system', // 'system' | 'light' | 'dark'
  soundEnabled: false,
  hapticEnabled: false,
});

const VALID_UNITS = new Set(['tps', 'spt']);
const VALID_DIRECTIONS = new Set(['cw', 'ccw']);
const VALID_THEMES = new Set(['system', 'light', 'dark']);

export function clampSpeed(value) {
  const num = Number(value);
  if (!Number.isFinite(num) || num <= 0) {
    return DEFAULT_SETTINGS.turnsPerSec;
  }
  return Math.min(MAX_SPEED, Math.max(MIN_SPEED, num));
}

export function turnsPerSecToUnitValue(turnsPerSec, unit) {
  const tps = clampSpeed(turnsPerSec);
  if (unit === 'spt') {
    return clampSpeed(1 / tps);
  }
  return tps;
}

export function unitValueToTurnsPerSec(value, unit) {
  const clamped = clampSpeed(value);
  if (unit === 'spt') {
    return clampSpeed(1 / clamped);
  }
  return clamped;
}

export function snapToStep(value, step = SPEED_STEP) {
  const snapped = Math.round(value / step) * step;
  return Number(clampSpeed(snapped).toFixed(4));
}

export function stepUnitValue(currentTurnsPerSec, unit, deltaSteps) {
  const currentUnitVal = turnsPerSecToUnitValue(currentTurnsPerSec, unit);
  const currentStepIndex = Math.round(currentUnitVal / SPEED_STEP);
  const nextUnitVal = clampSpeed((currentStepIndex + deltaSteps) * SPEED_STEP);
  const roundedUnitVal = Number(nextUnitVal.toFixed(4));
  return unitValueToTurnsPerSec(roundedUnitVal, unit);
}

export function formatSpeed(turnsPerSec, unit) {
  const tps = clampSpeed(turnsPerSec);
  const spt = 1 / tps;
  const rpm = Math.round(tps * 60);

  if (unit === 'spt') {
    return {
      primaryValue: spt.toFixed(2),
      primaryUnit: 's/turn',
      secondaryText: `${tps.toFixed(2)} turns/s · ${rpm} RPM`,
      rpm,
    };
  }

  return {
    primaryValue: tps.toFixed(2),
    primaryUnit: 'turns/s',
    secondaryText: `${spt.toFixed(2)} s/turn · ${rpm} RPM`,
    rpm,
  };
}

export function formatElapsed(elapsedMs) {
  const totalSeconds = Math.max(0, Math.floor(elapsedMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

/**
 * Advances handle rotation smoothly from a normalized clockwise angle in [0, 1).
 * 0 represents 12 o'clock; 0.25 is 3 o'clock; 0.5 is 6 o'clock; 0.75 is 9 o'clock.
 * Returns the updated normalized angle, degrees, and how many times 12 o'clock was crossed.
 */
export function advancePacer(angleTurns, deltaSec, turnsPerSec, direction = 'cw') {
  const normalizedAngle = ((angleTurns % 1) + 1) % 1;
  const safeDt = Number.isFinite(deltaSec) && deltaSec > 0 ? deltaSec : 0;
  const deltaTurns = safeDt * clampSpeed(turnsPerSec);

  if (deltaTurns === 0) {
    return {
      angleTurns: normalizedAngle,
      angleDeg: normalizedAngle * 360,
      crossings: 0,
    };
  }

  if (direction === 'ccw') {
    const rawCcw = 1 - normalizedAngle;
    const ccwProgress = normalizedAngle === 0 || rawCcw >= 1 ? 0 : rawCcw;
    const nextProgress = ccwProgress + deltaTurns;
    const crossings = Math.floor(nextProgress);
    const wrappedCcw = nextProgress - crossings;
    const rawNext = 1 - wrappedCcw;
    const nextAngle = wrappedCcw === 0 || rawNext >= 1 ? 0 : rawNext;
    return {
      angleTurns: nextAngle,
      angleDeg: nextAngle * 360,
      crossings,
    };
  }

  const nextProgress = normalizedAngle + deltaTurns;
  const crossings = Math.floor(nextProgress);
  const rawNext = nextProgress - crossings;
  const nextAngle = rawNext >= 1 ? 0 : rawNext;
  return {
    angleTurns: nextAngle,
    angleDeg: nextAngle * 360,
    crossings,
  };
}

export function sanitizeSettings(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_SETTINGS };
  }

  return {
    turnsPerSec: clampSpeed(raw.turnsPerSec),
    speedUnit: VALID_UNITS.has(raw.speedUnit) ? raw.speedUnit : DEFAULT_SETTINGS.speedUnit,
    direction: VALID_DIRECTIONS.has(raw.direction) ? raw.direction : DEFAULT_SETTINGS.direction,
    theme: VALID_THEMES.has(raw.theme) ? raw.theme : DEFAULT_SETTINGS.theme,
    soundEnabled: typeof raw.soundEnabled === 'boolean' ? raw.soundEnabled : DEFAULT_SETTINGS.soundEnabled,
    hapticEnabled: typeof raw.hapticEnabled === 'boolean' ? raw.hapticEnabled : DEFAULT_SETTINGS.hapticEnabled,
  };
}

export function loadSettings(storage) {
  try {
    if (!storage) return { ...DEFAULT_SETTINGS };
    const text = storage.getItem(STORAGE_KEY);
    if (!text) return { ...DEFAULT_SETTINGS };
    return sanitizeSettings(JSON.parse(text));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(storage, settings) {
  try {
    if (!storage) return false;
    storage.setItem(STORAGE_KEY, JSON.stringify(sanitizeSettings(settings)));
    return true;
  } catch {
    return false;
  }
}
