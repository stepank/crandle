import {
  MIN_SPEED,
  MAX_SPEED,
  advancePacer,
  formatElapsed,
  formatSpeed,
  loadSettings,
  saveSettings,
  snapToStep,
  stepUnitValue,
  turnsPerSecToUnitValue,
  unitValueToTurnsPerSec,
} from './pacer.js';

const THEME_COLORS = {
  light: '#f7f4ef',
  dark: '#12100e',
};

const CLICK_SOUND_URL = './sounds/click.mp3';

const els = {
  app: document.querySelector('.app'),
  metaThemeColor: document.getElementById('meta-theme-color'),
  themeButtons: Array.from(document.querySelectorAll('[data-theme-choice]')),
  unitButtons: Array.from(document.querySelectorAll('[data-unit-choice]')),
  headerInstallBtn: document.getElementById('header-install-btn'),
  installBanner: document.getElementById('install-banner'),
  bannerInstallBtn: document.getElementById('banner-install-btn'),
  bannerDismissBtn: document.getElementById('banner-dismiss-btn'),
  dialButton: document.getElementById('dial-button'),
  dialHint: document.getElementById('dial-hint'),
  dialHintText: document.getElementById('dial-hint-text'),
  handleGroup: document.getElementById('handle-group'),
  beatPulse: document.getElementById('beat-pulse'),
  dirArcCw: document.getElementById('dir-arc-cw'),
  dirArcCcw: document.getElementById('dir-arc-ccw'),
  turnsValue: document.getElementById('turns-value'),
  timeValue: document.getElementById('time-value'),
  resetBtn: document.getElementById('reset-btn'),
  directionBtn: document.getElementById('direction-btn'),
  directionLabel: document.getElementById('direction-label'),
  iconCw: document.getElementById('icon-cw'),
  iconCcw: document.getElementById('icon-ccw'),
  soundBtn: document.getElementById('sound-btn'),
  soundWaves: document.getElementById('sound-waves'),
  soundMute: document.getElementById('sound-mute'),
  hapticBtn: document.getElementById('haptic-btn'),
  statusNote: document.getElementById('status-note'),
  speedPrimaryValue: document.getElementById('speed-primary-value'),
  speedPrimaryUnit: document.getElementById('speed-primary-unit'),
  speedSecondary: document.getElementById('speed-secondary'),
  speedSlider: document.getElementById('speed-slider'),
  speedDecBtn: document.getElementById('speed-dec-btn'),
  speedIncBtn: document.getElementById('speed-inc-btn'),
  sliderMinLabel: document.getElementById('slider-min-label'),
  sliderMaxLabel: document.getElementById('slider-max-label'),
};

const settings = loadSettings(window.localStorage);

const runtime = {
  isRunning: false,
  angleTurns: 0,
  turns: 0,
  elapsedMs: 0,
  lastFrameTime: null,
  rafId: null,
  audioCtx: null,
  clickBytes: null,
  clickBytesPromise: null,
  clickBuffer: null,
  clickDecodePromise: null,
  statusTimeoutId: null,
  wakeLock: null,
  deferredInstallPrompt: null,
  installBannerDismissed: false,
};

const darkMediaQuery = window.matchMedia
  ? window.matchMedia('(prefers-color-scheme: dark)')
  : null;

function setHidden(el, hidden) {
  el.toggleAttribute('hidden', Boolean(hidden));
}

function persistSettings() {
  saveSettings(window.localStorage, settings);
}

/* ---------- Theme ---------- */

function resolveEffectiveTheme() {
  if (settings.theme === 'light' || settings.theme === 'dark') {
    return settings.theme;
  }
  return darkMediaQuery && darkMediaQuery.matches ? 'dark' : 'light';
}

function applyTheme() {
  document.documentElement.dataset.theme = settings.theme;
  const effective = resolveEffectiveTheme();
  if (els.metaThemeColor) {
    els.metaThemeColor.setAttribute('content', THEME_COLORS[effective]);
  }
  for (const btn of els.themeButtons) {
    btn.setAttribute('aria-checked', String(btn.dataset.themeChoice === settings.theme));
  }
}

/* ---------- Audio & Haptic ---------- */

function ensureAudioReady() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!runtime.audioCtx) {
    runtime.audioCtx = new AudioCtx();
  }
  if (runtime.audioCtx.state === 'suspended') {
    runtime.audioCtx.resume().catch(() => {});
  }
  return runtime.audioCtx;
}

function showStatusNote(message) {
  if (!els.statusNote) return;
  if (runtime.statusTimeoutId !== null) {
    window.clearTimeout(runtime.statusTimeoutId);
  }
  els.statusNote.textContent = message;
  setHidden(els.statusNote, false);
  runtime.statusTimeoutId = window.setTimeout(() => {
    setHidden(els.statusNote, true);
    runtime.statusTimeoutId = null;
  }, 4500);
}

