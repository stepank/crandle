# Crandle

A lightweight, offline-ready single-page PWA for pacing manual coffee grinding speed.

## Features

- **Smooth rotating handle dial** with quarter-turn and 12 o'clock reference markers so you can match your hand continuously throughout each revolution.
- **Adjustable speed slider** (`0.25–4.00`) with a **turns/s ↔ s/turn** unit toggle, live RPM readout, and fine `-`/`+` step buttons.
- **Persistent settings** saved locally in `localStorage` (speed, unit, direction, theme, audio tick, vibration).
- **Clockwise / Counter-clockwise** rotation toggle.
- **Start / Pause** (tap the wheel directly), **Turn counter & elapsed timer**, and **Reset**.
- **Screen Wake Lock** while running so Android screens stay awake mid-grind.
- **Optional per-turn cues** — CC0 click audio sample (from [Kenney Interface Sounds](https://kenney.nl/assets/interface-sounds), CC0 1.0) and Android haptic vibration.
- **System Dark / Light theme** with manual Auto / Light / Dark override.
- **Installable Android PWA** with offline Service Worker caching and in-app install prompt.

## Hosting on GitHub Pages

This repository includes `.github/workflows/pages.yml` to deploy automatically on every push to `main`.

1. Ensure the repository can publish GitHub Pages (public repo on GitHub Free, or private/public with GitHub Pro).
2. Go to **Settings → Pages → Build and deployment → Source** and choose **GitHub Actions**.
3. Merge/push to `main` (or run the **Deploy to GitHub Pages** workflow manually).
4. Open `https://stepank.github.io/crandle/` in Chrome on Android and tap **Install** to add Crandle to your home screen.

## Local Development & Tests

Serve locally with any static HTTP server (required for ES modules and Service Worker):

```bash
python -m http.server 8000
```

Run unit tests (Node.js):

```bash
node --test tests/pacer.test.mjs
```
