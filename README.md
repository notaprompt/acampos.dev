# campos.works

Personal site for Alexander Campos: project notes, essays, interactive research instruments, and work history.

Built with Astro, vanilla JS, WebGL2 shaders, and 1-bit Bayer dither marks generated from local project data (`scripts/dither-thumbs.py`). Every public page clears [`slop-cop`](https://github.com/notaprompt/slop-cop) before shipping, and `scripts/site-drift.mjs` checks prose claims and database counts against reality once a week.

## Run locally

```bash
npm install
npm run dev
npm run verify   # typecheck, Astro static build, and 84 tests
```

Live at [campos.works](https://campos.works).
