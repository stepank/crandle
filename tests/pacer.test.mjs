import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DEFAULT_SETTINGS,
  MIN_SPEED,
  MAX_SPEED,
  STORAGE_KEY,
  advancePacer,
  clampSpeed,
  formatElapsed,
  formatSpeed,
  loadSettings,
  saveSettings,
  stepUnitValue,
  turnsPerSecToUnitValue,
  unitValueToTurnsPerSec,
} from '../pacer.js';

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  };
}

test('advancePacer rotates clockwise smoothly and counts exact 12 oclock crossings', () => {
  const step1 = advancePacer(0, 0.25, 1.0, 'cw');
  assert.equal(step1.crossings, 0);
  assert.ok(Math.abs(step1.angleTurns - 0.25) < 1e-9);
  assert.ok(Math.abs(step1.angleDeg - 90) < 1e-9);

  const step2 = advancePacer(step1.angleTurns, 0.85, 1.0, 'cw');
  assert.equal(step2.crossings, 1);
  assert.ok(Math.abs(step2.angleTurns - 0.1) < 1e-9);
});

test('advancePacer rotates counter-clockwise without spurious tick at start', () => {
  const startStep = advancePacer(0, 0.016, 1.0, 'ccw');
  assert.equal(startStep.crossings, 0);
  assert.ok(Math.abs(startStep.angleTurns - 0.984) < 1e-9);

  const quarterStep = advancePacer(0, 0.25, 1.0, 'ccw');
  assert.equal(quarterStep.crossings, 0);
  assert.ok(Math.abs(quarterStep.angleTurns - 0.75) < 1e-9);
  assert.ok(Math.abs(quarterStep.angleDeg - 270) < 1e-9);

  const fullTurn = advancePacer(0.02, 0.05, 1.0, 'ccw');
  assert.equal(fullTurn.crossings, 1);
  assert.ok(Math.abs(fullTurn.angleTurns - 0.97) < 1e-9);
});

test('advancePacer handles floating-point boundary epsilon safely', () => {
  const ccwTiny = advancePacer(1e-17, 0.01, 1.0, 'ccw');
  assert.equal(ccwTiny.crossings, 0);
  assert.ok(ccwTiny.angleTurns >= 0 && ccwTiny.angleTurns < 1);

  const exactLap = advancePacer(0, 1.0, 2.0, 'ccw');
  assert.equal(exactLap.crossings, 2);
  assert.equal(exactLap.angleTurns, 0);
});

test('speed unit conversions are symmetric across [0.25, 4.00]', () => {
  assert.equal(clampSpeed(-5), DEFAULT_SETTINGS.turnsPerSec);
  assert.equal(clampSpeed(0.1), MIN_SPEED);
  assert.equal(clampSpeed(10), MAX_SPEED);

  assert.equal(turnsPerSecToUnitValue(2.0, 'spt'), 0.5);
  assert.equal(unitValueToTurnsPerSec(0.5, 'spt'), 2.0);
  assert.equal(turnsPerSecToUnitValue(0.25, 'spt'), 4.0);
  assert.equal(turnsPerSecToUnitValue(4.0, 'spt'), 0.25);
});

test('stepUnitValue increments and decrements cleanly in both units', () => {
  assert.equal(stepUnitValue(1.0, 'tps', 1), 1.05);
  assert.equal(stepUnitValue(1.0, 'tps', -1), 0.95);
  assert.equal(stepUnitValue(MIN_SPEED, 'tps', -1), MIN_SPEED);
  assert.equal(stepUnitValue(MAX_SPEED, 'tps', 1), MAX_SPEED);

  const slowerSpt = stepUnitValue(1.0, 'spt', 1); // 1.05 s/turn
  assert.ok(Math.abs(1 / slowerSpt - 1.05) < 1e-6);

  const fasterSpt = stepUnitValue(1.0, 'spt', -1); // 0.95 s/turn
  assert.ok(Math.abs(1 / fasterSpt - 0.95) < 1e-6);
});

test('formatSpeed and formatElapsed produce stable display values', () => {
  const tpsFmt = formatSpeed(1.5, 'tps');
  assert.equal(tpsFmt.primaryValue, '1.50');
  assert.equal(tpsFmt.primaryUnit, 'turns/s');
  assert.equal(tpsFmt.secondaryText, '0.67 s/turn · 90 RPM');

  const sptFmt = formatSpeed(2.0, 'spt');
  assert.equal(sptFmt.primaryValue, '0.50');
  assert.equal(sptFmt.primaryUnit, 's/turn');
  assert.equal(sptFmt.secondaryText, '2.00 turns/s · 120 RPM');

  assert.equal(formatElapsed(0), '00:00');
  assert.equal(formatElapsed(65_400), '01:05');
  assert.equal(formatElapsed(-500), '00:00');
});

test('loadSettings and saveSettings persist and sanitize corrupted storage', () => {
  const storage = createMemoryStorage();
  assert.deepEqual(loadSettings(storage), DEFAULT_SETTINGS);

  const custom = {
    turnsPerSec: 1.75,
    speedUnit: 'spt',
    direction: 'ccw',
    theme: 'dark',
    soundEnabled: true,
    hapticEnabled: true,
  };
  assert.equal(saveSettings(storage, custom), true);
  assert.deepEqual(loadSettings(storage), custom);

  storage.setItem(STORAGE_KEY, '{not valid json');
  assert.deepEqual(loadSettings(storage), DEFAULT_SETTINGS);

  storage.setItem(
    STORAGE_KEY,
    JSON.stringify({ turnsPerSec: 99, speedUnit: 'bogus', direction: 'up', theme: 'neon', soundEnabled: 'yes' }),
  );
  assert.deepEqual(loadSettings(storage), {
    ...DEFAULT_SETTINGS,
    turnsPerSec: MAX_SPEED,
  });
});
