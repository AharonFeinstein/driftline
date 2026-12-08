# Driftline

A top-down Newtonian space combat game for the browser: fly an interceptor with real momentum, fight
alongside AI wingmen, and take capital ships apart system by system. An original game inspired by the
spirit of classic 90s space sims.

**Play:** https://aharonfeinstein.github.io/driftline/ (on a phone: open it in Chrome, then *Install app*).

- Keyboard + mouse, PS5 controller, or touch (twin-stick style).
- Three training missions, then *Ore Lane*: escort a convoy past an enemy destroyer. Skirmish mode for endless waves.

## Develop

```
npm install
npm run dev      # local dev server
npm run verify   # type-check + tests
npm run build    # dist/ (the site) and dist-single/index.html (one-file build)
```

Pushing to `main` deploys `dist/` to GitHub Pages (`.github/workflows/pages.yml`).
Project notes for contributors: `CLAUDE.md` and `STATUS.md`.