function preloadClickBytes() {
  if (runtime.clickBytes) {
    return Promise.resolve(runtime.clickBytes);
  }
  if (!runtime.clickBytesPromise) {
    runtime.clickBytesPromise = fetch(CLICK_SOUND_URL)
      .then((resp) => {
        if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
        return resp.arrayBuffer();
      })
      .then((buf) => {
        runtime.clickBytes = buf;
        return buf;
      })
      .catch(() => {
        runtime.clickBytesPromise = null;
        return null;
      });
  }
  return runtime.clickBytesPromise;
}

function ensureClickDecoded(ctx) {
  if (!ctx) return Promise.resolve(null);
  if (runtime.clickBuffer) return Promise.resolve(runtime.clickBuffer);
  if (!runtime.clickDecodePromise) {
    runtime.clickDecodePromise = preloadClickBytes()
      .then((bytes) => (bytes ? ctx.decodeAudioData(bytes.slice(0)) : null))
      .then((decoded) => {
        if (decoded) runtime.clickBuffer = decoded;
        return decoded;
      })
      .catch(() => {
        runtime.clickDecodePromise = null;
        return null;
      });
  }
  return runtime.clickDecodePromise;
}

function scheduleClickBuffer(ctx, buffer) {
  const source = ctx.createBufferSource();
  source.buffer = buffer;

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.85, ctx.currentTime);

  source.connect(gain);
  gain.connect(ctx.destination);
  source.start(ctx.currentTime);
}

function playTickSound() {
  const ctx = ensureAudioReady();
  if (!ctx) return;

  if (ctx.state === 'running' && runtime.clickBuffer) {
    scheduleClickBuffer(ctx, runtime.clickBuffer);
    return;
  }

  const ready = ctx.state === 'running' ? Promise.resolve() : ctx.resume().catch(() => {});
  Promise.all([ready, ensureClickDecoded(ctx)])
    .then(([, buffer]) => {
      if (ctx.state === 'running' && buffer) {
        scheduleClickBuffer(ctx, buffer);
      }
    })
    .catch(() => {});
}

function triggerHaptic() {
  if (typeof navigator.vibrate !== 'function') {
    return false;
  }
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) {
    return false;
  }
  try {
    return Boolean(navigator.vibrate(65));
  } catch {
    return false;
  }
}

function triggerBeatVisual() {
  els.beatPulse.classList.remove('is-pulsing');
  void els.beatPulse.getBoundingClientRect();
  els.beatPulse.classList.add('is-pulsing');
}

function onTurnComplete() {
  triggerBeatVisual();
  if (settings.soundEnabled) {
    playTickSound();
  }
  if (settings.hapticEnabled) {
    triggerHaptic();
  }
}

/* ---------- Screen Wake Lock ---------- */

async function requestWakeLock() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') {
    return;
  }
  if (runtime.wakeLock) return;
  try {
    const sentinel = await navigator.wakeLock.request('screen');
    runtime.wakeLock = sentinel;
    sentinel.addEventListener('release', () => {
      if (runtime.wakeLock === sentinel) {
        runtime.wakeLock = null;
      }
    });
  } catch {
    // Wake lock can fail under battery saver or unsupported contexts; ignore cleanly.
  }
}

async function releaseWakeLock() {
  const sentinel = runtime.wakeLock;
  runtime.wakeLock = null;
  if (sentinel) {
    try {
      await sentinel.release();
    } catch {
      // Ignore already released sentinel.
    }
  }
}

/* ---------- Rendering ---------- */

function renderHandle() {
  const angleDeg = runtime.angleTurns * 360;
  els.handleGroup.setAttribute('transform', `rotate(${angleDeg.toFixed(3)} 150 150)`);
}

function renderStats() {
  els.turnsValue.textContent = String(runtime.turns);
  els.timeValue.textContent = formatElapsed(runtime.elapsedMs);
  const isClean =
    !runtime.isRunning &&
    runtime.turns === 0 &&
    runtime.elapsedMs === 0 &&
    runtime.angleTurns === 0;
  els.resetBtn.disabled = isClean;
}

function renderRunningState() {
  const running = runtime.isRunning;
  els.app.classList.toggle('is-running', running);
  els.dialButton.setAttribute('aria-label', running ? 'Pause pacer' : 'Start pacer');
  const hintTarget = els.dialHintText || els.dialHint;
  if (hintTarget) {
    hintTarget.textContent =
      runtime.elapsedMs > 0 || runtime.turns > 0 ? 'Tap to resume' : 'Tap to start';
  }
}

