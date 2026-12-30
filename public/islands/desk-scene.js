// Interactive 480x210 pure-integer pixel architectural room elevation
// Ultrawide monitor runs a native 18-quad infinite-hall tunnel driven by REAL Web Audio FFT
(function () {
  if (window.__deskSceneInit) return;
  if (window.__deskSceneCleanup) window.__deskSceneCleanup();
  window.__deskSceneInit = true;

  var canvas = document.getElementById('desk-scene');
  if (!canvas) return;
  var isCompact = canvas.dataset.compact === '1';
  var ctx = canvas.getContext('2d', { alpha: false });
  ctx.imageSmoothingEnabled = false;

  var W = 480, H = 210;
  canvas.width = W;
  canvas.height = H;
  var buf = new Uint8Array(W * H);
  var imgData = ctx.createImageData(W, H);
  var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  var initThemeAttr = document.documentElement.getAttribute('data-theme') || 'light';
  var currentTheme = initThemeAttr === 'light' ? 'stock-clay' : initThemeAttr === 'dark' ? 'mono-lapis' : 'legacy-obsidian';
  var ledsMinimal = true;
  var STAMP_MODES = ['riso'];
  var stampIdx = 0;
  var hoverId = null;
  var tickCount = 0;

  var playing = false;
  var hasLiveFft = false;
  var liveKick = false;
  var kickHold = 0;
  var freqBuf = null;
  var waveBuf = null;
  var sBass = 0, sMid = 0, sHigh = 0, prevBass = 0, sLoud = 0;
  var sSub = 0, prevHigh = 0, highHit = 0, wavePhase = 0;
  var sRms = 0, sVocal = 0, prevVocal = 0, sTotal = 0;
  var flashEnergy = 0, reverseTimer = 0;
  var chaseX = 0, chaseY = 0, steerAngle = 0;
  var lastFrameTs = 0, lastDrawTs = 0, furnitureAccum = 0, rafId = null;

  var hallZ = 0;
  var visTime = 0;
  var bendAngle1 = 0;
  var bendAngle2 = 1.4;
  var bendX1 = 0, bendY1 = 0, bendX2 = 0, bendY2 = 0;

  var playBtn = document.getElementById('ds-play-btn');
  var playText = document.getElementById('ds-play-text');
  var nextBtn = document.getElementById('ds-next-btn');
  var trackTitleEl = document.getElementById('ds-track-title');
  var trackArtistEl = document.getElementById('ds-track-artist');
  var scrubEl = document.getElementById('ds-scrub');
  var scrubFillEl = document.getElementById('ds-scrub-fill');
  var scrubHeadEl = document.getElementById('ds-scrub-head');
  var timeEl = document.getElementById('ds-time');
  var roomHintEl = document.getElementById('ds-room-hint');
  var lightsBtn = document.getElementById('ds-lights-btn');
  var isScrubbing = false;

  var HOTSPOT_HINTS = {
    lamp: 'lamp → lights',
    ultrawide: 'monitor → play / pause',
    hifi: 'hi-fi → play / pause',
    speakers: 'speakers → next track',
    speakersR: 'speakers → next track',
    books: 'bookshelf → influences',
    art: 'frame → about',
    crt: 'crt → projects',
    oliverRug: 'oliver → room'
  };

  function isDarkGround() {
    return currentTheme === 'mono-lapis' || currentTheme === 'legacy-obsidian';
  }

  function isLegacy() {
    return currentTheme === 'legacy-obsidian';
  }

  function syncLightsLabel() {
    if (lightsBtn) {
      lightsBtn.textContent = currentTheme === 'legacy-obsidian'
        ? 'lights: legacy'
        : currentTheme === 'mono-lapis'
          ? 'lights: night'
          : 'lights: day';
    }
  }

  function setSceneTheme(t) {
    currentTheme = t === 'light' ? 'stock-clay' : t === 'dark' ? 'mono-lapis' : 'legacy-obsidian';
    syncLightsLabel();
    render();
  }
  window.__setDeskSceneTheme = setSceneTheme;

  function toggleLights() {
    var cur = document.documentElement.getAttribute('data-theme') || 'light';
    var next = cur === 'light' ? 'dark' : cur === 'dark' ? 'legacy' : 'light';
    document.documentElement.setAttribute('data-theme', next);
    try { localStorage.setItem('campos-theme', next); } catch (err) {}
    setSceneTheme(next);
    if (window.__setAsciiTheme) window.__setAsciiTheme(next === 'light' ? 0.0 : 1.0);
  }

  function formatTrackTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) return '0:00';
    var total = Math.floor(sec);
    var m = Math.floor(total / 60);
    var s = total % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }

  function syncTrackProgress(overrideFrac) {
    var audioEl = document.getElementById('music-player-audio');
    var dur = audioEl && Number.isFinite(audioEl.duration) && audioEl.duration > 0 ? audioEl.duration : 0;
    var cur = audioEl && Number.isFinite(audioEl.currentTime) ? audioEl.currentTime : 0;
    var frac = typeof overrideFrac === 'number'
      ? Math.min(1, Math.max(0, overrideFrac))
      : (dur > 0 ? Math.min(1, Math.max(0, cur / dur)) : 0);
    var pct = (frac * 100).toFixed(2) + '%';
    if (scrubFillEl) scrubFillEl.style.width = pct;
    if (scrubHeadEl) scrubHeadEl.style.left = pct;
    if (scrubEl) scrubEl.setAttribute('aria-valuenow', String(Math.round(frac * 100)));
    if (timeEl) {
      var shownCur = typeof overrideFrac === 'number' && dur > 0 ? frac * dur : cur;
      timeEl.textContent = dur > 0
        ? formatTrackTime(shownCur) + ' / ' + formatTrackTime(dur)
        : formatTrackTime(shownCur);
    }
  }

  function seekToClientX(clientX, commit) {
    if (!scrubEl) return;
    var rect = scrubEl.getBoundingClientRect();
    if (!rect.width) return;
    var frac = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    syncTrackProgress(frac);
    if (commit) {
      var audioEl = document.getElementById('music-player-audio');
      if (audioEl && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
        audioEl.currentTime = frac * audioEl.duration;
      }
    }
  }

  function onScrubDown(e) {
    if (!scrubEl) return;
    isScrubbing = true;
    scrubEl.classList.add('is-scrubbing');
    try { scrubEl.setPointerCapture(e.pointerId); } catch (err) {}
    seekToClientX(e.clientX, true);
  }

  function onScrubMove(e) {
    if (!isScrubbing) return;
    seekToClientX(e.clientX, true);
  }

  function onScrubUp(e) {
    if (!isScrubbing || !scrubEl) return;
    isScrubbing = false;
    scrubEl.classList.remove('is-scrubbing');
    try { scrubEl.releasePointerCapture(e.pointerId); } catch (err) {}
    seekToClientX(e.clientX, true);
  }

  function onScrubKey(e) {
    var audioEl = document.getElementById('music-player-audio');
    if (!audioEl || !Number.isFinite(audioEl.duration) || audioEl.duration <= 0) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      audioEl.currentTime = Math.min(audioEl.duration, audioEl.currentTime + 5);
      syncTrackProgress();
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      audioEl.currentTime = Math.max(0, audioEl.currentTime - 5);
      syncTrackProgress();
    }
  }

  function onAudioProgressEvent() {
    if (!isScrubbing) syncTrackProgress();
  }

  function syncAudioCaption(detail) {
    var audioEl = document.getElementById('music-player-audio');
    var tr = (detail && detail.track) || window.__mpCurrentTrack || null;
    var isOn = detail && typeof detail.playing === 'boolean'
      ? detail.playing
      : !!(audioEl && !audioEl.paused && !audioEl.ended && audioEl.currentTime > 0);
    playing = isOn;
    if (trackTitleEl) {
      trackTitleEl.textContent = (tr && tr.title) ? tr.title : 'ready';
    }
    if (trackArtistEl) {
      trackArtistEl.textContent = (tr && tr.artist) ? ', ' + tr.artist : '';
    }
    if (playBtn) {
      playBtn.setAttribute('aria-pressed', isOn ? 'true' : 'false');
    }
    if (playText) {
      playText.textContent = isOn ? 'pause' : 'play';
    }
    syncTrackProgress();
    if (typeof syncLoopState === 'function') syncLoopState();
  }

  function onMusicState(e) {
    syncAudioCaption(e && e.detail);
  }
  window.addEventListener('campos-music-state', onMusicState);

  var boundAudioEl = document.getElementById('music-player-audio');
  if (boundAudioEl) {
    boundAudioEl.addEventListener('timeupdate', onAudioProgressEvent);
    boundAudioEl.addEventListener('loadedmetadata', onAudioProgressEvent);
    boundAudioEl.addEventListener('durationchange', onAudioProgressEvent);
    boundAudioEl.addEventListener('seeked', onAudioProgressEvent);
    boundAudioEl.addEventListener('play', onAudioProgressEvent);
    boundAudioEl.addEventListener('pause', onAudioProgressEvent);
    boundAudioEl.addEventListener('ended', onAudioProgressEvent);
  }
  if (scrubEl) {
    scrubEl.addEventListener('pointerdown', onScrubDown);
    scrubEl.addEventListener('pointermove', onScrubMove);
    scrubEl.addEventListener('pointerup', onScrubUp);
    scrubEl.addEventListener('pointercancel', onScrubUp);
    scrubEl.addEventListener('keydown', onScrubKey);
  }

  function onPlayClick() {
    if (typeof window.__mpTogglePlay === 'function') window.__mpTogglePlay();
  }
  function onNextClick() {
    if (typeof window.__mpNextTrack === 'function') window.__mpNextTrack();
  }
  if (playBtn) playBtn.addEventListener('click', onPlayClick);
  if (nextBtn) nextBtn.addEventListener('click', onNextClick);
  if (lightsBtn) lightsBtn.addEventListener('click', toggleLights);

      const C_PAPER = 0, C_INK = 1, C_SPOT = 2, C_GLASS = 3, C_GRN = 4, C_AMB = 5, C_RED = 6, C_DIM = 7, C_LITE = 8, C_STAMP = 9, C_STAMP_B = 10, C_STAMP_MIX = 11;

      function drawClippedRect(rx0, ry0, rx1, ry1, vx0, vy0, vx1, vy1, c) {
        if (rx1 < vx0 || rx0 > vx1 || ry1 < vy0 || ry0 > vy1) return;
        const cx0 = Math.max(rx0, vx0);
        const cx1 = Math.min(rx1, vx1);
        const cy0 = Math.max(ry0, vy0);
        const cy1 = Math.min(ry1, vy1);
        if (ry0 >= vy0 && ry0 <= vy1 && cx0 <= cx1) hLine(cx0, cx1, ry0, c);
        if (ry1 >= vy0 && ry1 <= vy1 && cx0 <= cx1) hLine(cx0, cx1, ry1, c);
        if (rx0 >= vx0 && rx0 <= vx1 && cy0 <= cy1) vLine(rx0, cy0, cy1, c);
        if (rx1 >= vx0 && rx1 <= vx1 && cy0 <= cy1) vLine(rx1, cy0, cy1, c);
      }

      function drawClippedLine(x0, y0, x1, y1, vx0, vy0, vx1, vy1, c, dash) {
        let ix0 = x0 | 0, iy0 = y0 | 0;
        const ix1 = x1 | 0, iy1 = y1 | 0;
        const dx = Math.abs(ix1 - ix0), sx = ix0 < ix1 ? 1 : -1;
        const dy = -Math.abs(iy1 - iy0), sy = iy0 < iy1 ? 1 : -1;
        let err = dx + dy, step = 0;
        for (;;) {
          if ((!dash || (step % dash === 0)) && ix0 >= vx0 && ix0 <= vx1 && iy0 >= vy0 && iy0 <= vy1) {
            px(ix0, iy0, c);
          }
          if (ix0 === ix1 && iy0 === iy1) break;
          const e2 = 2 * err;
          if (e2 >= dy) { err += dy; ix0 += sx; }
          if (e2 <= dx) { err += dx; iy0 += sy; }
          step++;
        }
      }

      const HOTSPOTS = [
        { id: 'speakers',  label: 'tower speakers -> listening', x: 10,  y: 52,  w: 36, h: 112 },
        { id: 'art',       label: 'framed print -> about',       x: 48,  y: 30,  w: 58, h: 62  },
        { id: 'hifi',      label: 'hi-fi receiver -> music',     x: 42,  y: 112, w: 72, h: 52  },
        { id: 'crt',       label: 'CRT monitor -> terminal',     x: 110, y: 58,  w: 54, h: 58  },
        { id: 'ultrawide', label: 'ultrawide -> work',           x: 172, y: 45,  w: 128, h: 64 },
        { id: 'server',    label: 'home server -> local MLX',    x: 120, y: 136, w: 34, h: 36  },
        { id: 'lamp',      label: 'pendant lamp -> day/night',   x: 214, y: 2,   w: 38, h: 42  },
        { id: 'chair',     label: 'Eames chair -> studio',       x: 206, y: 126, w: 50, h: 64  },
        { id: 'oliverRug', label: 'oliver -> sleeping',          x: 292, y: 167, w: 38, h: 28  },
        { id: 'books',     label: 'bookshelf -> influences',     x: 304, y: 34,  w: 78, h: 74  },
        { id: 'printer',   label: '3D printer -> projects',      x: 338, y: 78,  w: 48, h: 42  },
        { id: 'window',    label: 'window -> Virginia',          x: 394, y: 24,  w: 68, h: 100 },
        { id: 'speakersR', label: 'tower speakers -> listening', x: 436, y: 52,  w: 36, h: 112 }
      ];

      // ── Pure Integer MacPaint / Architectural Tile Patterns (zero zebra walls!) ──
      const PAT_PAPER      = function () { return C_PAPER; };
      const PAT_INK        = function () { return C_INK; };
      const PAT_SPOT       = function () { return C_SPOT; };
      const PAT_GLASS      = function () { return C_GLASS; };
      const PAT_PLASTER    = function (x, y) { return ((x & 3) === 0 && (y & 3) === ((x >> 2) & 1) * 2) ? C_INK : C_PAPER; };
      const PAT_DOT_LIGHT  = function (x, y) { return ((x & 1) === 0 && (y & 1) === 0 && ((x + y) & 3) === 0) ? C_INK : C_PAPER; };
      const PAT_DOT_25     = function (x, y) { return ((x & 1) === 0 && (y & 1) === 0) ? C_INK : C_PAPER; };
      const PAT_CHECK_50   = function (x, y) { return ((x + y) & 1) === 0 ? C_INK : C_PAPER; };
      const PAT_VERT_SLAT  = function (x)    { return (x % 3) === 0 ? C_INK : C_PAPER; };
      const PAT_HORIZ_FINE = function (x, y) { return (y % 3) === 0 ? C_INK : C_PAPER; };
      const PAT_DIAG_HATCH = function (x, y) { return ((x + y) % 4) === 0 ? C_INK : C_PAPER; };
      const PAT_BRICK_MIN  = function (x, y) {
        if (y % 6 === 0) return C_INK;
        const off = ((y / 6) | 0) % 2 === 0 ? 0 : 6;
        return (x + off) % 12 === 0 ? C_INK : C_PAPER;
      };
      const PAT_DARK_75    = function (x, y) { return ((x & 1) === 1 && (y & 1) === 1) ? C_PAPER : C_INK; };

      // ── Pure Integer Pixel Primitives ──
      function px(x, y, c) {
        x = x | 0; y = y | 0;
        if (x >= 0 && x < W && y >= 0 && y < H) {
          buf[y * W + x] = c;
        }
      }

      function hLine(x1, x2, y, c) {
        x1 = x1 | 0; x2 = x2 | 0; y = y | 0;
        if (y < 0 || y >= H) return;
        if (x1 > x2) { const tmp = x1; x1 = x2; x2 = tmp; }
        for (let x = Math.max(0, x1); x <= Math.min(W - 1, x2); x++) buf[y * W + x] = c;
      }

      function vLine(x, y1, y2, c) {
        x = x | 0; y1 = y1 | 0; y2 = y2 | 0;
        if (x < 0 || x >= W) return;
        if (y1 > y2) { const tmp = y1; y1 = y2; y2 = tmp; }
        for (let y = Math.max(0, y1); y <= Math.min(H - 1, y2); y++) buf[y * W + x] = c;
      }

      function bLine(x0, y0, x1, y1, c) {
        x0 = x0 | 0; y0 = y0 | 0; x1 = x1 | 0; y1 = y1 | 0;
        let dx = Math.abs(x1 - x0), sx = x0 < x1 ? 1 : -1;
        let dy = -Math.abs(y1 - y0), sy = y0 < y1 ? 1 : -1;
        let err = dx + dy;
        while (true) {
          px(x0, y0, c);
          if (x0 === x1 && y0 === y1) break;
          const e2 = 2 * err;
          if (e2 >= dy) { err += dy; x0 += sx; }
          if (e2 <= dx) { err += dx; y0 += sy; }
        }
      }

      function patRect(x, y, w, h, patFn, outlineC) {
        x = x | 0; y = y | 0; w = w | 0; h = h | 0;
        if (patFn) {
          for (let yy = y; yy < y + h; yy++) {
            for (let xx = x; xx < x + w; xx++) {
              if (xx >= 0 && xx < W && yy >= 0 && yy < H) {
                buf[yy * W + xx] = patFn(xx, yy);
              }
            }
          }
        }
        if (outlineC !== null && outlineC !== undefined) {
          hLine(x, x + w - 1, y, outlineC);
          hLine(x, x + w - 1, y + h - 1, outlineC);
          vLine(x, y, y + h - 1, outlineC);
          vLine(x + w - 1, y, y + h - 1, outlineC);
        }
      }

      function fillRect(x, y, w, h, c) {
        patRect(x, y, w, h, function () { return c; }, null);
      }

      function bCircleFill(cx, cy, r, patFn, outlineC) {
        cx = cx | 0; cy = cy | 0; r = r | 0;
        const r2 = r * r;
        if (patFn) {
          for (let yy = cy - r; yy <= cy + r; yy++) {
            for (let xx = cx - r; xx <= cx + r; xx++) {
              const dx = xx - cx, dy = yy - cy;
              if (dx * dx + dy * dy <= r2) px(xx, yy, patFn(xx, yy));
            }
          }
        }
        if (outlineC !== null && outlineC !== undefined) {
          let x = r, y = 0, err = 1 - x;
          while (x >= y) {
            px(cx + x, cy + y, outlineC); px(cx + y, cy + x, outlineC);
            px(cx - y, cy + x, outlineC); px(cx - x, cy + y, outlineC);
            px(cx - x, cy - y, outlineC); px(cx - y, cy - x, outlineC);
            px(cx + y, cy - x, outlineC); px(cx + x, cy - y, outlineC);
            y++;
            if (err < 0) err += 2 * y + 1;
            else { x--; err += 2 * (y - x) + 1; }
          }
        }
      }

      // Crisp custom 5x7 integer pixel bitmap font for CAMPOS.WORKS stamp
      const FONT57 = {
        'C': ['01110','10001','10000','10000','10000','10001','01110'],
        'A': ['01110','10001','10001','11111','10001','10001','10001'],
        'M': ['10001','11011','10101','10101','10001','10001','10001'],
        'P': ['11110','10001','10001','11110','10000','10000','10000'],
        'O': ['01110','10001','10001','10001','10001','10001','01110'],
        'S': ['01111','10000','10000','01110','00001','00001','11110'],
        '.': ['00000','00000','00000','00000','00000','01100','01100'],
        'W': ['10001','10001','10001','10101','10101','11011','10001'],
        'R': ['11110','10001','10001','11110','10100','10010','10001'],
        'K': ['10001','10010','10100','11000','10100','10010','10001']
      };
      function drawBitmapText(str, x, y, c, step) {
        const adv = step || 7;
        const dotAdv = step ? Math.min(5, step) : 5;
        let cx = x | 0;
        for (let i = 0; i < str.length; i++) {
          const g = FONT57[str[i]];
          if (g) {
            for (let r = 0; r < 7; r++) {
              for (let col = 0; col < 5; col++) {
                if (g[r][col] === '1') px(cx + col, y + r, c);
              }
            }
          }
          cx += str[i] === '.' ? dotAdv : adv;
        }
      }
      function drawRisoBitmapText(str, x, y) {
        // Pass 1 (under-pass): cobalt blue offset +1px right, +1px down
        drawBitmapText(str, x + 1, y + 1, C_STAMP_B, 8);
        // Pass 2 (over-pass): solid, unbroken vermilion glyph cleanly on top
        drawBitmapText(str, x, y, C_STAMP, 8);
      }

      function drawSpeaker(x, y, hi, bands) {
        const sc = hi ? C_SPOT : C_INK;
        const active = bands && bands.active;
        const sub = active ? bands.sub : 0;
        const bass = active ? bands.bass : 0;
        const mid = active ? bands.mid : 0;
        const vocal = active ? bands.vocal : 0;
        const high = active ? bands.high : 0;
        const hHit = active ? bands.highHit : 0;
        const flash = active ? bands.flash : 0;
        const kick = active && bands.kick;
        const waveDir = x < 200 ? 1 : -1;
        const wxBase = waveDir > 0 ? x + 30 : x - 3;

        // Cast floor stipple shadow
        patRect(x + 4, y + 104, 24, 5, PAT_DIAG_HATCH, null);
        // Beveled 3D cabinet depth (stays solidly planted on isolation spikes)
        patRect(x + 22, y - 4, 6, 108, PAT_DOT_25, sc);
        bLine(x, y, x + 5, y - 4, sc);
        bLine(x + 22, y, x + 27, y - 4, sc);
        // Front baffle
        patRect(x, y, 22, 104, PAT_PAPER, sc);
        vLine(x + 2, y + 3, y + 100, C_INK);
        vLine(x + 19, y + 3, y + 100, C_INK);

        // Tweeter (driven subtly by high frequencies + treble transients)
        const twHot = active && (high > 0.26 || hHit > 0.035);
        bCircleFill(x + 11, y + 13, 3, twHot ? PAT_DARK_75 : PAT_CHECK_50, sc);
        px(x + 11, y + 13, twHot ? C_INK : C_PAPER);

        // Midrange driver (restrained architectural cone driven by mid/vocal bands)
        const midPat = mid > 0.44 ? PAT_DARK_75 : mid > 0.22 ? PAT_CHECK_50 : PAT_DOT_25;
        const midCap = (active && (mid > 0.44 || vocal > 0.38)) ? 3 : 2;
        bCircleFill(x + 11, y + 30, 6, midPat, sc);
        bCircleFill(x + 11, y + 30, midCap, PAT_INK, sc);

        // 8-inch Woofer (always r=8; clean C_INK response + single kick arc)
        const bassLvl = active ? Math.min(1, bass * 1.1 + flash * 0.5) : 0;
        if (!active || bassLvl < 0.20) {
          bCircleFill(x + 11, y + 54, 8, PAT_CHECK_50, sc);
          bCircleFill(x + 11, y + 54, 3, PAT_PAPER, sc);
        } else if (bassLvl < 0.46 && !kick) {
          bCircleFill(x + 11, y + 54, 8, PAT_DARK_75, sc);
          bCircleFill(x + 11, y + 54, 3, PAT_PAPER, sc);
          px(x + 9, y + 52, C_PAPER);
        } else {
          bCircleFill(x + 11, y + 54, 8, PAT_DARK_75, sc);
          bCircleFill(x + 11, y + 54, 4, PAT_PAPER, sc);
          px(x + 11, y + 54, C_INK);
          vLine(wxBase + waveDir, y + 51, y + 57, C_INK);
          px(wxBase, y + 50, C_INK);
          px(wxBase, y + 58, C_INK);
        }

        // Bass reflex port (subtle depth pulse on deepest sub-bass)
        patRect(x + 6, y + 76, 10, 8, (active && sub > 0.30) ? PAT_INK : PAT_DARK_75, sc);

        // Isolation spike feet
        vLine(x + 3, y + 104, y + 107, sc);
        vLine(x + 18, y + 104, y + 107, sc);
      }

      function buildScene() {
        const dark = isDarkGround();
        const b1 = ((tickCount >> 3) & 1) === 0;      // slow blink
        const b2 = ((tickCount >> 1) & 1) === 0;      // fast drive blink
        const b3 = (((tickCount + 3) >> 2) & 1) === 0;
        const kick = playing && (hasLiveFft ? liveKick : (Math.sin(visTime * 3.1) > 0.82));

        // 1. Clean archival paper wall (delicate drafting border frame + crown/baseboard)
        buf.fill(C_PAPER);
        // Very subtle plaster texture band along top wall only (keeps room airy, zero zebra!)
        patRect(8, 12, W - 16, 140, PAT_PLASTER, null);
        // Clean ceiling cornice & recessed MCM baseboard
        hLine(8, W - 9, 12, C_INK);
        hLine(8, W - 9, 14, C_INK);
        const FLOOR_Y = 152;
        hLine(8, W - 9, FLOOR_Y - 5, C_INK);
        hLine(8, W - 9, FLOOR_Y, C_INK);

        // Clean perspective hardwood planks
        [162, 174, 188, 204].forEach(function (py) {
          hLine(8, W - 9, py, C_INK);
        });
        for (let i = -9; i <= 9; i++) {
          bLine(240 + i * 24, FLOOR_Y, 240 + i * 44, H - 1, C_INK);
        }

        // Outer drafting plate border (clean architectural print edge)
        hLine(0, W - 1, 0, C_INK);
        hLine(0, W - 1, H - 1, C_INK);
        vLine(0, 0, H - 1, C_INK);
        vLine(W - 1, 0, H - 1, C_INK);

        // 2. Clean geometric woven rug (foreground) with pixel fringe
        const rx = 122, ry = 166, rw = 236, rh = 32;
        patRect(rx, ry, rw, rh, PAT_PAPER, C_INK);
        patRect(rx + 4, ry + 3, rw - 8, rh - 6, PAT_DOT_LIGHT, C_INK);
        for (let dx = rx + 20; dx < rx + rw - 16; dx += 22) {
          bLine(dx, ry + 9, dx + 7, ry + 16, C_INK);
          bLine(dx + 7, ry + 16, dx, ry + 23, C_INK);
          bLine(dx, ry + 23, dx - 7, ry + 16, C_INK);
          bLine(dx - 7, ry + 16, dx, ry + 9, C_INK);
        }
        for (let fy = ry + 2; fy < ry + rh - 1; fy += 3) {
          hLine(rx - 5, rx - 1, fy, C_INK);
          hLine(rx + rw, rx + rw + 4, fy, C_INK);
        }

        // 3. Tall MCM Window (far right) with pixel venetian blinds + tree + Day/Night sky
        const wx = 396, wy = 26, ww = 62, wh = 94;
        const winSc = hoverId === 'window' ? C_SPOT : C_INK;
        patRect(wx - 2, wy - 2, ww + 4, wh + 4, PAT_PAPER, winSc);
        patRect(wx + 2, wy + 2, ww - 4, wh - 4, dark ? PAT_GLASS : PAT_PAPER, winSc);
        // Venetian blinds across upper pane
        patRect(wx + 3, wy + 3, ww - 6, 22, PAT_HORIZ_FINE, null);
        // Muntins
        vLine(wx + 31, wy + 2, wy + wh - 3, winSc);
        hLine(wx + 2, wx + ww - 3, wy + 52, winSc);
        // Day pixel sun or Night pixel crescent moon + stars
        if (dark) {
          bCircleFill(wx + 16, wy + 36, 5, function () { return C_AMB; }, null);
          bCircleFill(wx + 18, wy + 34, 4, PAT_GLASS, null);
          px(wx + 42, wy + 34, C_LITE);
          px(wx + 49, wy + 42, C_LITE);
          px(wx + 11, wy + 46, C_LITE);
        } else {
          bCircleFill(wx + 46, wy + 36, 4, function () { return C_AMB; }, null);
          // Delicate inked cloud pixels
          hLine(wx + 10, wx + 22, wy + 40, C_INK);
          bLine(wx + 11, wy + 39, wx + 15, wy + 36, C_INK);
          bLine(wx + 15, wy + 36, wx + 21, wy + 39, C_INK);
        }
        // Pixel tree silhouette outside lower window
        bLine(wx + 2, wy + 78, wx + 24, wy + 64, C_INK);
        bLine(wx + 14, wy + 70, wx + 22, wy + 78, C_INK);
        bLine(wx + 59, wy + 74, wx + 36, wy + 60, C_INK);
        bCircleFill(wx + 25, wy + 63, 4, PAT_CHECK_50, null);
        bCircleFill(wx + 37, wy + 60, 5, PAT_CHECK_50, null);
        // Window sill
        patRect(wx - 4, wy + wh + 1, ww + 8, 4, PAT_PAPER, winSc);

        // 4. Double-matted framed wall print (upper left) — RECURSIVE Droste miniature of the room itself!
        const ax = 48, ay = 32, aw = 52, ah = 54;
        const artSc = hoverId === 'art' ? C_SPOT : C_INK;
        patRect(ax + aw, ay + 2, 3, ah, PAT_DIAG_HATCH, null);
        patRect(ax, ay, aw, ah, PAT_PAPER, artSc);
        patRect(ax + 5, ay + 5, aw - 10, ah - 10, PAT_PAPER, C_INK);
        // Inside the mat: a miniature 1-bit pixel elevation of this exact room
        const ix = ax + 7, iy = ay + 7, iw = aw - 14, ih = ah - 14; // 38x40
        patRect(ix, iy, iw, ih, PAT_PLASTER, null);
        hLine(ix, ix + iw - 1, iy + 27, C_INK); // mini floor line
        // Mini left & right tower speakers
        patRect(ix + 1, iy + 12, 4, 15, PAT_CHECK_50, C_INK);
        patRect(ix + iw - 5, iy + 12, 4, 15, PAT_CHECK_50, C_INK);
        // Mini desk + legs
        hLine(ix + 7, ix + iw - 8, iy + 21, C_INK);
        hLine(ix + 7, ix + iw - 8, iy + 22, C_INK);
        vLine(ix + 8, iy + 22, iy + 27, C_INK);
        vLine(ix + iw - 9, iy + 22, iy + 27, C_INK);
        // Mini CRT + mini ultrawide Mac window
        patRect(ix + 9, iy + 15, 6, 5, PAT_PAPER, C_INK);
        patRect(ix + 17, iy + 15, 11, 5, PAT_PAPER, C_INK);
        px(ix + 21, iy + 17, C_SPOT); // mini blinking cursor echo
        // Mini pendant lamp hanging from ceiling
        vLine(ix + 19, iy, iy + 5, C_INK);
        hLine(ix + 17, ix + 21, iy + 5, C_INK);
        px(ix + 19, iy + 6, C_AMB);
        // Mini rug line in foreground
        patRect(ix + 10, iy + 31, 18, 4, PAT_DOT_25, C_INK);
        // Recursive 7x7 mini picture frame on the mini wall (with 1 pixel inside it!)
        patRect(ix + 6, iy + 4, 7, 7, PAT_PAPER, C_INK);
        px(ix + 9, iy + 7, C_INK);

        // 5. Left & Right Floor-Standing Tower Speakers (decomposed 4-band per-driver response)
        const spkBands = {
          active: playing,
          sub: hasLiveFft ? sSub : (playing ? 0.25 + 0.15 * Math.sin(visTime * 2.1) : 0),
          bass: hasLiveFft ? sBass : (playing ? 0.35 + 0.25 * Math.max(0, Math.sin(visTime * 3.1)) : 0),
          mid: hasLiveFft ? sMid : (playing ? 0.32 + 0.18 * Math.sin(visTime * 4.3) : 0),
          vocal: hasLiveFft ? sVocal : (playing ? 0.28 + 0.16 * Math.sin(visTime * 3.7) : 0),
          high: hasLiveFft ? sHigh : (playing ? 0.22 + 0.14 * Math.abs(Math.sin(visTime * 6.2)) : 0),
          highHit: hasLiveFft ? highHit : 0,
          flash: flashEnergy,
          kick: kick,
          phase: wavePhase
        };
        drawSpeaker(12, 54, hoverId === 'speakers', spkBands);
        drawSpeaker(440, 54, hoverId === 'speakersR', spkBands);

        // 6. Left MCM Walnut Credenza + Hi-Fi Receiver + Leaning Vinyl
        const cx = 42, cy = 128, cw = 64, ch = 26;
        const hifiSc = hoverId === 'hifi' ? C_SPOT : C_INK;
        patRect(cx + 4, cy + ch + 9, cw - 8, 4, PAT_DIAG_HATCH, null);
        patRect(cx, cy, cw, ch, PAT_VERT_SLAT, hifiSc);
        vLine(cx + 32, cy, cy + ch - 1, hifiSc);
        fillRect(cx + 26, cy + 8, 2, 8, C_PAPER);
        fillRect(cx + 36, cy + 8, 2, 8, C_PAPER);
        // Tapered legs
        bLine(cx + 6, cy + ch, cx + 3, cy + ch + 10, hifiSc);
        bLine(cx + cw - 6, cy + ch, cx + cw - 3, cy + ch + 10, hifiSc);
        // Vintage silver-face hi-fi stereo receiver (crisp light faceplate, no black box)
        patRect(cx + 4, cy - 14, 46, 14, PAT_PAPER, hifiSc);
        patRect(cx + 7, cy - 11, 24, 8, PAT_PAPER, hifiSc);
        // Fine radio tuning scale ticks + live VU needle
        for (let tx = cx + 12; tx <= cx + 29; tx += 3) px(tx, cy - 7, C_INK);
        const vuX = playing
          ? Math.round(cx + 12 + Math.min(1, (hasLiveFft ? (sLoud * 1.2 + sBass * 0.4) : (0.35 + 0.35 * Math.abs(Math.sin(visTime * 2.4))))) * 17)
          : (cx + 21);
        vLine(vuX, cy - 9, cy - 5, (playing && (liveKick || flashEnergy > 0.35)) ? C_SPOT : C_INK);
        // Single tiny blinking phosphor-green power pixel
        fillRect(cx + 9, cy - 8, 2, 2, b1 ? C_GRN : C_DIM);
        // Twin brushed knobs
        bCircleFill(cx + 37, cy - 7, 3, PAT_PAPER, hifiSc);
        bCircleFill(cx + 45, cy - 7, 2, PAT_PAPER, hifiSc);
        // Leaning vinyl sleeves
        bLine(cx + 53, cy - 1, cx + 57, cy - 13, hifiSc);
        bLine(cx + 56, cy - 1, cx + 60, cy - 12, C_INK);
        bLine(cx + 59, cy - 1, cx + 62, cy - 13, C_INK);

        // 7. Wall-Mounted Bookshelf (upper right) + Trailing Pixel Pothos
        const bx = 306, by = 40, bw = 74;
        const bookSc = hoverId === 'books' ? C_SPOT : C_INK;
        patRect(bx + 3, by + 26, bw - 2, 4, PAT_DIAG_HATCH, null);
        patRect(bx + 3, by + 58, bw - 2, 4, PAT_DIAG_HATCH, null);
        patRect(bx, by + 22, bw, 4, PAT_DARK_75, bookSc);
        patRect(bx, by + 54, bw, 4, PAT_DARK_75, bookSc);
        // Brackets
        vLine(bx + 8, by + 26, by + 32, bookSc);
        vLine(bx + bw - 8, by + 26, by + 32, bookSc);
        vLine(bx + 8, by + 58, by + 64, bookSc);
        vLine(bx + bw - 8, by + 58, by + 64, bookSc);
        // Top shelf books (varied heights + spine textures)
        const booksTop = [
          [4, 6, 18, PAT_PAPER], [11, 5, 22, PAT_CHECK_50], [17, 7, 17, PAT_PAPER],
          [25, 5, 20, PAT_DOT_25], [31, 6, 19, PAT_PAPER], [38, 5, 15, PAT_DARK_75],
          [44, 6, 21, PAT_PAPER]
        ];
        booksTop.forEach(function (bk) {
          patRect(bx + bk[0], by + 22 - bk[2], bk[1], bk[2], bk[3], bookSc);
          hLine(bx + bk[0] + 1, bx + bk[0] + bk[1] - 2, by + 22 - bk[2] + 4, C_INK);
        });
        // Leaning paperback
        bLine(bx + 52, by + 21, bx + 56, by + 6, bookSc);
        bLine(bx + 55, by + 21, bx + 59, by + 6, bookSc);
        // Potted trailing pothos plant
        const plx = bx + 64, ply = by + 22;
        patRect(plx, ply - 10, 11, 10, PAT_CHECK_50, bookSc);
        hLine(plx - 1, plx + 11, ply - 10, bookSc);
        [[-3,-13],[2,-17],[7,-16],[11,-12],[10,-4],[12,4],[8,12]].forEach(function (lf) {
          bCircleFill(plx + lf[0], ply + lf[1], 3, PAT_DOT_25, C_INK);
        });
        bLine(plx + 10, ply - 8, plx + 11, ply + 12, C_INK);

        // Lower shelf left books
        [[4,6,21,PAT_DOT_25],[11,5,17,PAT_PAPER],[17,7,23,PAT_CHECK_50],[25,6,18,PAT_PAPER]].forEach(function (bk) {
          patRect(bx + bk[0], by + 54 - bk[2], bk[1], bk[2], bk[3], bookSc);
        });

        // 8. Hanging MCM Dome Pendant Lamp (center) — warm amber filament!
        const lx = 232;
        const lampSc = hoverId === 'lamp' ? C_SPOT : C_INK;
        vLine(lx, 12, 24, lampSc);
        // Stepped pixel dome shade
        fillRect(lx - 4, 24, 9, 2, lampSc);
        fillRect(lx - 9, 26, 19, 3, lampSc);
        fillRect(lx - 13, 29, 27, 4, lampSc);
        hLine(lx - 11, lx + 11, 28, C_PAPER);
        // Warm amber bulb + crisp pixel light rays
        fillRect(lx - 2, 33, 5, 3, C_AMB);
        if (dark || hoverId === 'lamp') {
          px(lx - 8, 38, C_AMB); px(lx - 11, 42, C_AMB);
          px(lx, 39, C_AMB); px(lx, 44, C_AMB);
          px(lx + 8, 38, C_AMB); px(lx + 11, 42, C_AMB);
        }

        // 9. Wide MCM Walnut Desk + Legs + Cast Shadow
        const dx = 112, dy = 114, dw = 278, dh = 10;
        patRect(dx + 4, dy + dh, dw - 8, 8, PAT_DIAG_HATCH, null);
        patRect(dx, dy, dw, dh, PAT_DOT_LIGHT, C_INK);
        hLine(dx + 2, dx + dw - 3, dy + 3, C_INK);
        // Tapered legs
        patRect(dx + 8, dy + dh, 3, 52, PAT_INK, C_INK);
        patRect(dx + dw - 11, dy + dh, 3, 52, PAT_INK, C_INK);
        vLine(dx + 96, dy + dh, dy + dh + 42, C_INK);
        vLine(dx + dw - 96, dy + dh, dy + dh + 42, C_INK);

        // 10. Home Server Box tucked under left desk (live blinking green & amber LEDs!)
        const sx = 122, sy = 138, sw = 26, sh = 28;
        const srvSc = hoverId === 'server' ? C_SPOT : C_INK;
        patRect(sx + sw, sy + 2, 4, sh - 1, PAT_CHECK_50, null);
        patRect(sx, sy, sw, sh, PAT_PAPER, srvSc);
        for (let vy = sy + 8; vy < sy + 24; vy += 3) {
          hLine(sx + 4, sx + sw - 5, vy, C_INK);
        }
        fillRect(sx + 5, sy + 3, 2, 2, b2 ? C_GRN : C_DIM);
        fillRect(sx + 9, sy + 3, 2, 2, b3 ? C_AMB : C_DIM);

        // 11. Chunky Retro CRT Monitor (left of desk) — 1-bit light-paper HyperCard card!
        const rtx = 112, rty = 62, rtw = 50, rth = 44;
        const crtSc = hoverId === 'crt' ? C_SPOT : C_INK;
        patRect(rtx + 14, rty + rth, 22, 8, PAT_CHECK_50, crtSc);
        patRect(rtx, rty, rtw, rth, PAT_PAPER, crtSc);
        // Top vent slits
        for (let vx = rtx + 6; vx < rtx + rtw - 6; vx += 4) hLine(vx, vx + 1, rty + 2, C_INK);
        // Light-paper 1-bit Mac/HyperCard screen (zero heavy black box)
        const csx = rtx + 5, csy = rty + 6, csw = rtw - 10, csh = rth - 14;
        patRect(csx, csy, csw, csh, PAT_PAPER, crtSc);
        // Thin top card bar + tiny close square
        hLine(csx, csx + csw - 1, csy + 4, C_INK);
        px(csx + 2, csy + 2, C_INK);
        // Clean 1-bit card lines + blinking spot block cursor
        hLine(csx + 4, csx + 20, csy + 9, C_INK);
        hLine(csx + 4, csx + 30, csy + 13, C_INK);
        hLine(csx + 4, csx + 17, csy + 17, C_INK);
        hLine(csx + 4, csx + 26, csy + 21, C_INK);
        if (b1) fillRect(csx + 4, csy + 25, 4, 2, C_SPOT);
        // Single green power LED pixel on bezel
        fillRect(rtx + rtw - 8, rty + rth - 5, 2, 2, C_GRN);

        // 12. Expanded Center Ultrawide Monitor (128x60) — native 120x46 1-bit/2-ink infinite-hall wallpaper
        const ux = 172, uy = 45, uw = 128, uh = 60;
        const uwSc = hoverId === 'ultrawide' ? C_SPOT : C_INK;
        patRect(ux + 60, uy + uh, 8, 9, PAT_INK, uwSc);
        hLine(ux + 46, ux + 82, dy - 1, uwSc);
        patRect(ux, uy, uw, uh, PAT_PAPER, uwSc);
        const sx0 = 175, sy0 = 48, sw0 = 122, sh0 = 53;
        patRect(sx0, sy0, sw0, sh0, PAT_PAPER, uwSc);
        // Clean 5px Classic Mac top menu strip
        patRect(sx0, sy0, sw0, 5, PAT_PAPER, uwSc);
        fillRect(sx0 + 3, sy0 + 1, 2, 3, C_INK);
        hLine(sx0 + 8, sx0 + 13, sy0 + 2, C_INK);
        hLine(sx0 + 16, sx0 + 21, sy0 + 2, C_INK);
        hLine(sx0 + 24, sx0 + 29, sy0 + 2, C_INK);
        hLine(sx0 + sw0 - 11, sx0 + sw0 - 4, sy0 + 2, C_INK);
        // Full-screen 120x46 crisp orthogonal infinite-hall tunnel + S-curved rails + floor rungs + speed streaks + live waveform
        const vx0 = sx0 + 1, vy0 = sy0 + 6, vw = sw0 - 2, vh = sh0 - 7;
        const vx1 = vx0 + vw - 1, vy1 = vy0 + vh - 1;
        const vcx = vx0 + vw / 2 + chaseX * vw * 0.14 + bendX1 * 5.2;
        const vcy = vy0 + vh / 2 + chaseY * vh * 0.12 + bendY1 * 2.4;
        const ivcx = Math.round(vcx), ivcy = Math.round(vcy);
        // Build 18 depth slices sorted far-to-near (undistorted orthogonal rectangles with true bass-zoom lunge)
        const legacyMode = isLegacy();
        const sweepPos = (visTime * 0.35 + sBass * 0.25) % 1;
        const rectCount = 18;
        const slices = [];
        for (let ri = 0; ri < rectCount; ri++) {
          const zRaw = (((ri / rectCount) + hallZ) % 1 + 1) % 1;
          const z = Math.pow(zRaw, 2.2);
          if (z < 0.04) continue;
          const fv = (playing && hasLiveFft && freqBuf)
            ? (freqBuf[Math.floor(z * freqBuf.length) % freqBuf.length] / 255)
            : 0;
          const bassZoom = playing ? (1 + sBass * 0.16 + flashEnergy * 0.26 + fv * 0.10) : 1;
          const b1 = Math.sin(z * Math.PI * 1.2);
          const b2s = Math.sin((z - 0.3) * Math.PI * 1.1);
          const rw = (vw + 6) * z * bassZoom;
          const rh = (vh + 5) * z * bassZoom;
          const p = z * z;
          const rcx = vcx + (vx0 + vw / 2 - vcx) * p + (bendX1 * b1 + bendX2 * b2s) * (vw * 0.22);
          const rcy = vcy + (vy0 + vh / 2 - vcy) * p + (bendY1 * b1 + bendY2 * b2s) * (vh * 0.18);
          const rx0 = Math.round(rcx - rw / 2);
          const ry0 = Math.round(rcy - rh / 2);
          const rx1 = Math.round(rcx + rw / 2);
          const ry1 = Math.round(rcy + rh / 2);
          let sweepDist = Math.abs(zRaw - sweepPos);
          if (sweepDist > 0.5) sweepDist = 1 - sweepDist;
          const col = legacyMode
            ? ((z >= 0.62 || (playing && flashEnergy > 0.24 && z > 0.34)) ? C_SPOT : (z >= 0.34 || (playing && sweepDist < 0.11)) ? C_AMB : C_INK)
            : ((z >= 0.56 || (playing && (sweepDist < 0.10 || (flashEnergy > 0.22 && z > 0.30)))) ? C_SPOT : C_INK);
          slices.push({ z: z, rx0: rx0, ry0: ry0, rx1: rx1, ry1: ry1, rcx: rcx, rcy: rcy, rw: rw, rh: rh, col: col });
        }
        slices.sort(function (a, b) { return a.z - b.z; });
        // 1. S-curved 4-corner corridor rails connecting consecutive slices (bends cleanly with the tunnel)
        const railCol = legacyMode ? C_STAMP_B : C_INK;
        for (let si = 0; si < slices.length - 1; si++) {
          const sa = slices[si], sb = slices[si + 1];
          drawClippedLine(sa.rx0, sa.ry0, sb.rx0, sb.ry0, vx0, vy0, vx1, vy1, railCol, 2);
          drawClippedLine(sa.rx1, sa.ry0, sb.rx1, sb.ry0, vx0, vy0, vx1, vy1, railCol, 2);
          drawClippedLine(sa.rx1, sa.ry1, sb.rx1, sb.ry1, vx0, vy0, vx1, vy1, railCol, 2);
          drawClippedLine(sa.rx0, sa.ry1, sb.rx0, sb.ry1, vx0, vy0, vx1, vy1, railCol, 2);
        }
        // 2. Advancing perspective floor rungs rushing toward the viewer
        for (let gi = 0; gi < 8; gi++) {
          const gzRaw = (((gi / 8) + hallZ * 1.4) % 1 + 1) % 1;
          const gz = gzRaw * gzRaw;
          if (gz < 0.10) continue;
          const gBass = playing ? (1 + sBass * 0.14 + flashEnergy * 0.20) : 1;
          const gb1 = Math.sin(gz * Math.PI * 1.2);
          const gb2 = Math.sin((gz - 0.3) * Math.PI * 1.1);
          const gcx = vcx + (vx0 + vw / 2 - vcx) * gz * gz + (bendX1 * gb1 + bendX2 * gb2) * (vw * 0.22);
          const gcy = vcy + (vy0 + vh / 2 - vcy) * gz * gz + (bendY1 * gb1 + bendY2 * gb2) * (vh * 0.18);
          const gy = Math.round(gcy + (vh + 5) * gz * gBass * 0.44);
          const gxSpan = Math.round((vw + 6) * gz * gBass * 0.48);
          drawClippedLine(Math.round(gcx) - gxSpan, gy, Math.round(gcx) + gxSpan, gy, vx0, vy0, vx1, vy1, C_INK, 0);
        }
        // 3. Crisp orthogonal tunnel rectangles + flush 1px thickening stroke on bass kicks (zero split/skew!)
        for (let si = 0; si < slices.length; si++) {
          const sl = slices[si];
          drawClippedRect(sl.rx0, sl.ry0, sl.rx1, sl.ry1, vx0, vy0, vx1, vy1, sl.col);
          if (playing && (liveKick || flashEnergy > 0.34) && sl.z >= 0.62) {
            drawClippedRect(sl.rx0 - 1, sl.ry0 - 1, sl.rx1 + 1, sl.ry1 + 1, vx0, vy0, vx1, vy1, C_SPOT);
          }
        }
        // 4. Radial bass/loudness speed streaks darting inward from monitor edges
        if (playing && (sLoud > 0.24 || flashEnergy > 0.22)) {
          const streakCount = 8 + Math.floor(Math.min(1, sLoud + flashEnergy * 0.5) * 4);
          const streakLen = 0.20 + sLoud * 0.20 + flashEnergy * 0.14;
          const streakCol = flashEnergy > 0.32 ? C_SPOT : (legacyMode ? C_AMB : C_INK);
          for (let ski = 0; ski < streakCount; ski++) {
            const ang = (ski / streakCount) * Math.PI * 2 + visTime * 0.32;
            const ex = vcx + Math.cos(ang) * 72;
            const ey = vcy + Math.sin(ang) * 42;
            const ix2 = ex + (vcx - ex) * streakLen;
            const iy2 = ey + (vcy - ey) * streakLen;
            drawClippedLine(Math.round(ex), Math.round(ey), Math.round(ix2), Math.round(iy2), vx0, vy0, vx1, vy1, streakCol, 0);
          }
        }
        // Minimal 5x6 pixel padlock when locked/paused
        if (!playing) {
          const lx0 = vx0 + 3, ly0 = vy0 + 3;
          patRect(lx0 - 1, ly0 - 1, 7, 8, PAT_PAPER, null);
          hLine(lx0 + 1, lx0 + 3, ly0, C_INK);
          px(lx0 + 1, ly0 + 1, C_INK); px(lx0 + 3, ly0 + 1, C_INK);
          fillRect(lx0, ly0 + 2, 5, 4, C_INK);
          px(lx0 + 2, ly0 + 3, C_PAPER);
        }
        // Single tiny power LED pixel on lower bezel
        fillRect(ux + uw - 8, uy + uh - 3, 2, 2, playing ? C_GRN : C_DIM);

        // 13. Articulated Pixel Task Lamp (angled left over CRT)
        bLine(166, dy, 162, dy - 18, C_INK);
        bLine(162, dy - 18, 155, dy - 29, C_INK);
        fillRect(150, dy - 31, 9, 4, C_INK);
        fillRect(152, dy - 27, 3, 2, C_AMB);

        // 14. Pixel Mechanical Keyboard + Mouse + Coffee Mug (animated rising steam!)
        patRect(ux + 22, dy - 4, 54, 4, PAT_PAPER, C_INK);
        for (let kx = ux + 25; kx < ux + 73; kx += 3) px(kx, dy - 2, C_INK);
        patRect(ux + 84, dy - 3, 8, 3, PAT_INK, C_INK);
        const mx = 304, my = dy - 10;
        patRect(mx, my, 9, 10, PAT_PAPER, C_INK);
        vLine(mx + 10, my + 2, my + 7, C_INK);
        px(mx + 9, my + 2, C_INK); px(mx + 9, my + 7, C_INK);
        const stShift = ((tickCount >> 2) % 3) - 1;
        px(mx + 3 + stShift, my - 3, C_INK);
        px(mx + 2 - stShift, my - 6, C_INK);
        px(mx + 6 - stShift, my - 4, C_INK);
        px(mx + 7 + stShift, my - 8, C_INK);

        // 15. Open-Frame 3D Printer (right of desk) — animated extruder + blinking red/amber hot-end!
        const prx = 340, pry = 78, prw = 42, prh = 36;
        const prSc = hoverId === 'printer' ? C_SPOT : C_INK;
        patRect(prx, pry, prw, 3, PAT_INK, prSc);
        patRect(prx, pry + prh - 5, prw, 5, PAT_CHECK_50, prSc);
        vLine(prx + 2, pry + 3, pry + prh - 5, prSc);
        vLine(prx + prw - 3, pry + 3, pry + prh - 5, prSc);
        // Moving extruder carriage
        const headX = prx + 12 + Math.round(((Math.sin(tickCount * 0.06) * 0.5 + 0.5) * 18));
        hLine(prx + 3, prx + prw - 4, pry + 17, prSc);
        patRect(headX - 3, pry + 14, 7, 7, PAT_PAPER, prSc);
        fillRect(headX - 1, pry + 21, 3, 2, b1 ? C_RED : C_AMB);
        // Heated bed line (subtle dot/ink; tiny hot-end nozzle stays red/amber)
        hLine(prx + 7, prx + prw - 8, pry + prh - 6, C_INK);
        patRect(prx + 16, pry + prh - 12, 9, 6, PAT_PAPER, prSc);

        // 16. Iconic Pixel Eames-Style Swivel Chair (center foreground)
        const chx = 232;
        const chSc = hoverId === 'chair' ? C_SPOT : C_INK;
        patRect(chx - 16, 128, 32, 24, PAT_PAPER, chSc);
        // Tufted back cushion lines
        hLine(chx - 10, chx + 10, 134, C_INK);
        hLine(chx - 11, chx + 11, 141, C_INK);
        vLine(chx, 131, 149, C_INK);
        // Seat cushion
        patRect(chx - 19, 152, 38, 7, PAT_DARK_75, chSc);
        // Armrests
        vLine(chx - 17, 142, 153, chSc);
        vLine(chx + 17, 142, 153, chSc);
        // Pneumatic pole + 5-star rolling caster base
        vLine(chx, 159, 178, chSc);
        vLine(chx + 1, 159, 178, chSc);
        bLine(chx, 175, chx - 16, 183, chSc);
        bLine(chx, 175, chx + 16, 183, chSc);
        bLine(chx, 175, chx - 7, 186, chSc);
        bLine(chx, 175, chx + 7, 186, chSc);
        [[-16,184],[16,184],[-7,187],[7,187]].forEach(function (w) {
          fillRect(chx + w[0] - 1, w[1], 3, 2, chSc);
        });

        // 16b. Sleeping blue-brindle Frenchie (Oliver) — 28x20 rear-view silhouette (big head, tall rounded bat ears, zero face)
        // Referenced from Wikimedia Commons photos: Brindle_French_Bulldog.jpg & A_French_Bulldog.jpg
        const ox = 296, oy = 170;
        const oSc = hoverId === 'oliverRug' ? C_SPOT : C_INK;
        // Soft hatch cast shadow directly beneath resting loaf
        patRect(ox + 2, oy + 17, 21, 2, PAT_DIAG_HATCH, null);
        // k=coat ink, s=silhouette contour (snaps to spot on hover), w=back-of-ear crease/neck fold/brindle flecks
        const frenchieRows = [
          '.........sss.......sss......',
          '........skkks.....skkks.....',
          '.......skkkkks...skkkkks....',
          '.......skkwkks...skkwkks....',
          '.......skkkkks...skkkkks....',
          '.......skkwkkssssskkwkks....',
          '........skkkkkkkkkkkkks.....',
          '........skkkkkkkkkkkkks.....',
          '.......skkkkkkwkkkkkkkks....',
          '.......skkkkkkkkkkkkkkks....',
          '...sss..skkkwkkkkkkwkks.....',
          '..skkkssskkkkkkkkkkkkks.....',
          '.skkkkkksskkwwwwwwwwkss.....',
          'skkwkkkkskkkkkkkkkkkkkks....',
          'skkkkkkkskkkkkkkkkkkkkks....',
          'skkkkkwkskkkkwkkkkwkkkks....',
          '.skkkkkkskkkkkkkkkkkkkks....',
          '.skkkkkksskkkkkkkkkkkks.....',
          '..ssssssssssssssssssss......',
          '............................'
        ];
        for (let r = 0; r < frenchieRows.length; r++) {
          const row = frenchieRows[r];
          for (let c = 0; c < row.length; c++) {
            const ch = row[c];
            if (ch === '.') continue;
            const col = ch === 'k' ? C_INK
              : ch === 's' ? oSc
              : C_PAPER;
            px(ox + c, oy + r, col);
          }
        }
        // Animated floating pixel Zzz drifting up from his bat ears
        const zPhase = (tickCount >> 2) % 3;
        const zx = ox + 23 + zPhase * 2;
        const zy = oy - 2 - zPhase * 2;
        hLine(zx, zx + 3, zy, oSc);
        bLine(zx + 3, zy, zx, zy + 3, oSc);
        hLine(zx, zx + 3, zy + 3, oSc);
        if (zPhase >= 1) {
          hLine(zx + 6, zx + 8, zy - 4, oSc);
          px(zx + 7, zy - 3, oSc);
          hLine(zx + 6, zx + 8, zy - 2, oSc);
        }

        // 17. Crisp custom 5x7 pixel-bitmap CAMPOS.WORKS stamp in bottom-left margin
        patRect(10, H - 16, 102, 13, PAT_PAPER, null);
        if (STAMP_MODES[stampIdx] === 'riso') {
          drawRisoBitmapText('CAMPOS.WORKS', 14, H - 14);
        } else {
          drawBitmapText('CAMPOS.WORKS', 14, H - 14, C_STAMP);
        }
      }

      function hexToRgb(hex) {
        const clean = hex.replace('#', '').trim();
        const num = parseInt(clean, 16);
        return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
      }

      function getStampRgb(inkRgb) {
        const mode = STAMP_MODES[stampIdx];
        const dark = isDarkGround();
        if (isLegacy()) return [196, 69, 77];
        if (mode === 'riso') return [201, 48, 28];
        if (mode === 'white') return [255, 255, 255];
        if (mode === 'pine') return dark ? [127, 168, 130] : [35, 71, 43];
        if (mode === 'blue') return dark ? [90, 140, 255] : [0, 56, 255];
        if (mode === 'vermilion') return dark ? [232, 92, 66] : [201, 48, 28];
        return inkRgb;
      }

      function flush() {
        const dark = isDarkGround();
        const legacy = isLegacy();
        const bgRgb = legacy ? [12, 11, 10] : dark ? [25, 44, 92] : [236, 234, 226];
        const inkRgb = legacy ? [221, 211, 194] : dark ? [235, 231, 218] : [20, 43, 111];
        const spotRgb = legacy ? [196, 69, 77] : dark ? [221, 230, 168] : [201, 48, 28];
        const stampRgb = getStampRgb(inkRgb);
        const stampBlueRgb = legacy ? [116, 150, 186] : inkRgb;
        const stampMixRgb = legacy ? [212, 168, 87] : dark ? [246, 242, 236] : [36, 18, 54];
        const glassRgb = legacy ? [18, 28, 44]
          : currentTheme === 'mono-lapis' ? [14, 24, 52]
          : currentTheme === 'mono-acg' ? [26, 30, 17]
          : currentTheme === 'mono-pine' ? [14, 27, 19]
          : [20, 22, 24];
        const grnRgb = legacy ? [140, 158, 94] : [34, 184, 98];
        const ambRgb = legacy ? [212, 168, 87] : [229, 154, 36];
        const redRgb = legacy ? [196, 69, 77] : [201, 48, 28];
        const palMap = ledsMinimal
          ? [
              bgRgb,            // C_PAPER
              inkRgb,           // C_INK
              spotRgb,          // C_SPOT
              glassRgb,         // C_GLASS (night window sky only)
              grnRgb,           // C_GRN (power/server LEDs)
              ambRgb,           // C_AMB (lamp filaments, printer & legacy gold tunnel)
              redRgb,           // C_RED (3D printer nozzle)
              [53, 66, 57],     // C_DIM (LED off state)
              [224, 228, 224],  // C_LITE (night stars)
              stampRgb,         // C_STAMP (independent stamp chop / vermilion pass)
              stampBlueRgb,     // C_STAMP_B (offset cobalt blue pass)
              stampMixRgb       // C_STAMP_MIX (true overprint overlap)
            ]
          : [
              bgRgb,            // Pure 2-color + 1 spot mode
              inkRgb,
              spotRgb,
              inkRgb,
              spotRgb,
              spotRgb,
              spotRgb,
              bgRgb,
              bgRgb,
              stampRgb,
              stampBlueRgb,
              stampMixRgb
            ];
        const d = imgData.data;
        for (let i = 0; i < buf.length; i++) {
          const c = palMap[buf[i]] || palMap[0];
          const o = i * 4;
          d[o] = c[0];
          d[o + 1] = c[1];
          d[o + 2] = c[2];
          d[o + 3] = 255;
        }
        ctx.putImageData(imgData, 0, 0);
      }


  function render() {
    buildScene();
    flush();
  }

  function onMouseMove(e) {
    var r = canvas.getBoundingClientRect();
    var lx = ((e.clientX - r.left) / Math.max(1, r.width)) * W;
    var ly = ((e.clientY - r.top) / Math.max(1, r.height)) * H;
    var hit = null;
    for (var i = HOTSPOTS.length - 1; i >= 0; i--) {
      var h = HOTSPOTS[i];
      if (lx >= h.x && lx <= h.x + h.w && ly >= h.y && ly <= h.y + h.h) {
        hit = h;
        break;
      }
    }
    hoverId = hit ? hit.id : null;
    canvas.style.cursor = hit ? 'pointer' : 'default';
    if (roomHintEl) {
      roomHintEl.textContent = hoverId && HOTSPOT_HINTS[hoverId] ? HOTSPOT_HINTS[hoverId] : '';
    }
    render();
  }

  function onMouseLeave() {
    hoverId = null;
    canvas.style.cursor = 'default';
    if (roomHintEl) roomHintEl.textContent = '';
    render();
  }

  function onClick() {
    if (hoverId === 'lamp') {
      toggleLights();
    } else if (hoverId === 'ultrawide' || hoverId === 'hifi') {
      if (typeof window.__mpTogglePlay === 'function') window.__mpTogglePlay();
    } else if (hoverId === 'speakers' || hoverId === 'speakersR') {
      if (typeof window.__mpNextTrack === 'function') window.__mpNextTrack();
    } else if (hoverId === 'books') {
      if (typeof window.__openInfluences === 'function') window.__openInfluences();
      else window.location.href = '/influences';
    } else if (hoverId === 'art') {
      window.location.href = '/about';
    } else if (hoverId === 'crt') {
      window.location.href = '/projects';
    } else if (hoverId === 'oliverRug') {
      var orBtn = document.getElementById('or-toggle');
      if (orBtn) orBtn.click();
    }
  }

  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mouseleave', onMouseLeave);
  canvas.addEventListener('click', onClick);

  var frame = 0;
  var iv = null;

  var isDocHidden = !!document.hidden;
  var isInView = true;
  var isWinFocused = typeof document.hasFocus === 'function' ? document.hasFocus() : true;
  var viewObserver = null;

  function shouldRunLoop() {
    if (isCompact || reducedMotion) return false;
    if (isDocHidden || !isInView) return false;
    if (!isWinFocused && !playing) return false;
    return true;
  }

  function syncLoopState() {
    if (shouldRunLoop()) {
      if (!rafId) {
        lastFrameTs = 0;
        lastDrawTs = 0;
        rafId = requestAnimationFrame(loop);
      }
    } else if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  }

  function onVisibilityChange() {
    isDocHidden = !!document.hidden;
    syncLoopState();
  }
  function onWindowFocus() {
    isWinFocused = true;
    syncLoopState();
  }
  function onWindowBlur() {
    isWinFocused = false;
    syncLoopState();
  }

  function loop(ts) {
    if (!shouldRunLoop()) {
      rafId = null;
      return;
    }
    rafId = requestAnimationFrame(loop);
    if (!lastFrameTs) {
      lastFrameTs = ts;
      lastDrawTs = ts;
    }
    var rawDtMs = ts - lastFrameTs;
    lastFrameTs = ts;
    var dt = Math.min(2.0, Math.max(0.5, rawDtMs / 16.667));

    var audioEl = document.getElementById('music-player-audio');
    var nowPlaying = !!(audioEl && !audioEl.paused && !audioEl.ended && audioEl.currentTime > 0);
    if (nowPlaying !== playing) syncAudioCaption({ playing: nowPlaying, track: window.__mpCurrentTrack });
    playing = nowPlaying;

    // Save battery when paused: redraw at ~4fps while visible & idle, full 60fps while music plays
    if (!playing && (ts - lastDrawTs) < 250) return;
    lastDrawTs = ts;

    var analyser = window.__musicPlayerAnalyser;
    var prof = (window.__mpCurrentTrack && window.__mpCurrentTrack.profile) || {
      hitThresh: 0.04, bendAmp: 1.2, steerSens: 1.5
    };

    if (playing && analyser) {
      hasLiveFft = true;
      var len = analyser.frequencyBinCount;
      if (!freqBuf || freqBuf.length !== len) freqBuf = new Uint8Array(len);
      if (!waveBuf || waveBuf.length !== len) waveBuf = new Uint8Array(len);
      analyser.getByteFrequencyData(freqBuf);
      analyser.getByteTimeDomainData(waveBuf);

      // True RMS loudness from time-domain waveform
      var rmsSq = 0;
      for (var w = 0; w < len; w++) {
        var ws = (waveBuf[w] - 128) / 128;
        rmsSq += ws * ws;
      }
      var rms = Math.sqrt(rmsSq / Math.max(1, len));
      sRms = sRms * 0.75 + rms * 0.25;
      var loudness = Math.min(1, sRms * 3.0);
      var isSilent = sRms < 0.02;

      var subEnd = Math.max(1, Math.floor(len * 0.06));
      var bassEnd = Math.max(subEnd, Math.floor(len * 0.15));
      var midEnd = Math.max(bassEnd + 1, Math.floor(len * 0.55));
      var vocStart = Math.floor(len * 0.10);
      var vocEnd = Math.max(vocStart + 1, Math.floor(len * 0.40));
      var sub = 0, bass = 0, mid = 0, high = 0, vocal = 0, total = 0;
      for (var i = 0; i < len; i++) {
        var v = freqBuf[i] / 255;
        total += v;
        if (i < subEnd) sub += v;
        if (i < bassEnd) bass += v;
        else if (i < midEnd) mid += v;
        else high += v;
        if (i >= vocStart && i < vocEnd) vocal += v;
      }
      sub /= subEnd;
      bass /= bassEnd;
      mid /= Math.max(1, midEnd - bassEnd);
      high /= Math.max(1, len - midEnd);
      vocal /= Math.max(1, vocEnd - vocStart);
      total /= Math.max(1, len);

      sSub = sSub * 0.6 + sub * 0.4;
      sBass = sBass * 0.65 + bass * 0.35;
      sMid = sMid * 0.68 + mid * 0.32;
      sHigh = sHigh * 0.72 + high * 0.28;
      sVocal = sVocal * 0.8 + vocal * 0.2;
      sTotal = sTotal * 0.72 + total * 0.28;
      sLoud = loudness;

      var hit = Math.max(0, sBass - prevBass);
      prevBass = sBass;
      highHit = Math.max(0, sHigh - prevHigh);
      prevHigh = sHigh;
      var vocalDelta = vocal - prevVocal;
      prevVocal = sVocal;
      wavePhase = (wavePhase + (0.14 + loudness * 0.22) * dt) % 1;

      var hitThresh = prof.hitThresh || 0.04;
      var shared = window.__musicVisState;
      if (shared && (performance.now() - shared.ts) < 120) {
        // Lock 1:1 to live side PLAYER choreography when panel is open
        hallZ = shared.hallZ;
        visTime = shared.visTime;
        bendX1 = shared.bendX1 * 0.72;
        bendY1 = shared.bendY1 * 0.58;
        bendX2 = shared.bendX2 * 0.64;
        bendY2 = shared.bendY2 * 0.48;
        chaseX = shared.chaseX;
        chaseY = shared.chaseY;
        flashEnergy = shared.flashEnergy;
        sLoud = shared.loudness;
        if (shared.hit > hitThresh || shared.flashEnergy > 0.42 || hit > hitThresh * 1.2 || sBass > 0.58) {
          kickHold = 5;
        } else if (kickHold > 0) {
          kickHold--;
        }
        liveKick = kickHold > 0;
      } else {
        if (hit > hitThresh * 1.2 || sBass > 0.58) {
          kickHold = 5;
          flashEnergy = Math.min(1, flashEnergy + hit * 4.2);
          bendAngle1 += (Math.random() - 0.5) * 1.5;
          bendAngle2 += (Math.random() - 0.5) * 1.2;
        } else if (kickHold > 0) {
          kickHold--;
        }
        liveKick = kickHold > 0;
        flashEnergy *= Math.pow(0.88, dt);

        if (vocalDelta > 0.03) {
          bendAngle1 += vocalDelta * 3.4;
          bendAngle2 -= vocalDelta * 2.6;
        }

        if (hit > Math.max(hitThresh * 1.4, 0.05) && reverseTimer <= 0 && Math.random() < 0.08) {
          reverseTimer = 24 + Math.floor(Math.random() * 24);
        }
        if (reverseTimer > 0) reverseTimer--;
        var forwardDir = reverseTimer > 0 ? -0.55 : 1;

        var fwdSpeed = isSilent ? 0.004 : (0.0085 + loudness * 0.044 + hit * 0.24);
        visTime += (isSilent ? 0.008 : (0.0135 + loudness * 0.02)) * dt;
        hallZ = ((hallZ + fwdSpeed * forwardDir * dt) % 1 + 1) % 1;

        steerAngle += (0.003 + sMid * 0.008) * dt;
        var txChase = Math.cos(steerAngle) * (0.12 + sMid * 0.35);
        var tyChase = Math.sin(steerAngle) * (0.10 + sHigh * 0.25);
        chaseX += (txChase - chaseX) * Math.min(1, 0.04 * dt);
        chaseY += (tyChase - chaseY) * Math.min(1, 0.04 * dt);

        var bendDrive = isSilent ? 0.004 : (0.0045 + sVocal * 0.017 + loudness * 0.009);
        bendAngle1 += bendDrive * dt;
        bendAngle2 -= (bendDrive * 0.7 + Math.sin(visTime * 0.15) * 0.0025) * dt;
        var amp = Math.min(1.5, (0.45 + loudness * 0.95) * (prof.bendAmp || 1.2));
        var tx1 = Math.cos(bendAngle1) * amp * 0.7;
        var ty1 = Math.sin(bendAngle1) * amp * 0.55;
        var tx2 = Math.cos(bendAngle2) * amp * 0.62;
        var ty2 = Math.sin(bendAngle2) * amp * 0.45;
        var chaseB1 = Math.min(1, 0.045 * dt);
        var chaseB2 = Math.min(1, 0.035 * dt);
        bendX1 += (tx1 - bendX1) * chaseB1;
        bendY1 += (ty1 - bendY1) * chaseB1;
        bendX2 += (tx2 - bendX2) * chaseB2;
        bendY2 += (ty2 - bendY2) * chaseB2;
      }
    } else if (playing) {
      hasLiveFft = false;
      liveKick = false;
      flashEnergy *= Math.pow(0.88, dt);
      visTime += 0.016 * dt;
      hallZ = (hallZ + 0.006 * dt) % 1;
      bendAngle1 += 0.008 * dt;
      bendAngle2 -= 0.006 * dt;
      bendX1 += (Math.cos(bendAngle1) * 0.55 - bendX1) * 0.04;
      bendY1 += (Math.sin(bendAngle1) * 0.42 - bendY1) * 0.04;
      bendX2 += (Math.cos(bendAngle2) * 0.45 - bendX2) * 0.03;
      bendY2 += (Math.sin(bendAngle2) * 0.34 - bendY2) * 0.03;
    } else {
      hasLiveFft = false;
      liveKick = false;
      kickHold = 0;
      reverseTimer = 0;
      flashEnergy = 0;
      sSub = 0;
      highHit = 0;
      chaseX *= 0.9;
      chaseY *= 0.9;
      visTime += 0.012;
      hallZ = (hallZ + 0.0018) % 1;
      bendAngle1 += 0.004;
      bendAngle2 -= 0.003;
      bendX1 += (Math.cos(bendAngle1) * 0.16 - bendX1) * 0.025;
      bendY1 += (Math.sin(bendAngle1) * 0.12 - bendY1) * 0.025;
      bendX2 += (Math.cos(bendAngle2) * 0.14 - bendX2) * 0.02;
      bendY2 += (Math.sin(bendAngle2) * 0.1 - bendY2) * 0.02;
    }

    // Calm desk furniture (printer/steam/Zzz/LEDs) at ~220ms
    furnitureAccum += rawDtMs;
    if (furnitureAccum >= 220) {
      furnitureAccum = furnitureAccum % 220;
      tickCount++;
    }
    render();
  }

  syncAudioCaption(null);
  syncLightsLabel();
  if (!isCompact) {
    render();
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onWindowFocus);
    window.addEventListener('blur', onWindowBlur);
    if (typeof IntersectionObserver === 'function') {
      viewObserver = new IntersectionObserver(function (entries) {
        if (!entries || !entries.length) return;
        isInView = !!entries[0].isIntersecting;
        syncLoopState();
      }, { threshold: 0.01 });
      viewObserver.observe(canvas);
    }
    syncLoopState();
  }

  window.__deskSceneCleanup = function () {
    if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
    if (viewObserver) { viewObserver.disconnect(); viewObserver = null; }
    document.removeEventListener('visibilitychange', onVisibilityChange);
    window.removeEventListener('focus', onWindowFocus);
    window.removeEventListener('blur', onWindowBlur);
    canvas.removeEventListener('mousemove', onMouseMove);
    canvas.removeEventListener('mouseleave', onMouseLeave);
    canvas.removeEventListener('click', onClick);
    if (playBtn) playBtn.removeEventListener('click', onPlayClick);
    if (nextBtn) nextBtn.removeEventListener('click', onNextClick);
    if (lightsBtn) lightsBtn.removeEventListener('click', toggleLights);
    if (scrubEl) {
      scrubEl.removeEventListener('pointerdown', onScrubDown);
      scrubEl.removeEventListener('pointermove', onScrubMove);
      scrubEl.removeEventListener('pointerup', onScrubUp);
      scrubEl.removeEventListener('pointercancel', onScrubUp);
      scrubEl.removeEventListener('keydown', onScrubKey);
    }
    if (boundAudioEl) {
      boundAudioEl.removeEventListener('timeupdate', onAudioProgressEvent);
      boundAudioEl.removeEventListener('loadedmetadata', onAudioProgressEvent);
      boundAudioEl.removeEventListener('durationchange', onAudioProgressEvent);
      boundAudioEl.removeEventListener('seeked', onAudioProgressEvent);
      boundAudioEl.removeEventListener('play', onAudioProgressEvent);
      boundAudioEl.removeEventListener('pause', onAudioProgressEvent);
      boundAudioEl.removeEventListener('ended', onAudioProgressEvent);
    }
    window.removeEventListener('campos-music-state', onMusicState);
  };
})();