function renderDirection() {
  const isCw = settings.direction === 'cw';
  setHidden(els.iconCw, !isCw);
  setHidden(els.iconCcw, isCw);
  setHidden(els.dirArcCw, !isCw);
  setHidden(els.dirArcCcw, isCw);
  els.directionLabel.textContent = isCw ? 'CW' : 'CCW';
  els.directionBtn.setAttribute(
    'aria-label',
    `Rotation direction: ${isCw ? 'Clockwise' : 'Counter-clockwise'}`,
  );
}

function renderCueToggles() {
  els.soundBtn.setAttribute('aria-pressed', String(settings.soundEnabled));
  setHidden(els.soundWaves, !settings.soundEnabled);
  setHidden(els.soundMute, settings.soundEnabled);

  els.hapticBtn.setAttribute('aria-pressed', String(settings.hapticEnabled));
}

function renderSpeed() {
  const formatted = formatSpeed(settings.turnsPerSec, settings.speedUnit);
  els.speedPrimaryValue.textContent = formatted.primaryValue;
  els.speedPrimaryUnit.textContent = formatted.primaryUnit;
  els.speedSecondary.textContent = formatted.secondaryText;

  const sliderVal = turnsPerSecToUnitValue(settings.turnsPerSec, settings.speedUnit);
  const snappedSliderVal = snapToStep(sliderVal);
  els.speedSlider.value = String(snappedSliderVal);

  const pct = ((snappedSliderVal - MIN_SPEED) / (MAX_SPEED - MIN_SPEED)) * 100;
  els.speedSlider.style.setProperty('--slider-pct', `${Math.max(0, Math.min(100, pct)).toFixed(2)}%`);

  for (const btn of els.unitButtons) {
    btn.setAttribute('aria-checked', String(btn.dataset.unitChoice === settings.speedUnit));
  }

  if (settings.speedUnit === 'spt') {
    els.sliderMinLabel.textContent = `${MIN_SPEED.toFixed(2)} · Fast`;
    els.sliderMaxLabel.textContent = `${MAX_SPEED.toFixed(2)} · Slow`;
  } else {
    els.sliderMinLabel.textContent = `${MIN_SPEED.toFixed(2)} · Slow`;
    els.sliderMaxLabel.textContent = `${MAX_SPEED.toFixed(2)} · Fast`;
  }
}

/* ---------- Animation Loop ---------- */

function frame(now) {
  if (!runtime.isRunning) return;

  if (runtime.lastFrameTime !== null) {
    const dtMs = Math.min(now - runtime.lastFrameTime, 200);
    if (dtMs > 0) {
      runtime.elapsedMs += dtMs;
      const step = advancePacer(
        runtime.angleTurns,
        dtMs / 1000,
        settings.turnsPerSec,
        settings.direction,
      );
      runtime.angleTurns = step.angleTurns;
      if (step.crossings > 0) {
        runtime.turns += step.crossings;
        onTurnComplete();
      }
      renderHandle();
      renderStats();
    }
  }

  runtime.lastFrameTime = now;
  runtime.rafId = window.requestAnimationFrame(frame);
}

function startPacer() {
  if (runtime.isRunning) return;
  if (settings.soundEnabled) {
    ensureClickDecoded(ensureAudioReady());
  }
  runtime.isRunning = true;
  runtime.lastFrameTime = performance.now();
  renderRunningState();
  renderStats();
  requestWakeLock();
  runtime.rafId = window.requestAnimationFrame(frame);
}

function pausePacer() {
  if (!runtime.isRunning) return;
  runtime.isRunning = false;
  runtime.lastFrameTime = null;
  if (runtime.rafId !== null) {
    window.cancelAnimationFrame(runtime.rafId);
    runtime.rafId = null;
  }
  releaseWakeLock();
  renderRunningState();
  renderStats();
}

function toggleRunning() {
  if (runtime.isRunning) {
    pausePacer();
  } else {
    startPacer();
  }
}

function resetPacer() {
  pausePacer();
  runtime.angleTurns = 0;
  runtime.turns = 0;
  runtime.elapsedMs = 0;
  renderHandle();
  renderStats();
  renderRunningState();
}

/* ---------- PWA Install Prompt ---------- */

function isStandaloneMode() {
  return (
    (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) ||
    window.navigator.standalone === true
  );
}

function renderInstallUI() {
  const canInstall = Boolean(runtime.deferredInstallPrompt) && !isStandaloneMode();
  setHidden(els.headerInstallBtn, !canInstall);
  setHidden(els.installBanner, !canInstall || runtime.installBannerDismissed);
}

async function promptInstall() {
  const promptEvent = runtime.deferredInstallPrompt;
  if (!promptEvent) return;
  promptEvent.prompt();
  try {
    const choice = await promptEvent.userChoice;
    if (choice.outcome === 'accepted') {
      runtime.deferredInstallPrompt = null;
    }
  } catch {
    // Ignore cancellation or browser error.
  }
  renderInstallUI();
}

/* ---------- Event Listeners ---------- */

els.dialButton.addEventListener('click', toggleRunning);
els.resetBtn.addEventListener('click', resetPacer);

els.directionBtn.addEventListener('click', () => {
  settings.direction = settings.direction === 'cw' ? 'ccw' : 'cw';
  persistSettings();
  renderDirection();
});

els.soundBtn.addEventListener('click', () => {
  settings.soundEnabled = !settings.soundEnabled;
  persistSettings();
  renderCueToggles();
  if (settings.soundEnabled) {
    ensureAudioReady();
    playTickSound();
  }
});

els.hapticBtn.addEventListener('click', () => {
  settings.hapticEnabled = !settings.hapticEnabled;
  persistSettings();
  renderCueToggles();
  if (settings.hapticEnabled) {
    const ok = triggerHaptic();
    if (!ok) {
      showStatusNote('Vibration is not supported or is blocked in this browser.');
    }
  }
});

for (const btn of els.themeButtons) {
  btn.addEventListener('click', () => {
    const choice = btn.dataset.themeChoice;
    if (choice && choice !== settings.theme) {
      settings.theme = choice;
      persistSettings();
      applyTheme();
    }
  });
}

if (darkMediaQuery) {
  const onSchemeChange = () => {
    if (settings.theme === 'system') {
      applyTheme();
    }
  };
  if (typeof darkMediaQuery.addEventListener === 'function') {
    darkMediaQuery.addEventListener('change', onSchemeChange);
  }
}

for (const btn of els.unitButtons) {
  btn.addEventListener('click', () => {
    const choice = btn.dataset.unitChoice;
    if (choice && choice !== settings.speedUnit) {
      settings.speedUnit = choice;
      persistSettings();
      renderSpeed();
    }
  });
}

els.speedSlider.addEventListener('input', () => {
  const rawVal = Number(els.speedSlider.value);
  settings.turnsPerSec = unitValueToTurnsPerSec(rawVal, settings.speedUnit);
  persistSettings();
  renderSpeed();
});

els.speedDecBtn.addEventListener('click', () => {
  settings.turnsPerSec = stepUnitValue(settings.turnsPerSec, settings.speedUnit, -1);
  persistSettings();
  renderSpeed();
});

els.speedIncBtn.addEventListener('click', () => {
  settings.turnsPerSec = stepUnitValue(settings.turnsPerSec, settings.speedUnit, 1);
  persistSettings();
  renderSpeed();
});

els.headerInstallBtn.addEventListener('click', promptInstall);
els.bannerInstallBtn.addEventListener('click', promptInstall);
els.bannerDismissBtn.addEventListener('click', () => {
  runtime.installBannerDismissed = true;
  renderInstallUI();
});

window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  runtime.deferredInstallPrompt = event;
  renderInstallUI();
});

window.addEventListener('appinstalled', () => {
  runtime.deferredInstallPrompt = null;
  renderInstallUI();
});

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') {
    if (runtime.isRunning) {
      runtime.lastFrameTime = performance.now();
      requestWakeLock();
    }
  } else {
    releaseWakeLock();
  }
});

document.addEventListener('keydown', (event) => {
  const tag = event.target && event.target.tagName;
  if (tag === 'INPUT' || tag === 'BUTTON' || tag === 'TEXTAREA') return;

  if (event.code === 'Space') {
    event.preventDefault();
    toggleRunning();
  } else if (event.key === 'r' || event.key === 'R') {
    resetPacer();
  }
});

function syncViewportHeight() {
  const vv = window.visualViewport;
  const height =
    vv && vv.scale <= 1.01
      ? Math.min(window.innerHeight, vv.height)
      : window.innerHeight;
  if (height > 0) {
    document.documentElement.style.setProperty('--app-height', `${Math.floor(height)}px`);
  }
}

/* ---------- Service Worker & Initial Render ---------- */

syncViewportHeight();
window.addEventListener('resize', syncViewportHeight);
window.addEventListener('orientationchange', syncViewportHeight);
window.addEventListener('pageshow', () => {
  syncViewportHeight();
  window.requestAnimationFrame(syncViewportHeight);
});
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncViewportHeight);
}

if ('serviceWorker' in navigator) {
  const hadController = Boolean(navigator.serviceWorker.controller);
  let refreshedForUpdate = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (hadController && !refreshedForUpdate) {
      refreshedForUpdate = true;
      window.location.reload();
    }
  });
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('./sw.js', { updateViaCache: 'none' })
      .then((reg) => reg.update().catch(() => {}))
      .catch(() => {});
  });
}

applyTheme();
renderDirection();
renderCueToggles();
renderSpeed();
renderHandle();
renderStats();
renderRunningState();
renderInstallUI();
preloadClickBytes();
