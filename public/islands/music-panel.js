// Music Panel island — custom side panel player with WMP-style visualizer
// Replaces Webamp with full UI control: visualizer, controls, playlist, weather
(function () {
  'use strict';
  // Don't re-init on client-side navigation
  if (window.__musicPanelInit) return;
  if (window.__musicPanelCleanup) window.__musicPanelCleanup();
  window.__musicPanelInit = true;

  // ── Playlist ──────────────────────────────────────────────
  // profile: hitThresh (bass transient sensitivity), bendAmp (how hard turns are),
  //          steerSens (mid freq steering force), flipThresh (hit accumulation to flip),
  //          smoothing (analyser time constant — lower = snappier response)
  // midSnap: amplifies mid-frequency transient (delta) response — what makes snares/attacks snap

  // Default profile for tracks without custom tuning
  var DEFAULT_PROFILE = {
    hitThresh: 0.04,
    bendAmp: 1.3,
    steerSens: 1.8,
    midSnap: 2.5,
    flipThresh: 0.55,
    smoothing: 0.65
  };

  var PLAYLIST = [];
  var activeProfile = DEFAULT_PROFILE;
  var playlistReady = false;
  // Music is opt-in only — no autoplay, no gesture hijacking.
  // User clicks play button or hifi desk scene object to start.

  // Fetch playlist at runtime — callbacks fire after DOM is built
  function onPlaylistLoaded(data) {
    PLAYLIST = data;
    for (var i = 0; i < PLAYLIST.length; i++) {
      if (!PLAYLIST[i].profile) PLAYLIST[i].profile = DEFAULT_PROFILE;
    }
    activeProfile = PLAYLIST[0] ? PLAYLIST[0].profile : DEFAULT_PROFILE;
    playlistReady = true;
    // Initialize shuffle order if shuffle is on by default
    if (isShuffled && PLAYLIST.length > 0) {
      shuffleOrder = shuffle(PLAYLIST);
      // Always start with track 0, then shuffle the rest
      var sekitoIdx = shuffleOrder.indexOf(0);
      if (sekitoIdx > 0) {
        shuffleOrder.splice(sekitoIdx, 1);
        shuffleOrder.unshift(0);
      }
    }
    // Re-render playlist UI
    if (typeof buildPlaylist === 'function') buildPlaylist();
    // Pre-load first track so it's ready when autoplay or manual play fires
    var audioHasSrc = audio.src && audio.src !== '' && audio.src !== window.location.href;
    if (!audioHasSrc && PLAYLIST.length > 0) {
      // Always start on track 0 — the opening track is intentional
      loadTrack(0);
    }
    // Playlist loaded — reconnect if audio is already playing (View Transition)
    var audioHasSrc = audio.src && audio.src !== '' && audio.src !== window.location.href;
    if (audioHasSrc) {
      var curSrc = audio.src;
      var matchedPlaylistIdx = 0;
      for (var ri = 0; ri < PLAYLIST.length; ri++) {
        if (curSrc.indexOf(PLAYLIST[ri].url) !== -1) { matchedPlaylistIdx = ri; break; }
      }
      // When shuffle is on, find the shuffle position for this track
      if (isShuffled && shuffleOrder) {
        for (var si = 0; si < shuffleOrder.length; si++) {
          if (shuffleOrder[si] === matchedPlaylistIdx) { currentIndex = si; break; }
        }
      } else {
        currentIndex = matchedPlaylistIdx;
      }
      isPlaying = !audio.paused;
      hasPlayedOnce = isPlaying;
      var reconnTrack = PLAYLIST[getPlayIndex(currentIndex)];
      if (reconnTrack) updateNowPlaying(reconnTrack);
      updatePlaylistHighlight();
      updatePlayBtn();
      if (isPlaying) showBanner(true);
      initAudioContext();
      if (panelOpen) startVisualizer();
    }
  }

  // Fetch from static JSON (source of truth), fall back to API, then hardcoded
  fetch('/playlist.json')
    .then(function(r) { if (!r.ok) throw new Error(); return r.json(); })
    .then(onPlaylistLoaded)
    .catch(function() {
      // Static file failed — try API
      return fetch('/api/playlist')
        .then(function(r) { return r.json(); })
        .then(onPlaylistLoaded);
    })
    .catch(function() {
      // Both failed — hardcoded fallback
      onPlaylistLoaded([
        { artist: 'Shigeo Sekito', title: 'the word II', url: '/audio/the-word-ii.mp3',
          profile: { hitThresh: 0.08, bendAmp: 1.0, steerSens: 1.0, midSnap: 1.0, flipThresh: 0.5, smoothing: 0.8 } },
        { artist: 'Aphex Twin', title: 'Avril 14th', url: '/audio/avril-14th.mp3',
          profile: { hitThresh: 0.02, bendAmp: 1.8, steerSens: 2.5, midSnap: 4.0, flipThresh: 0.6, smoothing: 0.55 } },
        { artist: 'Brent Faiyaz', title: 'white noise.', url: '/audio/white-noise.mp3',
          profile: { hitThresh: 0.03, bendAmp: 1.4, steerSens: 2.0, midSnap: 3.5, flipThresh: 0.6, smoothing: 0.6 } },
        { artist: 'Piero Piccioni', title: 'Easy Lovers', url: '/audio/easy-lovers.mp3',
          profile: { hitThresh: 0.05, bendAmp: 1.2, steerSens: 1.5, midSnap: 2.5, flipThresh: 0.55, smoothing: 0.7 } },
        { artist: 'Maison Music', title: "l'histoire de ta vie", url: '/audio/lhistoire-de-ta-vie.mp3',
          profile: { hitThresh: 0.03, bendAmp: 1.6, steerSens: 2.2, midSnap: 3.0, flipThresh: 0.6, smoothing: 0.6 } },
      ]);
    });

  // ── State (restore from localStorage if available) ────────
  var saved = null;
  try { saved = JSON.parse(localStorage.getItem('mp_state')); } catch(e) {}
  var currentIndex = saved ? saved.idx : 0;
  var isPlaying = false;
  var isShuffled = true; // shuffle on by default
  var repeatMode = 1; // 0=off, 1=all, 2=one — default: loop playlist
  var shuffleOrder = null;
  var volume = saved ? (saved.vol != null ? saved.vol : 0.7) : 0.7;

  function saveState() {
    try {
      localStorage.setItem('mp_state', JSON.stringify({
        idx: currentIndex,
        vol: volume,
        time: audio.currentTime || 0
      }));
    } catch(e) {}
  }
  var audioCtx = null;
  var analyser = null;
  var sourceNode = null;
  var panelOpen = false;
  var startOpen = panelOpen;
  var peaks = [];
  var peakDecay = [];
  var animId = null;

  // ── Audio element (reuse persistent element from HTML) ────
  var audio = document.getElementById('music-player-audio') || document.createElement('audio');
  if (!audio.id) {
    audio.id = 'music-player-audio';
    audio.preload = 'none';
    document.body.appendChild(audio);
  }
  audio.volume = volume;

  // ── Helpers ───────────────────────────────────────────────
  function shuffle(arr) {
    var a = [];
    for (var i = 0; i < arr.length; i++) a.push(i);
    for (var i = a.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = a[i]; a[i] = a[j]; a[j] = tmp;
    }
    return a;
  }

  function getPlayIndex(i) {
    if (isShuffled && shuffleOrder) return shuffleOrder[i];
    return i;
  }

  function formatTime(s) {
    if (isNaN(s) || !isFinite(s)) return '0:00';
    var m = Math.floor(s / 60);
    var sec = Math.floor(s % 60);
    return m + ':' + (sec < 10 ? '0' : '') + sec;
  }

  // ── Audio engine ──────────────────────────────────────────
  function initAudioContext() {
    // Reuse audio context across View Transitions — createMediaElementSource can only be called once
    if (window.__musicAudioCtx) {
      audioCtx = window.__musicAudioCtx;
      analyser = window.__musicAnalyser;
      sourceNode = window.__musicSourceNode;
      try { analyser.connect(audioCtx.destination); } catch(e) {}
      window.__musicPlayerAnalyser = analyser;
      return;
    }
    if (audioCtx) return;
    audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = audioCtx.createAnalyser();
    analyser.fftSize = 128;
    analyser.smoothingTimeConstant = 0.8;
    try {
      sourceNode = audioCtx.createMediaElementSource(audio);
    } catch (e) {
      // Already created — reuse existing sourceNode
    }
    // Always ensure the full chain: source → analyser → speakers
    try { sourceNode.connect(analyser); } catch(e) {}
    try { analyser.connect(audioCtx.destination); } catch(e) {}
    // Persist across View Transitions
    window.__musicAudioCtx = audioCtx;
    window.__musicAnalyser = analyser;
    window.__musicSourceNode = sourceNode;
    window.__musicPlayerAnalyser = analyser;
  }

  function loadTrack(index) {
    var pi = getPlayIndex(index);
    var track = PLAYLIST[pi];
    if (!track) return;
    currentIndex = index;
    audio.src = track.url;
    // Apply song-specific visualizer profile and reset analyser for fresh data
    if (track.profile) {
      activeProfile = track.profile;
      if (analyser) {
        analyser.smoothingTimeConstant = track.profile.smoothing;
        // Flush stale frequency data from previous track
        var flush = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(flush);
      }
    }
    // Restart visualizer loop to sync with new source
    stopVisualizer();
    updateNowPlaying(track);
    updatePlaylistHighlight();
    updateProgressDisplay();
    saveState();
  }

  function playTrack() {
    initAudioContext();
    if (audioCtx.state === 'suspended') audioCtx.resume();
    // Ensure audio routing is intact: source → analyser → speakers
    try { analyser.connect(audioCtx.destination); } catch(e) {}
    audio.volume = volume > 0 ? volume : 0.7;
    audio.muted = false;
    audio.play().then(function () {
      isPlaying = true;
      updatePlayBtn();
      showBanner(true);
      startVisualizer();
      // Re-show now-playing info on resume (not just on track load)
      var track = PLAYLIST[getPlayIndex(currentIndex)];
      if (track) updateNowPlaying(track);
      if (audioCtx.state === 'suspended') audioCtx.resume();
    }).catch(function () {});
  }

  function pauseTrack() {
    audio.pause();
    isPlaying = false;
    updatePlayBtn();
  }

  function togglePlay() {
    if (PLAYLIST.length === 0) return;
    // User explicitly pressed play
    if (isPlaying) {
      pauseTrack();
    } else {
      if (!audio.src || audio.src === window.location.href) loadTrack(currentIndex);
      playTrack();
    }
  }

  function nextTrack() {
    if (PLAYLIST.length === 0) return;
    var next = currentIndex + 1;
    if (next >= PLAYLIST.length) {
      if (repeatMode >= 1) next = 0;
      else { pauseTrack(); return; }
    }
    loadTrack(next);
    if (isPlaying) playTrack();
  }

  function prevTrack() {
    if (PLAYLIST.length === 0) return;
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      return;
    }
    var prev = currentIndex - 1;
    if (prev < 0) prev = PLAYLIST.length - 1;
    loadTrack(prev);
    if (isPlaying) playTrack();
  }

  window.__mpTogglePlay = togglePlay;
  window.__mpNextTrack = nextTrack;

  function toggleShuffle() {
    isShuffled = !isShuffled;
    if (isShuffled) {
      shuffleOrder = shuffle(PLAYLIST);
    } else {
      shuffleOrder = null;
    }
    shuffleBtn.style.color = isShuffled ? 'var(--alive)' : 'var(--white-30)';
  }

  function cycleRepeat() {
    repeatMode = (repeatMode + 1) % 3;
    if (repeatMode === 0) {
      repeatBtn.textContent = '\u27F3';
      repeatBtn.style.color = 'var(--white-30)';
    } else if (repeatMode === 1) {
      repeatBtn.textContent = '\u27F3';
      repeatBtn.style.color = 'var(--alive)';
    } else {
      repeatBtn.textContent = '\u27F31';
      repeatBtn.style.color = 'var(--alive)';
    }
    audio.loop = repeatMode === 2;
  }

  // ── Inject styles ─────────────────────────────────────────
  var style = document.createElement('style');
  style.textContent = [
    '#music-panel {',
    '  position: fixed; top: 0; right: 0; bottom: 0; width: clamp(240px, 19vw, 310px);',
    '  max-width: calc(100vw - 40px); box-sizing: border-box;',
    '  background: rgba(236, 234, 226, 0.92);',
    '  border-left: 1px solid var(--glow-line);',
    '  box-shadow: inset 1px 0 0 rgba(255, 255, 255, 0.65), -10px 0 32px rgba(20, 43, 111, 0.12);',
    '  z-index: 9599; font-family: var(--mono); transform: translateX(100%);',
    '  visibility: hidden; pointer-events: none;',
    '  transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1), visibility 0s linear 0.25s;',
    '  display: flex; flex-direction: column; overflow: hidden;',
    '  backdrop-filter: blur(22px) saturate(150%);',
    '  -webkit-backdrop-filter: blur(22px) saturate(150%);',
    '}',
    '[data-theme="dark"] #music-panel {',
    '  background: rgba(25, 44, 92, 0.92);',
    '  border-left-color: rgba(235, 231, 218, 0.28);',
    '  box-shadow: inset 1px 0 0 rgba(235, 231, 218, 0.16), -12px 0 34px rgba(8, 16, 40, 0.38);',
    '}',
    '[data-theme="legacy"] #music-panel {',
    '  background: rgba(16, 15, 13, 0.93);',
    '  border-left-color: rgba(201, 169, 110, 0.32);',
    '  box-shadow: inset 1px 0 0 rgba(221, 211, 194, 0.14), -12px 0 34px rgba(8, 12, 22, 0.52);',
    '}',
    '#music-panel.open {',
    '  transform: translateX(0); visibility: visible; pointer-events: auto;',
    '  transition: transform 0.25s cubic-bezier(0.4, 0, 0.2, 1), visibility 0s linear 0s;',
    '}',
    '',
    '#mp-toggle {',
    '  position: fixed; right: 0; top: 50%; z-index: 9600;',
    '  transform: translateY(-50%); writing-mode: vertical-rl;',
    '  background: rgba(236, 234, 226, 0.92); color: var(--glow-hot); font-weight: 700;',
    '  border: 1px solid var(--glow-line); border-right: none;',
    '  box-shadow: inset 1px 0 0 rgba(255, 255, 255, 0.60), -4px 0 14px rgba(20, 43, 111, 0.10);',
    '  padding: 12px 7px; font-family: var(--mono); font-size: 0.62rem;',
    '  letter-spacing: 0.15em; text-transform: uppercase; cursor: pointer;',
    '  transition: right 0.3s cubic-bezier(0.4, 0, 0.2, 1), color 0.2s, background 0.2s;',
    '  backdrop-filter: blur(18px) saturate(150%);',
    '  -webkit-backdrop-filter: blur(18px) saturate(150%);',
    '}',
    '[data-theme="dark"] #mp-toggle {',
    '  background: rgba(25, 44, 92, 0.92); color: var(--glow-hot);',
    '  border-color: rgba(235, 231, 218, 0.28);',
    '  box-shadow: inset 1px 0 0 rgba(235, 231, 218, 0.18), -4px 0 16px rgba(8, 16, 40, 0.34);',
    '}',
    '[data-theme="legacy"] #mp-toggle {',
    '  background: rgba(16, 15, 13, 0.93); color: var(--glow-hot);',
    '  border-color: rgba(201, 169, 110, 0.32);',
    '  box-shadow: inset 1px 0 0 rgba(221, 211, 194, 0.12), -4px 0 16px rgba(8, 12, 22, 0.48);',
    '}',
    '#mp-toggle:hover { color: var(--gold-accent); background: rgba(236, 234, 226, 0.98); }',
    '[data-theme="dark"] #mp-toggle:hover { color: var(--gold-accent); background: rgba(25, 44, 92, 0.98); }',
    '[data-theme="legacy"] #mp-toggle:hover { color: var(--gold-accent); background: rgba(24, 22, 19, 0.98); }',
    '#mp-toggle.shifted { right: clamp(240px, 19vw, 310px); }',
    '#mp-toggle.glow { animation: tabGlow 2s ease-in-out infinite; }',
    '@keyframes tabGlow {',
    '  0%, 100% { border-color: var(--white-08); color: var(--white-30); }',
    '  50% { border-color: var(--gold-accent, #b8965a); color: var(--gold-accent, #b8965a); }',
    '}',
    '',
    '#mp-titlebar {',
    '  display: flex; align-items: center; justify-content: space-between;',
    '  padding: 8px 12px; border-bottom: 1px solid var(--glow-line);',
    '  flex-shrink: 0;',
    '}',
    '#mp-titlebar .title { color: var(--glow); font-size: 0.65rem; font-weight: 700; letter-spacing: 0.08em; }',
    '#mp-titlebar .close { color: var(--glow); cursor: pointer; font-size: 0.8rem; background: none; border: none; font-family: var(--mono); padding: 2px 6px; }',
    '#mp-titlebar .close:hover { color: var(--danger); }',
    '',
    '#mp-visualizer {',
    '  width: 100%; flex: 1; min-height: 0;',
    '  background: rgba(20, 43, 111, 0.07); display: block;',
    '}',
    '[data-theme="dark"] #mp-visualizer {',
    '  background: rgba(13, 24, 54, 0.35);',
    '}',
    '[data-theme="legacy"] #mp-visualizer {',
    '  background: rgba(12, 11, 10, 0.45);',
    '}',
    '',
    '#mp-info {',
    '  padding: 12px; flex-shrink: 0;',
    '  border-bottom: 1px solid var(--glow-line);',
    '}',
    '#mp-info .track-title { color: var(--glow-hot); font-size: 0.8rem; font-weight: 700; margin-bottom: 2px; }',
    '#mp-info .track-artist { color: var(--gold-accent); font-size: 0.7rem; font-weight: 600; }',
    '',
    '#mp-progress-wrap {',
    '  padding: 8px 12px 0; flex-shrink: 0;',
    '}',
    '#mp-progress {',
    '  width: 100%; height: 4px; background: var(--glow-line);',
    '  cursor: pointer; position: relative; border-radius: 2px;',
    '}',
    '#mp-progress-fill {',
    '  height: 100%; background: var(--gold-accent); border-radius: 2px;',
    '  width: 0%; transition: width 0.1s linear;',
    '}',
    '#mp-progress-thumb {',
    '  position: absolute; top: -4px; width: 12px; height: 12px;',
    '  background: var(--glow); border-radius: 50%;',
    '  transform: translateX(-50%); left: 0%;',
    '  opacity: 0; transition: opacity 0.15s;',
    '}',
    '#mp-progress:hover #mp-progress-thumb { opacity: 1; }',
    '',
    '#mp-times {',
    '  display: flex; justify-content: space-between; padding: 4px 12px 0;',
    '  font-size: 0.62rem; color: var(--white-70); flex-shrink: 0;',
    '}',
    '',
    '#mp-controls {',
    '  display: flex; align-items: center; justify-content: center;',
    '  gap: 16px; padding: 10px 12px; flex-shrink: 0;',
    '  border-bottom: 1px solid var(--glow-line);',
    '}',
    '#mp-controls button {',
    '  background: none; border: none; color: var(--glow);',
    '  font-family: var(--mono); font-size: 0.85rem; cursor: pointer;',
    '  padding: 4px 6px; transition: color 0.15s;',
    '}',
    '#mp-controls button:hover { color: var(--gold-accent); }',
    '#mp-controls .play-btn { font-size: 1.1rem; color: var(--glow-hot); }',
    '#mp-controls .play-btn:hover { color: var(--alive); }',
    '#mp-controls .play-btn.pulse-hint { animation: mp-pulse 2s ease-in-out infinite; color: var(--gold-accent); }',
    '@keyframes mp-pulse { 0%, 100% { opacity: 1; transform: scale(1); } 50% { opacity: 0.5; transform: scale(1.15); } }',
    '',
    '#mp-volume-wrap {',
    '  display: flex; align-items: center; gap: 8px;',
    '  padding: 4px 12px 10px; flex-shrink: 0;',
    '  border-bottom: 1px solid var(--glow-line);',
    '}',
    '#mp-volume-label { color: var(--white-70); font-size: 0.62rem; flex-shrink: 0; }',
    '#mp-volume {',
    '  -webkit-appearance: none; appearance: none; width: 100%; height: 3px;',
    '  background: var(--glow-line); outline: none; border-radius: 2px; cursor: pointer;',
    '}',
    '#mp-volume::-webkit-slider-thumb {',
    '  -webkit-appearance: none; width: 10px; height: 10px;',
    '  background: var(--glow); border-radius: 50%; cursor: pointer;',
    '}',
    '#mp-volume::-moz-range-thumb {',
    '  width: 10px; height: 10px; background: var(--glow);',
    '  border-radius: 50%; border: none; cursor: pointer;',
    '}',
    '',
    '#mp-playlist {',
    '  flex: 1; overflow-y: auto; padding: 8px 0;',
    '  scrollbar-width: thin; scrollbar-color: var(--white-15) transparent;',
    '}',
    '#mp-playlist::-webkit-scrollbar { width: 4px; }',
    '#mp-playlist::-webkit-scrollbar-thumb { background: var(--white-15); border-radius: 2px; }',
    '.mp-pl-item {',
    '  padding: 6px 12px; font-size: 0.66rem; color: var(--glow);',
    '  cursor: pointer; transition: background 0.15s, color 0.15s;',
    '  display: flex; align-items: center; gap: 6px; min-width: 0;',
    '}',
    '.mp-pl-item > span:last-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '.mp-pl-item:hover { background: var(--glow-dim); color: var(--glow-hot); }',
    '.mp-pl-item.active { color: var(--alive); font-weight: 700; }',
    '.mp-pl-item .marker { flex-shrink: 0; width: 10px; font-size: 0.55rem; }',
    '',
    '/* Now-playing banner (top bar) — marquee ticker */',
    '#now-playing {',
    '  position: fixed; top: 0; left: 0; right: 0; z-index: 9500;',
    '  background: #142B6F; border-bottom: 2px solid #C9301C;',
    '  padding: 6px 0; font-family: var(--mono); font-size: 0.7rem;',
    '  overflow: hidden; white-space: nowrap;',
    '  opacity: 0; transition: opacity 0.4s, left 0.3s ease, right 0.3s ease;',
    '  pointer-events: none;',
    '}',
    '[data-theme="legacy"] #now-playing {',
    '  background: #12100E; border-bottom-color: #C4454D;',
    '}',
    '@media (min-width: 1181px) {',
    '  body.has-oliver-open #now-playing { left: clamp(240px, 19vw, 310px); }',
    '  body.has-music-open #now-playing { right: clamp(240px, 19vw, 310px); }',
    '}',
    '#now-playing.visible { opacity: 1; }',
    '.np-scroll {',
    '  display: inline-block; padding-left: 100%;',
    '  animation: np-marquee 48s linear infinite;',
    '}',
    '@keyframes np-marquee {',
    '  0% { transform: translateX(0); }',
    '  100% { transform: translateX(-100%); }',
    '}',
    '.np-label { color: rgba(255, 255, 255, 0.72); text-transform: uppercase; letter-spacing: 0.1em; }',
    '.np-track { color: #FFFFFF; font-weight: 700; }',
    '.np-artist { color: rgba(255, 255, 255, 0.85); }',
    '.np-sep { color: #C9301C; }',
    '[data-theme="legacy"] .np-sep { color: #C9A96E; }',
    '.np-spacer { display: inline-block; width: 60px; }',
    '.np-weather { color: rgba(255, 255, 255, 0.78); }',
    '[data-theme="legacy"] .np-weather { color: #7496BA; }',
    '[data-theme="legacy"] #now-playing .wx-temp, [data-theme="legacy"] #now-playing .wx-desc, [data-theme="legacy"] #now-playing .wx-loc { color: #7496BA; }',
    '#sp-search { width: 100%; background: var(--white-08); border: 1px solid var(--white-15); color: var(--white-70); font-family: var(--mono); font-size: 0.65rem; padding: 5px 8px; margin-top: 6px; outline: none; }',
    '#sp-results { max-height: 160px; overflow-y: auto; margin-top: 4px; }',
    '.sp-result { padding: 5px 6px; font-size: 0.62rem; color: var(--white-60); cursor: pointer; border-bottom: 1px solid var(--white-04); }',
    '.sp-result:hover { background: var(--white-08); color: var(--white-90); }',
    '.sp-result .sp-r-title { color: var(--white-90); }',
    '.sp-result .sp-r-artist { color: rgba(184,150,90,0.6); font-size: 0.58rem; }',
    '#sp-status { font-size: 0.58rem; color: rgba(30,215,96,0.5); margin-top: 4px; min-height: 14px; }',
    '.wx-temp { color: var(--white-60); }',
    '.wx-desc { color: var(--white-30); }',
    '.wx-loc { color: rgba(184,150,90,0.4); }',
    '',
    '/* Hide separate weather widget — merged into banner */',
    '#weather-widget { display: none !important; }',
    '',
    '/* Legacy weather widget positioning (hidden) */',
    '#weather-widget-legacy {',
    '  position: fixed; top: 0; right: 16px; z-index: 9501;',
    '  padding: 6px 0; font-family: var(--mono); font-size: 0.65rem;',
    '  color: var(--white-30); display: flex; align-items: center; gap: 6px;',
    '}',
    '.wx-temp { color: var(--white-60); }',
    '.wx-desc { color: var(--white-30); }',
    '.wx-loc { color: rgba(184,150,90,0.4); }',
    '',
    '/* CRT scanlines for visualizer */',
    '#mp-vis-wrap { position: relative; flex: 1; min-height: 0; display: flex; flex-direction: column; }',
    '#mp-vis-wrap::after {',
    '  content: ""; position: absolute; top: 0; left: 0; right: 0; bottom: 0;',
    '  background: repeating-linear-gradient(0deg, transparent, transparent 1px, rgba(0,0,0,0.15) 1px, rgba(0,0,0,0.15) 2px);',
    '  pointer-events: none;',
    '}',
    '',
    '/* Mobile: full-width slide-out panel + mini-player at bottom */',
    '@media (max-width: 1180px) {',
    '  #music-panel {',
    '    width: min(85vw, 320px) !important;',
    '    max-width: calc(100vw - 40px) !important;',
    '    right: 0 !important;',
    '    left: auto !important;',
    '    backdrop-filter: blur(16px);',
    '    -webkit-backdrop-filter: blur(16px);',
    '  }',
    '  #music-panel.open { transform: translateX(0) !important; }',
    '  #mp-toggle {',
    '    padding: 14px 6px !important;',
    '    font-size: 0.55rem !important;',
    '    min-height: 44px;',
    '    touch-action: manipulation;',
    '  }',
    '  #mp-toggle.shifted { right: min(85vw, 320px, calc(100vw - 40px)) !important; }',
    '}',
    '',
    '/* Mobile mini-player */',
    '#mp-mini {',
    '  display: none;',
    '  position: fixed;',
    '  bottom: 0;',
    '  left: 0;',
    '  right: 0;',
    '  z-index: 200;',
    '  background: #142B6F;',
    '  border-top: 2px solid #C9301C;',
    '  backdrop-filter: none;',
    '  -webkit-backdrop-filter: none;',
    '}',
    '[data-theme="legacy"] #mp-mini {',
    '  background: #12100E;',
    '  border-top-color: #C4454D;',
    '}',
    '#mp-mini-inner {',
    '  display: flex;',
    '  align-items: center;',
    '  gap: 12px;',
    '  padding: 10px 14px;',
    '  padding-bottom: max(10px, env(safe-area-inset-bottom));',
    '}',
    '#mp-mini-play {',
    '  background: transparent;',
    '  border: none;',
    '  color: #FFFFFF;',
    '  font-family: var(--mono, "JetBrains Mono", monospace);',
    '  font-size: 12px;',
    '  font-weight: 700;',
    '  cursor: pointer;',
    '  padding: 6px 8px;',
    '  min-width: 44px;',
    '  min-height: 40px;',
    '  display: inline-flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  gap: 6px;',
    '  text-decoration: underline;',
    '  text-underline-offset: 4px;',
    '  text-decoration-thickness: 2px;',
    '  text-decoration-color: #C9301C;',
    '  flex-shrink: 0;',
    '}',
    '#mp-mini-play:hover, #mp-mini-play:active { color: #FF7A59; }',
    '#mp-mini-next {',
    '  background: none;',
    '  border: none;',
    '  color: #FFFFFF;',
    '  font-size: 13px;',
    '  cursor: pointer;',
    '  padding: 8px;',
    '  opacity: 0.9;',
    '  min-width: 40px;',
    '  min-height: 40px;',
    '  display: flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  flex-shrink: 0;',
    '}',
    '#mp-mini-next:hover, #mp-mini-next:active { color: #FF7A59; opacity: 1; }',
    '#mp-mini-info {',
    '  flex: 1;',
    '  min-width: 0;',
    '  display: flex;',
    '  flex-direction: column;',
    '  gap: 2px;',
    '}',
    '#mp-mini-title {',
    '  font-family: var(--mono, "JetBrains Mono", monospace);',
    '  font-size: 12px;',
    '  font-weight: 700;',
    '  color: #FFFFFF;',
    '  white-space: nowrap;',
    '  overflow: hidden;',
    '  text-overflow: ellipsis;',
    '}',
    '#mp-mini-artist {',
    '  font-family: var(--mono, "JetBrains Mono", monospace);',
    '  font-size: 10px;',
    '  color: rgba(255, 255, 255, 0.78);',
    '  white-space: nowrap;',
    '  overflow: hidden;',
    '  text-overflow: ellipsis;',
    '}',
    '#mp-mini-progress {',
    '  width: 56px;',
    '  height: 3px;',
    '  background: rgba(255, 255, 255, 0.22);',
    '  border-radius: 0;',
    '  overflow: hidden;',
    '  flex-shrink: 0;',
    '}',
    '#mp-mini-fill {',
    '  height: 100%;',
    '  background: #C9301C;',
    '  width: 0%;',
    '  transition: width 0.3s linear;',
    '}',
    '@media (max-width: 1180px) {',
    '  body.has-now-playing #mp-mini { display: block; }',
    '  body.has-now-playing { padding-bottom: 64px; }',
    '}',
  ].join('\n');
  document.head.appendChild(style);

  // ── DOM ────────────────────────────────────────────────────

  // Now-playing banner — marquee ticker
  var banner = document.createElement('div');
  banner.id = 'now-playing';
  banner.innerHTML = '<span class="np-scroll"><span class="np-label">now playing:</span> <span class="np-track">--</span><span class="np-spacer"></span><span class="np-weather"></span><span class="np-spacer"></span><span class="np-stock"></span><span class="np-spacer"></span></span>';
  document.body.appendChild(banner);
  var npWeatherEl = banner.querySelector('.np-weather');

  // Weather widget
  var weatherEl = document.createElement('div');
  weatherEl.id = 'weather-widget';
  document.body.appendChild(weatherEl);

  // Toggle button
  var toggle = document.createElement('button');
  toggle.id = 'mp-toggle';
  toggle.className = startOpen ? 'shifted' : ''; // no tab glow — play button pulses instead
  toggle.textContent = 'player';
  toggle.setAttribute('aria-label', 'Toggle music player');
  toggle.setAttribute('aria-controls', 'music-panel');
  toggle.setAttribute('aria-expanded', String(startOpen));
  document.body.appendChild(toggle);

  // Panel
  var panel = document.createElement('div');
  panel.id = 'music-panel';
  panel.setAttribute('role', 'region');
  panel.setAttribute('aria-label', 'Music player');
  panel.inert = !startOpen;
  // Desktop: panel starts open. Mobile: starts closed.
  panel.className = startOpen ? 'open' : '';
  panel.innerHTML = [
    '<div id="mp-titlebar">',
    '  <span class="title">music_player.exe</span>',
    '  <button class="close" aria-label="Close player">\u00D7</button>',
    '</div>',
    '<div id="mp-vis-wrap"><canvas id="mp-visualizer"></canvas></div>',
    '<div id="mp-info">',
    '  <div class="track-title">--</div>',
    '  <div class="track-artist">--</div>',
    '</div>',
    '<div id="mp-progress-wrap">',
    '  <div id="mp-progress">',
    '    <div id="mp-progress-fill"></div>',
    '    <div id="mp-progress-thumb"></div>',
    '  </div>',
    '</div>',
    '<div id="mp-times"><span id="mp-time-cur">0:00</span><span id="mp-time-dur">0:00</span></div>',
    '<div id="mp-controls">',
    '  <button class="shuffle-btn" title="Shuffle">\u21C4</button>',
    '  <button class="prev-btn" title="Previous">\u00AB</button>',
    '  <button class="play-btn" title="Play">\u25B6</button>',
    '  <button class="next-btn" title="Next">\u00BB</button>',
    '  <button class="repeat-btn" title="Repeat">\u27F3</button>',
    '</div>',
    '<div id="mp-volume-wrap">',
    '  <span id="mp-volume-label">vol</span>',
    '  <input type="range" id="mp-volume" min="0" max="1" step="0.01" value="0.7" />',
    '</div>',
    '<div id="mp-playlist"></div>',
  ].join('\n');
  document.body.appendChild(panel);

  // Mobile mini-player — fixed bottom bar, visible only on small screens
  var miniPlayer = document.createElement('div');
  miniPlayer.id = 'mp-mini';
  miniPlayer.innerHTML = [
    '<div id="mp-mini-inner">',
    '  <button id="mp-mini-play" type="button">play</button>',
    '  <div id="mp-mini-info">',
    '    <span id="mp-mini-title">\u2014</span>',
    '    <span id="mp-mini-artist"></span>',
    '  </div>',
    '  <div id="mp-mini-progress">',
    '    <div id="mp-mini-fill"></div>',
    '  </div>',
    '  <button id="mp-mini-next" type="button">next</button>',
    '</div>',
  ].join('\n');
  document.body.appendChild(miniPlayer);

  // ── Element refs ──────────────────────────────────────────
  var titleEl = panel.querySelector('.track-title');
  var artistEl = panel.querySelector('.track-artist');
  var progressBar = panel.querySelector('#mp-progress');
  var progressFill = panel.querySelector('#mp-progress-fill');
  var progressThumb = panel.querySelector('#mp-progress-thumb');
  var timeCur = panel.querySelector('#mp-time-cur');
  var timeDur = panel.querySelector('#mp-time-dur');
  var playBtn = panel.querySelector('.play-btn');
  var shuffleBtn = panel.querySelector('.shuffle-btn');
  shuffleBtn.style.color = isShuffled ? 'var(--alive)' : 'var(--white-30)';
  var repeatBtn = panel.querySelector('.repeat-btn');
  repeatBtn.style.color = repeatMode >= 1 ? 'var(--alive)' : 'var(--white-30)';
  var volumeSlider = panel.querySelector('#mp-volume');
  var playlistEl = panel.querySelector('#mp-playlist');
  var canvas = panel.querySelector('#mp-visualizer');
  var closeBtn = panel.querySelector('.close');
  var ctx = canvas.getContext('2d');

  // ── Panel toggle ──────────────────────────────────────────
  function setPanelOpen(nextOpen) {
    panelOpen = !!nextOpen;
    panel.classList.toggle('open', panelOpen);
    panel.inert = !panelOpen;
    toggle.setAttribute('aria-expanded', String(panelOpen));
    toggle.classList.toggle('shifted', panelOpen);
    document.body.classList.toggle('has-music-open', panelOpen);
    if (panelOpen) {
      toggle.classList.remove('glow');
      if (window.innerWidth <= 1180) {
        window.dispatchEvent(new CustomEvent('campos-drawer-open', { detail: 'music' }));
      }
      if (!animId) startVisualizer();
      requestAnimationFrame(resizeCanvas);
    }
  }
  document.body.classList.toggle('has-music-open', startOpen);

  function togglePanel() {
    setPanelOpen(!panelOpen);
  }

  function onMusicResize() {
    if (panelOpen && window.innerWidth <= 1180) setPanelOpen(false);
    else if (panelOpen && window.innerWidth > 1180) resizeCanvas();
  }
  function onOtherDrawerOpen(e) {
    if (e.detail !== 'music' && panelOpen && window.innerWidth <= 1180) setPanelOpen(false);
  }
  window.addEventListener('resize', onMusicResize);
  window.addEventListener('campos-drawer-open', onOtherDrawerOpen);

  toggle.addEventListener('click', togglePanel);
  closeBtn.addEventListener('click', function () {
    if (panelOpen) { setPanelOpen(false); toggle.focus(); }
  });

  // ── Playlist DOM ──────────────────────────────────────────
  function buildPlaylist() {
    playlistEl.innerHTML = '';
    for (var i = 0; i < PLAYLIST.length; i++) {
      var item = document.createElement('div');
      item.className = 'mp-pl-item';
      item.dataset.index = i;
      item.innerHTML = '<span class="marker">' + (i === getPlayIndex(currentIndex) ? '\u25B8' : '') + '</span>' +
        '<span>' + PLAYLIST[i].artist + ' \u2014 ' + PLAYLIST[i].title + '</span>';
      playlistEl.appendChild(item);
    }
  }

  function updatePlaylistHighlight() {
    var items = playlistEl.querySelectorAll('.mp-pl-item');
    var activeTrackIndex = getPlayIndex(currentIndex);
    for (var i = 0; i < items.length; i++) {
      var isActive = parseInt(items[i].dataset.index) === activeTrackIndex;
      items[i].classList.toggle('active', isActive);
      items[i].querySelector('.marker').textContent = isActive ? '\u25B8' : '';
    }
  }

  playlistEl.addEventListener('click', function (e) {
    var item = e.target.closest('.mp-pl-item');
    if (!item) return;
    var idx = parseInt(item.dataset.index);
    // Find position in play order for this track index
    if (isShuffled && shuffleOrder) {
      for (var i = 0; i < shuffleOrder.length; i++) {
        if (shuffleOrder[i] === idx) { currentIndex = i; break; }
      }
    } else {
      currentIndex = idx;
    }
    loadTrack(currentIndex);
    playTrack();
  });

  buildPlaylist();

  // ── Controls ──────────────────────────────────────────────
  playBtn.addEventListener('click', togglePlay);
  panel.querySelector('.next-btn').addEventListener('click', nextTrack);
  panel.querySelector('.prev-btn').addEventListener('click', prevTrack);
  shuffleBtn.addEventListener('click', function () {
    toggleShuffle();
    buildPlaylist();
    updatePlaylistHighlight();
  });
  repeatBtn.addEventListener('click', cycleRepeat);

  volumeSlider.addEventListener('input', function () {
    volume = parseFloat(this.value);
    audio.volume = volume;
  });

  var hasPlayedOnce = false;
  function updatePlayBtn() {
    playBtn.textContent = isPlaying ? '\u275A\u275A' : '\u25B6';
    if (isPlaying && !hasPlayedOnce) {
      hasPlayedOnce = true;
      playBtn.classList.remove('pulse-hint');
    }
    window.dispatchEvent(new CustomEvent('campos-music-state', {
      detail: { playing: isPlaying, track: window.__mpCurrentTrack || null }
    }));
  }

  // Pulse the play button until first interaction
  if (!hasPlayedOnce) {
    playBtn.classList.add('pulse-hint');
  }

  // ── Progress bar ──────────────────────────────────────────
  function updateProgressDisplay() {
    if (!audio.duration) return;
    var pct = (audio.currentTime / audio.duration) * 100;
    progressFill.style.width = pct + '%';
    progressThumb.style.left = pct + '%';
    timeCur.textContent = formatTime(audio.currentTime);
    timeDur.textContent = formatTime(audio.duration);
  }

  function onTimeUpdate() {
    updateProgressDisplay();
    saveState();
  }
  function onLoadedMetadata() {
    timeDur.textContent = formatTime(audio.duration);
  }
  function onEnded() {
    if (repeatMode === 2) return;
    // Browser fires 'pause' before 'ended', which sets isPlaying=false.
    // Force it back so nextTrack() auto-plays.
    isPlaying = true;
    nextTrack();
  }
  audio.addEventListener('timeupdate', onTimeUpdate);
  audio.addEventListener('loadedmetadata', onLoadedMetadata);
  audio.addEventListener('ended', onEnded);

  // Seekable progress bar
  var seeking = false;
  function seekFromEvent(e) {
    var rect = progressBar.getBoundingClientRect();
    var pct = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    if (audio.duration) {
      audio.currentTime = pct * audio.duration;
      updateProgressDisplay();
    }
  }

  progressBar.addEventListener('mousedown', function (e) {
    seeking = true;
    seekFromEvent(e);
  });
  function onDocMouseMove(e) {
    if (seeking) seekFromEvent(e);
  }
  function onDocMouseUp() {
    seeking = false;
  }
  document.addEventListener('mousemove', onDocMouseMove);
  document.addEventListener('mouseup', onDocMouseUp);

  // Touch seek support for mobile
  function seekFromTouchEvent(e) {
    var touch = e.touches[0];
    var rect = progressBar.getBoundingClientRect();
    var pct = Math.max(0, Math.min(1, (touch.clientX - rect.left) / rect.width));
    if (audio.duration) {
      audio.currentTime = pct * audio.duration;
      updateProgressDisplay();
    }
  }
  progressBar.addEventListener('touchstart', function (e) {
    e.preventDefault();
    seeking = true;
    seekFromTouchEvent(e);
  }, { passive: false });
  document.addEventListener('touchmove', function (e) {
    if (seeking) seekFromTouchEvent(e);
  });
  document.addEventListener('touchend', function () {
    seeking = false;
  });

  // ── Now playing ───────────────────────────────────────────
  function updateNowPlaying(track) {
    if (!track) return;
    window.__mpCurrentTrack = track;
    titleEl.textContent = track.title;
    artistEl.textContent = track.artist;

    // Update marquee track
    var trackHtml = '';
    if (track.artist) {
      trackHtml += '<span class="np-artist">' + track.artist + '</span>';
      trackHtml += '<span class="np-sep"> // </span>';
    }
    trackHtml += track.title;
    var npTrack = banner.querySelector('.np-track');
    if (npTrack) npTrack.innerHTML = trackHtml;
    window.dispatchEvent(new CustomEvent('campos-music-state', {
      detail: { playing: isPlaying, track: track }
    }));
  }
  if (window.__mpCurrentTrack) {
    updateNowPlaying(window.__mpCurrentTrack);
  }

  // Update weather in the marquee banner
  function updateBannerWeather(html) {
    if (npWeatherEl) npWeatherEl.innerHTML = html;
  }

  function showBanner(visible) {
    banner.classList.toggle('visible', visible);
    document.body.classList.toggle('has-now-playing', visible);
  }

  function onPause() {
    isPlaying = false;
    updatePlayBtn();
  }
  function onPlay() {
    isPlaying = true;
    updatePlayBtn();
    showBanner(true);
  }
  audio.addEventListener('pause', onPause);
  audio.addEventListener('play', onPlay);

  // ── Mobile mini-player wiring ──────────────────────────────
  var miniPlayBtn = document.getElementById('mp-mini-play');
  var miniNextBtn = document.getElementById('mp-mini-next');
  var miniTitle = document.getElementById('mp-mini-title');
  var miniArtist = document.getElementById('mp-mini-artist');
  var miniFill = document.getElementById('mp-mini-fill');

  if (miniPlayBtn) {
    miniPlayBtn.addEventListener('click', function () { togglePlay(); });
  }
  if (miniNextBtn) {
    miniNextBtn.addEventListener('click', function () { nextTrack(); });
  }

  // Wrap updateNowPlaying to also update mini-player
  var origUpdateNowPlaying = updateNowPlaying;
  updateNowPlaying = function (track) {
    origUpdateNowPlaying(track);
    if (miniTitle) miniTitle.textContent = track.title;
    if (miniArtist) miniArtist.textContent = track.artist;
  };

  // Wrap updatePlayBtn to also update mini play button
  var origUpdatePlayBtn = updatePlayBtn;
  updatePlayBtn = function () {
    origUpdatePlayBtn();
    if (miniPlayBtn) miniPlayBtn.textContent = isPlaying ? 'pause' : 'play';
  };

  // Update mini progress bar
  audio.addEventListener('timeupdate', function () {
    if (miniFill && audio.duration) {
      miniFill.style.width = (audio.currentTime / audio.duration * 100) + '%';
    }
  });

  // ── Visualizer ────────────────────────────────────────────
  var PIXEL_SCALE = 3; // render at 1/3 res, scale up for vintage pixel look
  function resizeCanvas() {
    var wrap = canvas.parentElement;
    var w = Math.min(wrap.clientWidth || panel.clientWidth || 280, 320);
    var h = wrap.clientHeight || 400;
    if (w < 10) w = 280;
    canvas.width = Math.floor(w / PIXEL_SCALE);
    canvas.height = Math.floor(h / PIXEL_SCALE);
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.imageRendering = 'pixelated';
  }

  function stopVisualizer() {
    if (animId) {
      cancelAnimationFrame(animId);
      animId = null;
    }
  }

  function startVisualizer() {
    stopVisualizer();
    resizeCanvas();
    drawVisualizer();
  }

  // Start visualizer immediately if panel is open (desktop)
  // Shows ambient idle animation even without music playing
  if (panelOpen) {
    // Small delay to let DOM settle after panel creation
    setTimeout(startVisualizer, 100);
  }

  var visTime = 0;
  var waveData = null;

  // ── Mood palette — full spectral sweep, pulled from scene colors ──
  // Night mode (Lapis + celery blueprint): chalk, celery, sky, coral
  var PALETTE_DARK = [
    '#DDE6A8', // celery accent
    '#9FD4AE', // mint chalk
    '#6EC2C9', // cyan blueprint
    '#78A6EC', // bright lapis sky
    '#A4B8EE', // pale periwinkle
    '#D6B2E0', // lilac highlight
    '#FF6A4A', // vermilion coral
    '#F08A5B', // warm coral
    '#EBE7DA', // chalk paper
    '#C8D8A0', // soft celery
    '#82BAE3', // drafting blue
    '#EBE7DA', // chalk anchor
  ];
  // Day mode (Clay + lapis stock): lapis, steel, mineral teal, moss, vermilion
  var PALETTE_LIGHT = [
    '#142B6F', // deep lapis
    '#1E3E94', // cobalt ink
    '#2C5AA0', // blueprint steel
    '#2B6E84', // mineral teal
    '#23472B', // moss ink
    '#466B4C', // sage print
    '#C9301C', // vermilion accent
    '#D94B2B', // warm vermilion
    '#A6293B', // carmine ink
    '#523B82', // indigo violet
    '#263E8A', // ultramarine
    '#142B6F', // lapis anchor
  ];
  // Legacy mode (Obsidian + Gold + Maroon + Slate Blue + Olive)
  var PALETTE_LEGACY = [
    '#C9A96E', // antique gold
    '#D8B35C', // warm brass
    '#C4454D', // oxblood maroon
    '#98303B', // deep maroon
    '#7496BA', // slate blue
    '#4A6B8F', // deep slate blue
    '#8C9E5E', // olive
    '#6E7F46', // dark olive
    '#DDD3C2', // warm parchment
    '#B59A72', // v1 gold
    '#C4454D', // maroon anchor
    '#7496BA', // slate blue anchor
  ];
  var PALETTE = PALETTE_DARK;
  // Pre-computed rgba versions for alpha blending
  function rgba(hex, a) {
    var r = parseInt(hex.slice(1,3), 16);
    var g = parseInt(hex.slice(3,5), 16);
    var b = parseInt(hex.slice(5,7), 16);
    return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
  }
  var palIdx = 0;
  var palBlend = 0;
  var flashEnergy = 0;   // decays from bass hits, drives intensity
  var melodyColor = 0;   // 0-1, smoothed dominant mid-freq position → palette position
  var melodyColorSmooth = 0;
  function lerpColor(a, b, t) {
    var ar = parseInt(a.slice(1,3),16), ag = parseInt(a.slice(3,5),16), ab = parseInt(a.slice(5,7),16);
    var br = parseInt(b.slice(1,3),16), bg = parseInt(b.slice(3,5),16), bb = parseInt(b.slice(5,7),16);
    var r = Math.round(ar + (br - ar) * t);
    var g = Math.round(ag + (bg - ag) * t);
    var bl = Math.round(ab + (bb - ab) * t);
    return 'rgb(' + r + ',' + g + ',' + bl + ')';
  }
  function lerpColorA(a, b, t, alpha) {
    var ar = parseInt(a.slice(1,3),16), ag = parseInt(a.slice(3,5),16), ab = parseInt(a.slice(5,7),16);
    var br = parseInt(b.slice(1,3),16), bg = parseInt(b.slice(3,5),16), bb = parseInt(b.slice(5,7),16);
    var r = Math.round(ar + (br - ar) * t);
    var g = Math.round(ag + (bg - ag) * t);
    var bl = Math.round(ab + (bb - ab) * t);
    return 'rgba(' + r + ',' + g + ',' + bl + ',' + alpha + ')';
  }

  // ═══ WALL ARCHITECTURE — objects that fly past on tunnel walls ═══
  // Each draw function: (ctx, cx, cy, s, col, alpha) where s = scale
  var wallObjTypes = {
    // ── DOORS (5 variants) ──
    door_panel: function(ctx, cx, cy, s, col, a) {
      // 1800s six-panel door
      var dw = 18*s, dh = 36*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      ctx.strokeRect(cx-dw/2, cy-dh/2, dw, dh);
      // panels (3 rows of 2)
      var pw = dw*0.35, ph = dh*0.25, gap = dw*0.06;
      for (var pr=0;pr<3;pr++) {
        var py = cy - dh/2 + dh*0.1 + pr*(ph+gap*1.5);
        ctx.strokeRect(cx-dw/2+gap, py, pw, ph);
        ctx.strokeRect(cx+dw/2-gap-pw, py, pw, ph);
      }
      // knob
      ctx.beginPath();
      ctx.arc(cx+dw*0.3, cy+dh*0.05, 1.5*s, 0, Math.PI*2);
      ctx.stroke();
    },
    door_french: function(ctx, cx, cy, s, col, a) {
      // French double doors with glass panes
      var dw = 28*s, dh = 36*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      ctx.strokeRect(cx-dw/2, cy-dh/2, dw, dh);
      // center divide
      ctx.beginPath(); ctx.moveTo(cx, cy-dh/2); ctx.lineTo(cx, cy+dh/2); ctx.stroke();
      // glass panes (4 per side)
      var pw = dw*0.38, ph = dh*0.18;
      for (var side=-1;side<=1;side+=2) {
        for (var pr=0;pr<4;pr++) {
          var px = cx + side*(dw*0.01 + pw/2);
          var py = cy - dh/2 + dh*0.08 + pr*(ph+dh*0.04);
          ctx.strokeRect(px-pw/2, py, pw, ph);
        }
      }
    },
    door_saloon: function(ctx, cx, cy, s, col, a) {
      // Saloon swinging half-doors
      var dw = 26*s, dh = 20*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      // frame top
      ctx.beginPath(); ctx.moveTo(cx-dw/2, cy-dh/2); ctx.lineTo(cx+dw/2, cy-dh/2); ctx.stroke();
      // left door
      ctx.strokeRect(cx-dw/2, cy-dh/2, dw*0.46, dh);
      // right door
      ctx.strokeRect(cx+dw*0.04, cy-dh/2, dw*0.46, dh);
      // louvers
      for (var li=1;li<4;li++) {
        var ly = cy - dh/2 + li*dh*0.25;
        ctx.beginPath(); ctx.moveTo(cx-dw/2+2*s, ly); ctx.lineTo(cx-dw*0.04-2*s, ly); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(cx+dw*0.04+2*s, ly); ctx.lineTo(cx+dw/2-2*s, ly); ctx.stroke();
      }
    },
    door_front: function(ctx, cx, cy, s, col, a) {
      // Front door with transom window
      var dw = 20*s, dh = 38*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      ctx.strokeRect(cx-dw/2, cy-dh/2, dw, dh);
      // transom
      ctx.beginPath(); ctx.moveTo(cx-dw/2, cy-dh/2+dh*0.2); ctx.lineTo(cx+dw/2, cy-dh/2+dh*0.2); ctx.stroke();
      // arch in transom
      ctx.beginPath(); ctx.arc(cx, cy-dh/2+dh*0.2, dw*0.35, Math.PI, 0); ctx.stroke();
      // knob
      ctx.beginPath(); ctx.arc(cx+dw*0.28, cy+dh*0.1, 1.5*s, 0, Math.PI*2); ctx.stroke();
    },
    door_garage: function(ctx, cx, cy, s, col, a) {
      // Garage door with horizontal sections
      var dw = 40*s, dh = 30*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      ctx.strokeRect(cx-dw/2, cy-dh/2, dw, dh);
      for (var gi=1;gi<5;gi++) {
        var gy = cy - dh/2 + gi*dh/5;
        ctx.beginPath(); ctx.moveTo(cx-dw/2, gy); ctx.lineTo(cx+dw/2, gy); ctx.stroke();
      }
      // small windows in top section
      for (var wi=0;wi<3;wi++) {
        ctx.strokeRect(cx - dw*0.3 + wi*dw*0.22, cy-dh/2+dh*0.04, dw*0.16, dh/5-dh*0.08);
      }
    },
    // ── WINDOWS (5 variants) ──
    win_arched: function(ctx, cx, cy, s, col, a) {
      var ww = 14*s, wh = 22*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      ctx.beginPath();
      ctx.moveTo(cx-ww/2, cy+wh/2);
      ctx.lineTo(cx-ww/2, cy-wh*0.1);
      ctx.arc(cx, cy-wh*0.1, ww/2, Math.PI, 0);
      ctx.lineTo(cx+ww/2, cy+wh/2);
      ctx.closePath(); ctx.stroke();
      // sill
      ctx.beginPath(); ctx.moveTo(cx-ww*0.6, cy+wh/2); ctx.lineTo(cx+ww*0.6, cy+wh/2); ctx.stroke();
      // center mullion
      ctx.beginPath(); ctx.moveTo(cx, cy-wh*0.1-ww/2); ctx.lineTo(cx, cy+wh/2); ctx.stroke();
    },
    win_double: function(ctx, cx, cy, s, col, a) {
      // Double-hung window
      var ww = 14*s, wh = 20*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      ctx.strokeRect(cx-ww/2, cy-wh/2, ww, wh);
      // horizontal divide
      ctx.beginPath(); ctx.moveTo(cx-ww/2, cy); ctx.lineTo(cx+ww/2, cy); ctx.stroke();
      // sill
      ctx.beginPath(); ctx.moveTo(cx-ww*0.6, cy+wh/2); ctx.lineTo(cx+ww*0.6, cy+wh/2); ctx.stroke();
    },
    win_round: function(ctx, cx, cy, s, col, a) {
      // Porthole / round window
      var r = 9*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI*2); ctx.stroke();
      // cross
      ctx.beginPath(); ctx.moveTo(cx-r, cy); ctx.lineTo(cx+r, cy); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy-r); ctx.lineTo(cx, cy+r); ctx.stroke();
    },
    win_gothic: function(ctx, cx, cy, s, col, a) {
      // Gothic pointed arch window
      var ww = 12*s, wh = 28*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      ctx.beginPath();
      ctx.moveTo(cx-ww/2, cy+wh/2);
      ctx.lineTo(cx-ww/2, cy-wh*0.15);
      ctx.quadraticCurveTo(cx-ww/2, cy-wh/2, cx, cy-wh/2);
      ctx.quadraticCurveTo(cx+ww/2, cy-wh/2, cx+ww/2, cy-wh*0.15);
      ctx.lineTo(cx+ww/2, cy+wh/2);
      ctx.closePath(); ctx.stroke();
      // inner tracery
      ctx.beginPath(); ctx.moveTo(cx, cy-wh/2); ctx.lineTo(cx, cy+wh/2); ctx.stroke();
    },
    win_bay: function(ctx, cx, cy, s, col, a) {
      // Bay window — 3 angled panes
      var ww = 22*s, wh = 16*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      // center pane
      ctx.strokeRect(cx-ww*0.22, cy-wh/2, ww*0.44, wh);
      // left angled
      ctx.beginPath();
      ctx.moveTo(cx-ww*0.22, cy-wh/2); ctx.lineTo(cx-ww/2, cy-wh*0.3);
      ctx.lineTo(cx-ww/2, cy+wh*0.3); ctx.lineTo(cx-ww*0.22, cy+wh/2);
      ctx.stroke();
      // right angled
      ctx.beginPath();
      ctx.moveTo(cx+ww*0.22, cy-wh/2); ctx.lineTo(cx+ww/2, cy-wh*0.3);
      ctx.lineTo(cx+ww/2, cy+wh*0.3); ctx.lineTo(cx+ww*0.22, cy+wh/2);
      ctx.stroke();
    },
    // ── PICTURE FRAMES (5 variants) ──
    frame_portrait: function(ctx, cx, cy, s, col, a) {
      var fw = 10*s, fh = 14*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s*0.8);
      ctx.strokeRect(cx-fw/2, cy-fh/2, fw, fh);
      ctx.strokeRect(cx-fw/2+2*s, cy-fh/2+2*s, fw-4*s, fh-4*s);
    },
    frame_landscape: function(ctx, cx, cy, s, col, a) {
      var fw = 18*s, fh = 11*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s*0.8);
      ctx.strokeRect(cx-fw/2, cy-fh/2, fw, fh);
      // inner mat
      ctx.strokeRect(cx-fw/2+2*s, cy-fh/2+2*s, fw-4*s, fh-4*s);
    },
    frame_oval: function(ctx, cx, cy, s, col, a) {
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s*0.8);
      ctx.beginPath(); ctx.ellipse(cx, cy, 8*s, 11*s, 0, 0, Math.PI*2); ctx.stroke();
      ctx.beginPath(); ctx.ellipse(cx, cy, 6*s, 9*s, 0, 0, Math.PI*2); ctx.stroke();
    },
    frame_ornate: function(ctx, cx, cy, s, col, a) {
      var fw = 14*s, fh = 14*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s*0.8);
      ctx.strokeRect(cx-fw/2, cy-fh/2, fw, fh);
      // corner ornaments
      var co = 3*s;
      for (var ccx=-1;ccx<=1;ccx+=2) for (var ccy=-1;ccy<=1;ccy+=2) {
        ctx.beginPath();
        ctx.moveTo(cx+ccx*fw/2, cy+ccy*(fh/2-co));
        ctx.quadraticCurveTo(cx+ccx*(fw/2-co*0.3), cy+ccy*(fh/2-co*0.3), cx+ccx*(fw/2-co), cy+ccy*fh/2);
        ctx.stroke();
      }
    },
    frame_triptych: function(ctx, cx, cy, s, col, a) {
      var fw = 22*s, fh = 10*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s*0.8);
      // three frames
      ctx.strokeRect(cx-fw/2, cy-fh/2, fw*0.3, fh);
      ctx.strokeRect(cx-fw*0.13, cy-fh/2, fw*0.3, fh);
      ctx.strokeRect(cx+fw*0.2, cy-fh/2, fw*0.3, fh);
    },
    // ── SHELVES (5 variants) ──
    shelf_books: function(ctx, cx, cy, s, col, a) {
      var sw = 20*s, sh = 3*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s*0.8);
      // shelf plank
      ctx.beginPath(); ctx.moveTo(cx-sw/2, cy); ctx.lineTo(cx+sw/2, cy); ctx.stroke();
      // brackets
      ctx.beginPath(); ctx.moveTo(cx-sw*0.35, cy); ctx.lineTo(cx-sw*0.35, cy+4*s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx+sw*0.35, cy); ctx.lineTo(cx+sw*0.35, cy+4*s); ctx.stroke();
      // books
      for (var bi=0;bi<5;bi++) {
        var bx = cx - sw*0.35 + bi*sw*0.15;
        var bh = (3+bi%3)*s;
        ctx.strokeRect(bx, cy-bh, sw*0.1, bh);
      }
    },
    shelf_display: function(ctx, cx, cy, s, col, a) {
      var sw = 16*s, sh = 20*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s*0.8);
      ctx.strokeRect(cx-sw/2, cy-sh/2, sw, sh);
      // 3 shelves
      for (var si=1;si<4;si++) {
        var sy = cy - sh/2 + si*sh/4;
        ctx.beginPath(); ctx.moveTo(cx-sw/2, sy); ctx.lineTo(cx+sw/2, sy); ctx.stroke();
      }
    },
    shelf_floating: function(ctx, cx, cy, s, col, a) {
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      // two floating shelves
      ctx.beginPath(); ctx.moveTo(cx-10*s, cy-4*s); ctx.lineTo(cx+10*s, cy-4*s); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx-8*s, cy+4*s); ctx.lineTo(cx+12*s, cy+4*s); ctx.stroke();
      // small item on each
      ctx.strokeRect(cx-2*s, cy-4*s-5*s, 4*s, 5*s);
      ctx.beginPath(); ctx.arc(cx+4*s, cy+4*s-3*s, 2*s, 0, Math.PI*2); ctx.stroke();
    },
    shelf_mantle: function(ctx, cx, cy, s, col, a) {
      // Fireplace mantle
      var mw = 26*s, mh = 22*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s);
      // mantle shelf
      ctx.beginPath(); ctx.moveTo(cx-mw/2, cy-mh*0.3); ctx.lineTo(cx+mw/2, cy-mh*0.3); ctx.stroke();
      // opening
      ctx.beginPath();
      ctx.moveTo(cx-mw*0.3, cy-mh*0.3);
      ctx.lineTo(cx-mw*0.3, cy+mh/2);
      ctx.lineTo(cx+mw*0.3, cy+mh/2);
      ctx.lineTo(cx+mw*0.3, cy-mh*0.3);
      ctx.stroke();
      // arch
      ctx.beginPath(); ctx.arc(cx, cy-mh*0.3, mw*0.3, Math.PI, 0); ctx.stroke();
    },
    shelf_clock: function(ctx, cx, cy, s, col, a) {
      // Wall clock
      var r = 8*s;
      ctx.strokeStyle = 'rgba('+col+','+a+')';
      ctx.lineWidth = Math.max(0.5, s*0.8);
      ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI*2); ctx.stroke();
      // hour marks
      for (var hi=0;hi<12;hi++) {
        var ha = hi*Math.PI/6;
        ctx.beginPath();
        ctx.moveTo(cx+Math.cos(ha)*r*0.8, cy+Math.sin(ha)*r*0.8);
        ctx.lineTo(cx+Math.cos(ha)*r*0.95, cy+Math.sin(ha)*r*0.95);
        ctx.stroke();
      }
      // hands
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx+r*0.5, cy-r*0.2); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx-r*0.1, cy-r*0.6); ctx.stroke();
    }
  };

  // Build array of type keys for random selection
  var wallObjKeys = Object.keys(wallObjTypes);

  // Object pool — placed on walls at random depths
  var wallObjects = [];
  var wallObjCount = 0;
  function initWallObj() {
    return {
      type: wallObjKeys[Math.floor(Math.random() * wallObjKeys.length)],
      wall: Math.floor(Math.random() * 4), // 0=left, 1=right, 2=ceiling, 3=floor
      pos: Math.random(),   // position along wall (0-1)
      depth: Math.random(), // raw depth slot (0-1)
      seed: Math.random()   // for per-object variation
    };
  }
  for (var oi = 0; oi < wallObjCount; oi++) {
    wallObjects.push(initWallObj());
  }

  // Smoothed audio values
  var sBass = 0, sMid = 0, sHigh = 0, sTotal = 0;
  var sRms = 0, sVocal = 0, prevVocal = 0;
  var prevBass = 0;
  // Hall forward motion accumulator
  var hallZ = 0;
  // Chase target — what you're following through the void
  var targetX = 0, targetY = 0;       // target position (normalized -1 to 1)
  var chaseX = 0, chaseY = 0;         // current smoothed VP position
  var targetVelX = 0, targetVelY = 0; // target velocity for smooth curves
  var steerAngle = 0;                 // current heading
  var flipAngle = 0;                  // rotation for flips (radians)
  var leanAngle = 0;                  // g-force tilt — lags VP, springs back
  var leanVel = 0;                    // angular velocity for spring physics
  // Bend system — makes the tunnel curve like a bendy straw
  // Bend system — two control points for S-curves and U-turns
  var bendX1 = 0, bendY1 = 0, bendTX1 = 0, bendTY1 = 0;
  var bendX2 = 0, bendY2 = 0, bendTX2 = 0, bendTY2 = 0;
  var bendAngle1 = Math.random() * Math.PI * 2;
  var bendAngle2 = Math.random() * Math.PI * 2;
  var flipVel = 0;                    // angular velocity during flip
  var flipCooldown = 180;             // frames until next flip allowed (starts with 3s warmup)
  var reverseTimer = 0;               // frames of reverse motion remaining
  var prevMid = 0, prevHigh = 0;      // for mid/high transient detection
  var hitAccum = 0;                   // accumulates hits for flip trigger

  function drawVisualizer() {
    animId = requestAnimationFrame(drawVisualizer);

    // When no audio context yet, feed the real visualizer zero-energy data
    // Same renderer, same tunnel — just drifting silently until music starts
    var bufferLength, freqData;
    if (!analyser) {
      bufferLength = 64;
      freqData = new Uint8Array(bufferLength); // all zeros — silent
      if (!waveData) waveData = new Uint8Array(128);
    } else {
      bufferLength = analyser.frequencyBinCount;
      freqData = new Uint8Array(bufferLength);
      analyser.getByteFrequencyData(freqData);
      if (!waveData) waveData = new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(waveData);
    }

    var w = canvas.width;
    var h = canvas.height;
    if (w === 0 || h === 0) { resizeCanvas(); return; }

    // ── Audio analysis ──
    var bass = 0, mid = 0, high = 0, total = 0;
    var third = Math.floor(bufferLength / 3);
    for (var i = 0; i < bufferLength; i++) {
      var v = freqData[i] / 255;
      total += v;
      if (i < third) bass += v;
      else if (i < third * 2) mid += v;
      else high += v;
    }
    bass /= third; mid /= third; high /= Math.max(1, bufferLength - third * 2);
    total /= bufferLength;

    // RMS loudness from waveform — direct measure of volume
    var rms = 0;
    for (var wi = 0; wi < waveData.length; wi++) {
      var sample = (waveData[wi] - 128) / 128;
      rms += sample * sample;
    }
    rms = Math.sqrt(rms / waveData.length);

    // Vocal range energy (~300Hz-3kHz, bins 5-30 in 64-bin FFT)
    var vocal = 0, vocalCount = 0;
    var vStart = Math.floor(bufferLength * 0.08);
    var vEnd = Math.min(bufferLength, Math.floor(bufferLength * 0.5));
    for (var vi = vStart; vi < vEnd; vi++) {
      vocal += freqData[vi] / 255;
      vocalCount++;
    }
    vocal = vocalCount > 0 ? vocal / vocalCount : 0;

    sBass = sBass * 0.7 + bass * 0.3;
    sMid = sMid * 0.7 + mid * 0.3;
    sHigh = sHigh * 0.7 + high * 0.3;
    sTotal = sTotal * 0.7 + total * 0.3;

    // Smoothed loudness + vocal + silence detection
    sRms = sRms * 0.75 + rms * 0.25;
    sVocal = sVocal * 0.8 + vocal * 0.2;
    var vocalDelta = vocal - prevVocal;
    prevVocal = sVocal;
    var isSilent = sRms < 0.02;
    var loudness = Math.min(1, sRms * 3); // normalize RMS to 0-1

    var hit = Math.max(0, sBass - prevBass);
    prevBass = sBass;

    // ── Chase target movement system ──
    // Mid frequencies steer smoothly, highs add jitter
    var midDelta = sMid - prevMid;
    var highDelta = sHigh - prevHigh;
    prevMid = sMid;
    prevHigh = sHigh;

    // ── Camera: nearly locked center, minimal sway ──
    var p = activeProfile;
    var midDelta = sMid - prevMid;
    var highDelta = sHigh - prevHigh;
    prevMid = sMid;
    prevHigh = sHigh;

    // Tiny VP drift — just enough life, not swiveling
    steerAngle += 0.003 + sMid * 0.005;
    targetVelX = Math.cos(steerAngle) * 0.002;
    targetVelY = Math.sin(steerAngle) * 0.002;
    targetX += targetVelX;
    targetY += targetVelY;
    // Very tight leash — VP stays near center
    targetX *= 0.92;
    targetY *= 0.92;
    chaseX += (targetX - chaseX) * 0.02;
    chaseY += (targetY - chaseY) * 0.02;

    // Bass accumulator for flips (kept but rarer)
    if (hit > p.hitThresh) hitAccum += hit;
    if (flipCooldown > 0) flipCooldown--;
    if (hitAccum > p.flipThresh * 1.5 && flipCooldown <= 0 && Math.random() < 0.3) {
      flipVel = (Math.random() < 0.5 ? 1 : -1) * (0.2 + Math.random() * 0.1);
      flipCooldown = 150; // longer cooldown
      hitAccum = 0;
    }
    hitAccum *= 0.97;
    flipAngle += flipVel;
    flipAngle = ((flipAngle % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
    flipVel *= 0.94;
    if (Math.abs(flipVel) < 0.002) flipVel = 0;

    // ── Tunnel curves — sweeping S-curves that follow the song ──
    // Two bend points at different rates create winding narrative path
    var bendDrive = isSilent ? 0.0068 : (0.005 + sVocal * 0.017 + loudness * 0.0085);
    bendAngle1 += bendDrive;
    bendAngle2 -= bendDrive * 0.7 + Math.sin(visTime * 0.15) * 0.003;
    // Bass hits = the road bends harder
    if (hit > 0.06) {
      bendAngle1 += (Math.random() - 0.5) * 1.8;
      bendAngle2 += (Math.random() - 0.5) * 1.5;
    }
    // Vocal onset = new chapter, new direction
    if (vocalDelta > 0.03) {
      bendAngle1 += vocalDelta * 4;
      bendAngle2 -= vocalDelta * 3;
    }
    // Generous amplitude — the tunnel winds and sweeps
    var bendAmp = (0.5 + loudness * 0.8) * p.bendAmp;
    bendTX1 = Math.cos(bendAngle1) * bendAmp;
    bendTY1 = Math.sin(bendAngle1) * bendAmp * 0.85;
    bendTX2 = Math.cos(bendAngle2) * bendAmp * 1.0;
    bendTY2 = Math.sin(bendAngle2) * bendAmp * 0.7;
    // Chase: smooth enough for sweeps, responsive enough for drama
    bendX1 += (bendTX1 - bendX1) * 0.025;
    bendY1 += (bendTY1 - bendY1) * 0.025;
    bendX2 += (bendTX2 - bendX2) * 0.02;
    bendY2 += (bendTY2 - bendY2) * 0.02;

    // ── Reverse system — beat bounce, threshold scaled to song profile ──
    if (hit > Math.max(p.hitThresh * 1.5, 0.06) && reverseTimer <= 0 && Math.random() < 0.08) {
      reverseTimer = 30 + Math.floor(Math.random() * 30);
    }
    if (reverseTimer > 0) reverseTimer--;
    var forwardDir = reverseTimer > 0 ? -0.6 : 1;

    // ── Feedback zoom — loudness drives the rush ──
    var feedbackZoom = 1.010 + loudness * 0.021 + hit * 0.05;
    if (isSilent) feedbackZoom = 1.005;
    if (reverseTimer > 0) feedbackZoom = 1 / (1.010 + loudness * 0.0085);
    var zoomCx = w / 2 + chaseX * w * 0.15;
    var zoomCy = h / 2 + chaseY * h * 0.12;
    ctx.save();
    ctx.globalAlpha = 0.78 - sTotal * 0.06;
    ctx.translate(zoomCx, zoomCy);
    ctx.rotate(flipAngle * 0.4);
    ctx.scale(feedbackZoom, feedbackZoom);
    ctx.translate(-zoomCx, -zoomCy);
    ctx.drawImage(canvas, 0, 0);
    ctx.restore();
    var theme = document.documentElement.dataset.theme || 'legacy';
    var isDark = theme !== 'light';
    PALETTE = theme === 'legacy' ? PALETTE_LEGACY : theme === 'dark' ? PALETTE_DARK : PALETTE_LIGHT;
    var voidBg = theme === 'legacy' ? '12,11,10' : theme === 'dark' ? '25,44,92' : '221,212,198';
    // Uniform void fade
    ctx.fillStyle = 'rgba(' + voidBg + ', 0.14)';
    ctx.fillRect(0, 0, w, h);
    // Extra fade at zoom center
    var centerFadeR = Math.min(w, h) * 0.35;
    var centerFade = ctx.createRadialGradient(zoomCx, zoomCy, 0, zoomCx, zoomCy, centerFadeR);
    centerFade.addColorStop(0, 'rgba(' + voidBg + ', 0.12)');
    centerFade.addColorStop(0.4, 'rgba(' + voidBg + ', 0.04)');
    centerFade.addColorStop(1, 'rgba(' + voidBg + ', 0)');
    ctx.fillStyle = centerFade;
    ctx.fillRect(0, 0, w, h);

    visTime += 0.0135;

    // Forward motion — loudness = gas pedal, silence = brakes (dialed back ~15%)
    var fwdSpeed = isSilent
      ? 0.0068
      : 0.010 + loudness * 0.050 + hit * 0.25;
    hallZ += fwdSpeed * forwardDir;

    // Melody color — multi-feature spectral analysis drives palette position
    // Feature 1: spectral centroid (which frequencies dominate)
    var midStart = Math.floor(bufferLength * 0.02);
    var midEnd   = Math.floor(bufferLength * 0.75);
    var weightedSum = 0, weightTotal = 0;
    for (var mi = midStart; mi < midEnd; mi++) {
      var mw = freqData[mi] / 255;
      weightedSum += mi * mw;
      weightTotal += mw;
    }
    var centroid = weightTotal > 0.1 ? (weightedSum / weightTotal) : midStart;
    var normCentroid = (centroid - midStart) / (midEnd - midStart);
    // Cube root spread — maps the typical 0.2-0.4 centroid range across more palette
    normCentroid = Math.pow(normCentroid, 0.33);

    // Feature 2: spectral flux (how much the spectrum is changing — movement = color shift)
    var flux = Math.abs(midDelta) + Math.abs(highDelta) * 1.5;

    // Feature 3: drift — wide enough to traverse full palette over ~45s
    var drift = Math.sin(visTime * 0.08) * 0.25 + Math.sin(visTime * 0.045) * 0.2;

    // Feature 4: energy ratio — treble pushes cool, bass pushes warm
    var energyRatio = sHigh > 0.01 ? (sHigh / (sBass + 0.01)) : 0;
    var ratioShift = Math.min(0.15, energyRatio * 0.12);

    // Combine: centroid is base, drift sweeps the palette, flux nudges on change
    var rawMelodyColor = normCentroid + drift + flux * 0.15 + ratioShift;
    rawMelodyColor = ((rawMelodyColor % 1) + 1) % 1;

    // Smooth — gradual transitions, not jumps
    var melodyLag = weightTotal > 2 ? 0.03 : 0.01;
    melodyColorSmooth += (rawMelodyColor - melodyColorSmooth) * melodyLag;
    // Allow wrapping — if smooth is at 0.9 and target is 0.1, go through 1.0
    var diff = rawMelodyColor - melodyColorSmooth;
    if (diff > 0.5) melodyColorSmooth += 1;
    else if (diff < -0.5) melodyColorSmooth -= 1;
    melodyColorSmooth = ((melodyColorSmooth % 1) + 1) % 1;
    melodyColor = melodyColorSmooth;

    // Continuous palette position — spectral centroid sweeps full gradient
    var palPos = melodyColor * PALETTE.length;
    palIdx = Math.floor(palPos) % PALETTE.length;
    palBlend = palPos % 1;
    var colA = PALETTE[palIdx];
    var colB = PALETTE[(palIdx + 1) % PALETTE.length];
    // expose live color for desk-scene vault sync
    window.__musicColor = lerpColor(colA, colB, palBlend);
    window.__musicEnergy = flashEnergy;
    window.__musicBass = sBass;

    // Flash energy — spikes on hit, drives intensity (percussion layer on top)
    flashEnergy = Math.min(1, flashEnergy + hit * 3);
    flashEnergy *= 0.88;

    // Expose live choreography state so the desk monitor stays in 100% real-time sync
    window.__musicVisState = {
      ts: performance.now(),
      hallZ: ((hallZ % 1) + 1) % 1,
      visTime: visTime,
      bendX1: bendX1,
      bendY1: bendY1,
      bendX2: bendX2,
      bendY2: bendY2,
      chaseX: chaseX,
      chaseY: chaseY,
      sBass: sBass,
      sMid: sMid,
      sHigh: sHigh,
      sVocal: sVocal,
      loudness: loudness,
      flashEnergy: flashEnergy,
      hit: hit,
      reverse: reverseTimer > 0,
    };

    // G-force tilt — spring physics, tilts opposite to lateral acceleration
    // When thrown left (targetVelX < 0) you lean right, like a rollercoaster seat
    var leanForce = -targetVelX * 1.8;
    leanVel += (leanForce - leanAngle) * 0.06 - leanVel * 0.88;
    leanAngle += leanVel;
    leanAngle = Math.max(-0.18, Math.min(0.18, leanAngle)); // max ~10 degrees

    // Vanishing point — chase + lean into the bend
    var vpx = w / 2 + chaseX * w * 0.15 + bendX1 * w * 0.06;
    var vpy = h / 2 + chaseY * h * 0.12 + bendY1 * h * 0.05;

    // ═══ LAYER 1: INFINITE HALL — receding rectangles ═══
    // OPTICAL ILLUSION: chromatic depth — warm near, cool far
    // Human eye focuses red wavelengths in front of blue — literally looks closer
    var warmCol = theme === 'legacy' ? '#C4454D' : theme === 'dark' ? '#FF6A4A' : '#C9301C'; // maroon / coral / vermilion
    var coolCol = theme === 'legacy' ? '#7496BA' : theme === 'dark' ? '#78A6EC' : '#142B6F'; // slate blue / drafting blue / lapis
    var rectCount = 28;
    for (var ri = 0; ri < rectCount; ri++) {
      var zRaw = ((ri / rectCount) + hallZ) % 1;
      var z = Math.pow(zRaw, 2.2); // softer than cubic — far rects spread out more
      if (z < 0.001) continue;

      var scale = z;
      var rectW = w * scale;
      var rectH = h * scale;

      var parallax = z * z;
      var rectCx = vpx + (w / 2 - vpx) * parallax;
      var rectCy = vpy + (h / 2 - vpy) * parallax;
      var b1 = Math.sin(z * Math.PI * 1.2);
      var b2 = Math.sin((z - 0.3) * Math.PI * 1.1);
      rectCx += (bendX1 * b1 + bendX2 * b2) * w * 0.25;
      rectCy += (bendY1 * b1 + bendY2 * b2) * h * 0.2;
      var rx = rectCx - rectW / 2;
      var ry = rectCy - rectH / 2;

      var freqIdx = Math.floor(z * bufferLength) % bufferLength;
      var fv = freqData[freqIdx] / 255;
      var warp = fv * scale * 8;

      // Light sweep
      var sweepPos = (visTime * 0.4 + sBass * 0.3) % 1;
      var sweepDist = Math.abs(zRaw - sweepPos);
      if (sweepDist > 0.5) sweepDist = 1 - sweepDist;
      var sweepBoost = Math.max(0, 1 - sweepDist * 8) * (0.4 + sTotal * 0.3);

      // CHROMATIC DEPTH: near rects warm-shifted, far cool-shifted
      var rectAlpha = (0.15 + fv * 0.35 + sweepBoost * 0.6 + flashEnergy * 0.3) * (0.3 + z * 0.7);
      var colT = (z + palBlend) % 1;
      var baseCol = lerpColorA(colA, colB, colT, Math.min(rectAlpha, 0.85));
      var chromaT = Math.max(0, Math.min(1, (z - 0.15) / 0.6));
      var chromaCol = lerpColorA(coolCol, warmCol, chromaT, Math.min(rectAlpha, 0.55));

      // ATMOSPHERIC FOG: far rects desaturate toward void
      var fogT = 1 - z;
      fogT = fogT * fogT * fogT;
      var fogAlpha = fogT * 0.4;

      ctx.lineWidth = 0.8 + z * 2.5 + fv * 1.2 + sweepBoost * 1.5 + flashEnergy;

      // Draw warped rectangle
      ctx.beginPath();
      ctx.moveTo(rx - warp, ry - warp);
      ctx.lineTo(rx + rectW + warp, ry - warp * 0.7);
      ctx.lineTo(rx + rectW + warp * 0.7, ry + rectH + warp);
      ctx.lineTo(rx - warp * 0.7, ry + rectH + warp * 0.7);
      ctx.closePath();

      // Layer 1: base color stroke
      ctx.strokeStyle = baseCol;
      ctx.stroke();
      // Layer 2: chromatic depth tint
      ctx.strokeStyle = chromaCol;
      ctx.stroke();

      // Atmospheric fog overlay on far rects
      if (fogAlpha > 0.01) {
        ctx.strokeStyle = 'rgba(' + voidBg + ',' + fogAlpha + ')';
        ctx.stroke();
      }

      // FLICKER PARALLAX: near rects pulse with bass (motion = close)
      if (z > 0.5 && sBass > 0.3) {
        var pulseAlpha = (z - 0.5) * sBass * 0.15;
        ctx.strokeStyle = lerpColorA(warmCol, '#ffffff', 0.5, pulseAlpha);
        ctx.lineWidth += sBass * z * 2;
        ctx.stroke();
      }

      // Glow on close / loud rects
      if (z > 0.4 && flashEnergy > 0.3) {
        ctx.strokeStyle = lerpColorA(colA, colB, colT, flashEnergy * 0.1);
        ctx.lineWidth = 2 + z * 3 + flashEnergy * 4;
        ctx.stroke();
      }
    }

    // ═══ LAYER 2: VERTICAL COLUMNS — pillars passing by ═══
    var colCount = 6;
    for (var ci = 0; ci < colCount; ci++) {
      var cz = ((ci / colCount) + hallZ * 1.3) % 1;
      cz = cz * cz;
      if (cz < 0.08) continue; // skip near-VP columns — they smear into a blob

      var cScale = cz;
      var cParallax = cz * cz;
      var colCx = vpx + (w / 2 - vpx) * cParallax;
      var colCy = vpy + (h / 2 - vpy) * cParallax;
      var cb1 = Math.sin(cz * Math.PI * 1.2);
      var cb2 = Math.sin((cz - 0.3) * Math.PI * 1.1);
      colCx += (bendX1 * cb1 + bendX2 * cb2) * w * 0.25;
      colCy += (bendY1 * cb1 + bendY2 * cb2) * h * 0.2;
      var spread = w * cScale * 0.55;

      var freqIdx = Math.floor(cz * bufferLength) % bufferLength;
      var cfv = freqData[freqIdx] / 255;
      // Fade with depth squared — no brightness accumulation near center
      var colAlpha = (0.1 + cfv * 0.3) * cz * cz;
      var cColT = (cz * 0.7 + palBlend + 0.5) % 1;
      ctx.strokeStyle = lerpColorA(colB, colA, cColT, Math.min(colAlpha, 0.6));
      ctx.lineWidth = 0.5 + cz * 2;

      // Left column
      var lx = colCx - spread;
      ctx.beginPath();
      ctx.moveTo(lx, colCy - h * cScale * 0.5);
      ctx.lineTo(lx, colCy + h * cScale * 0.5);
      ctx.stroke();

      // Right column
      var rrx = colCx + spread;
      ctx.beginPath();
      ctx.moveTo(rrx, colCy - h * cScale * 0.5);
      ctx.lineTo(rrx, colCy + h * cScale * 0.5);
      ctx.stroke();

    }

    // ═══ LAYER 2b: WALL ARCHITECTURE — doors, windows, frames, shelves ═══
    for (var oi = 0; oi < wallObjCount; oi++) {
      var obj = wallObjects[oi];
      // Depth cycles like hall rects
      var ozRaw = (obj.depth + hallZ * 0.9) % 1;
      var oz = ozRaw * ozRaw * ozRaw;
      if (oz < 0.01 || oz > 0.85) continue; // skip too far or too near

      // Scale: smaller so they don't dominate
      var oScale = oz * 1.8 + 0.1;
      var oParallax = oz * oz;
      var oCx = vpx + (w / 2 - vpx) * oParallax;
      var oCy = vpy + (h / 2 - vpy) * oParallax;
      // S-curve bend like hall rects
      var ob1 = Math.sin(oz * Math.PI * 1.2);
      var ob2 = Math.sin((oz - 0.3) * Math.PI * 1.1);
      oCx += (bendX1 * ob1 + bendX2 * ob2) * w * 0.25;
      oCy += (bendY1 * ob1 + bendY2 * ob2) * h * 0.2;

      // Position on wall surface
      var halfW = w * oScale * 0.5;
      var halfH = h * oScale * 0.5;
      var objX, objY;
      if (obj.wall === 0) {        // left wall
        objX = oCx - halfW * (0.6 + obj.pos * 0.3);
        objY = oCy + (obj.pos - 0.5) * halfH * 0.8;
      } else if (obj.wall === 1) { // right wall
        objX = oCx + halfW * (0.6 + obj.pos * 0.3);
        objY = oCy + (obj.pos - 0.5) * halfH * 0.8;
      } else if (obj.wall === 2) { // ceiling
        objX = oCx + (obj.pos - 0.5) * halfW * 1.2;
        objY = oCy - halfH * (0.5 + obj.pos * 0.2);
      } else {                     // floor
        objX = oCx + (obj.pos - 0.5) * halfW * 1.2;
        objY = oCy + halfH * (0.5 + obj.pos * 0.2);
      }

      // Very subtle — background texture, not foreground objects
      var oAlpha = (0.06 + oz * 0.2) * (0.3 + sTotal * 0.15);
      var oColT = (oz + palBlend + obj.seed) % 1;
      var oCol = lerpColor(colA, colB, oColT);
      var oRgb = parseInt(oCol.slice(1,3),16)+','+parseInt(oCol.slice(3,5),16)+','+parseInt(oCol.slice(5,7),16);

      // Draw the object
      wallObjTypes[obj.type](ctx, objX, objY, oScale, oRgb, oAlpha);

      // Recycle when passed camera
      if (ozRaw < 0.02) {
        wallObjects[oi] = initWallObj();
        wallObjects[oi].depth = 0.8 + Math.random() * 0.2;
      }
    }

    // ═══ LAYER 3b: WALL SEAM LINES — fade out before center (no X convergence) ═══
    var screenCorners = [[0, 0], [w, 0], [w, h], [0, h]];

    // ── Helper: trace rect corner/edge position at depth t ──
    // Uses EXACT same math as hall rects: cubic z, quadratic parallax, S-curve bends
    // cornerSx/Sy: -1 or 1 for corner direction from center, or fractional for wall seams
    function hallPos(t, cornerSx, cornerSy) {
      var z = t * t * t; // cubic ease — same as rects
      if (z < 0.001) return [vpx, vpy];
      var scale = z;
      var parallax = z * z;
      // Center — same as rectCx/rectCy
      var cx = vpx + (w / 2 - vpx) * parallax;
      var cy = vpy + (h / 2 - vpy) * parallax;
      // Bend — same as rects
      var b1 = Math.sin(z * Math.PI * 1.2);
      var b2 = Math.sin((z - 0.3) * Math.PI * 1.1);
      cx += (bendX1 * b1 + bendX2 * b2) * w * 0.25;
      cy += (bendY1 * b1 + bendY2 * b2) * h * 0.2;
      // Corner offset from center — same as rectW/2, rectH/2
      return [cx + cornerSx * w * scale * 0.5, cy + cornerSy * h * scale * 0.5];
    }

    // ── WALL JOINT TICKS — short marks at rect corners, rush past like panel seams ──
    // Only near camera (z > 0.15). Bold when close, invisible when far.
    // Draws small perpendicular tick marks at each corner of the hall rects.
    var tickCount = 14;
    for (var ti = 0; ti < tickCount; ti++) {
      var tRaw = ((ti / tickCount) + hallZ * 1.1) % 1;
      var tz = tRaw * tRaw * tRaw;
      if (tz < 0.12 || tz > 0.95) continue; // skip near-VP and off-screen

      var tScale = tz;
      var tParallax = tz * tz;
      var tcx = vpx + (w / 2 - vpx) * tParallax;
      var tcy = vpy + (h / 2 - vpy) * tParallax;
      var tb1 = Math.sin(tz * Math.PI * 1.2);
      var tb2 = Math.sin((tz - 0.3) * Math.PI * 1.1);
      tcx += (bendX1 * tb1 + bendX2 * tb2) * w * 0.25;
      tcy += (bendY1 * tb1 + bendY2 * tb2) * h * 0.2;

      var halfW = w * tScale * 0.5;
      var halfH = h * tScale * 0.5;
      // Alpha: strong near camera, fades with depth
      var tickAlpha = tz * tz * (0.3 + sTotal * 0.15);
      var tickLen = 4 + tz * 12; // longer ticks when closer
      var tColT = (tz + palBlend) % 1;
      ctx.strokeStyle = lerpColorA(colA, colB, tColT, Math.min(tickAlpha, 0.4));
      ctx.lineWidth = 0.5 + tz * 1.5;

      // 4 corners: short ticks along wall edges
      var corners = [
        [tcx - halfW, tcy - halfH, 1, 0,  0, 1],  // TL: tick right + down
        [tcx + halfW, tcy - halfH, -1, 0, 0, 1],  // TR: tick left + down
        [tcx + halfW, tcy + halfH, -1, 0, 0, -1], // BR: tick left + up
        [tcx - halfW, tcy + halfH, 1, 0,  0, -1], // BL: tick right + up
      ];
      for (var ci = 0; ci < 4; ci++) {
        var cc = corners[ci];
        // Horizontal tick along wall
        ctx.beginPath();
        ctx.moveTo(cc[0], cc[1]);
        ctx.lineTo(cc[0] + cc[2] * tickLen, cc[1]);
        ctx.stroke();
        // Vertical tick along wall
        ctx.beginPath();
        ctx.moveTo(cc[0], cc[1]);
        ctx.lineTo(cc[0], cc[1] + cc[3] * tickLen + cc[5] * tickLen);
        ctx.stroke();
      }
    }

    // ═══ CORNER AO — dark gradients where walls meet ═══
    ctx.save();
    ctx.globalCompositeOperation = 'multiply';
    for (var ai = 0; ai < 4; ai++) {
      var sc = screenCorners[ai];
      var aoR = Math.max(w, h) * 0.35;
      var aoGrad = ctx.createRadialGradient(sc[0], sc[1], 0, sc[0], sc[1], aoR);
      var aoBase = theme === 'legacy' ? '0,0,0' : theme === 'dark' ? '12,22,52' : '20,43,111';
      aoGrad.addColorStop(0, 'rgba(' + aoBase + ',0.45)');
      aoGrad.addColorStop(0.25, 'rgba(' + aoBase + ',0.2)');
      aoGrad.addColorStop(0.5, 'rgba(' + aoBase + ',0.05)');
      aoGrad.addColorStop(1, 'rgba(' + aoBase + ',0)');
      ctx.fillStyle = aoGrad;
      ctx.fillRect(0, 0, w, h);
    }
    ctx.restore();

    // ═══ LAYER 5: FLOOR GRID — more lines = stronger perspective ═══
    var gridLines = 14;
    for (var gi = 0; gi < gridLines; gi++) {
      var gz = ((gi / gridLines) + hallZ * 1.5) % 1;
      gz = gz * gz;
      if (gz < 0.06) continue;

      var gScale = gz;
      var gParallax = gz * gz;
      var gridCx = vpx + (w / 2 - vpx) * gParallax;
      var gridCy = vpy + (h / 2 - vpy) * gParallax;
      var gb1 = Math.sin(gz * Math.PI * 1.2);
      var gb2 = Math.sin((gz - 0.3) * Math.PI * 1.1);
      gridCx += (bendX1 * gb1 + bendX2 * gb2) * w * 0.25;
      gridCy += (bendY1 * gb1 + bendY2 * gb2) * h * 0.2;
      var gy = gridCy + h * gScale * 0.45;
      var gxSpread = w * gScale * 0.55;
      var gfv = freqData[Math.floor(gz * bufferLength) % bufferLength] / 255;
      var gAlpha = (0.05 + gfv * 0.15) * (0.2 + gz * 0.8);

      ctx.strokeStyle = lerpColorA(colA, colB, (gz + palBlend) % 1, gAlpha);
      ctx.lineWidth = 0.3 + gz;
      ctx.beginPath();
      ctx.moveTo(gridCx - gxSpread, gy);
      ctx.lineTo(gridCx + gxSpread, gy);
      ctx.stroke();
    }

    // ═══ SPEED LINES — radial streaks from edges toward VP on loud moments ═══
    // Anime/manga speed effect — screams "forward motion"
    if (loudness > 0.25) {
      var slCount = 12 + Math.floor(loudness * 16);
      var slAlphaBase = (loudness - 0.25) * 0.6;
      for (var sl = 0; sl < slCount; sl++) {
        // Random angle around perimeter
        var slAngle = (sl / slCount) * Math.PI * 2 + visTime * 0.3;
        // Start at screen edge
        var edgeR = Math.max(w, h) * 0.7;
        var sx = vpx + Math.cos(slAngle) * edgeR;
        var sy = vpy + Math.sin(slAngle) * edgeR;
        // End partway toward VP — longer when louder
        var slLen = 0.3 + loudness * 0.4 + hit * 0.2;
        var ex = sx + (vpx - sx) * slLen;
        var ey = sy + (vpy - sy) * slLen;
        // Vary alpha per line
        var slA = slAlphaBase * (0.3 + 0.7 * Math.abs(Math.sin(sl * 7.3 + visTime)));
        var slCol = theme === 'legacy' ? '221,211,194' : theme === 'dark' ? '235,231,218' : '20,43,111';
        ctx.strokeStyle = 'rgba(' + slCol + ',' + slA + ')';
        ctx.lineWidth = 0.3 + loudness * 0.8;
        ctx.beginPath();
        ctx.moveTo(sx, sy);
        ctx.lineTo(ex, ey);
        ctx.stroke();
      }
    }

    // ═══ TUNNEL VIGNETTE — dark edges in dark mode, white edges in light ═══
    var vigR = Math.max(w, h) * 0.75;
    var vigGrad = ctx.createRadialGradient(vpx, vpy, vigR * 0.3, vpx, vpy, vigR);
    var vigCol = theme === 'legacy' ? '12,11,10' : theme === 'dark' ? '25,44,92' : '221,212,198';
    vigGrad.addColorStop(0, 'rgba(' + vigCol + ',0)');
    vigGrad.addColorStop(0.6, 'rgba(' + vigCol + ',0)');
    vigGrad.addColorStop(0.85, 'rgba(' + vigCol + ',' + (0.15 + loudness * 0.1) + ')');
    vigGrad.addColorStop(1, 'rgba(' + vigCol + ',' + (0.35 + loudness * 0.15) + ')');
    ctx.fillStyle = vigGrad;
    ctx.fillRect(0, 0, w, h);

  }

  // Resize canvas on window resize
  window.addEventListener('resize', function () {
    if (panelOpen) resizeCanvas();
  });

  // ── Weather (migrated from webamp-player.js) ──────────────
  function fetchWeather() {
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        function (pos) { loadWeather(pos.coords.latitude, pos.coords.longitude); },
        function () { loadWeather(38.33, -77.79); },
        { timeout: 5000 }
      );
    } else {
      loadWeather(38.33, -77.79);
    }
  }

  function loadWeather(lat, lon) {
    fetch(
      'https://api.open-meteo.com/v1/forecast?latitude=' + lat +
      '&longitude=' + lon +
      '&current=temperature_2m,weather_code&temperature_unit=fahrenheit&timezone=auto'
    )
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data.current) return;
        var temp = Math.round(data.current.temperature_2m);
        var desc = weatherDesc(data.current.weather_code);
        var tz = data.timezone || '';
        var loc = tz.split('/').pop().replace(/_/g, ' ');
        var wxHtml = '<span class="wx-loc">' + loc + '</span> ' +
          '<span class="wx-temp">' + temp + 'F</span> ' +
          '<span class="wx-desc">' + desc + '</span>';
        weatherEl.innerHTML = wxHtml;
        updateBannerWeather(wxHtml);
      })
      .catch(function () {});
  }

  function fetchStock() {
    fetch('https://api.coingecko.com/api/v3/simple/price?ids=bitcoin&vs_currencies=usd&include_24hr_change=true')
      .then(function (r) { return r.json(); })
      .then(function (data) {
        if (!data.bitcoin) return;
        var price = data.bitcoin.usd;
        var pct = data.bitcoin.usd_24h_change.toFixed(2);
        var arrow = pct >= 0 ? '\u25B2' : '\u25BC';
        var sign = pct >= 0 ? '+' : '';
        var stockIsDark = document.documentElement.dataset.theme !== 'light';
        var color = pct >= 0 ? (stockIsDark ? 'rgba(100,220,120,0.6)' : 'rgba(30,140,60,0.8)') : (stockIsDark ? 'rgba(220,100,100,0.6)' : 'rgba(180,50,50,0.8)');
        var priceColor = stockIsDark ? 'rgba(255,255,255,0.6)' : 'rgba(0,0,0,0.6)';
        var html = '<span style="opacity:0.4">BTC</span> ' +
          '<span style="color:' + priceColor + '">$' + price.toLocaleString() + '</span> ' +
          '<span style="color:' + color + '">' + arrow + ' ' + sign + pct + '%</span>';
        var slots = banner.querySelectorAll('.np-stock');
        for (var i = 0; i < slots.length; i++) slots[i].innerHTML = html;
      })
      .catch(function () {});
  }

  function weatherDesc(code) {
    if (code === 0) return 'clear';
    if (code <= 3) return 'cloudy';
    if (code <= 49) return 'fog';
    if (code <= 59) return 'drizzle';
    if (code <= 69) return 'rain';
    if (code <= 79) return 'snow';
    if (code <= 82) return 'showers';
    if (code <= 86) return 'snow showers';
    if (code <= 99) return 'thunderstorm';
    return '';
  }

  fetchWeather();

  // ── Init — never interrupt audio that's already playing ──
  // Detect if audio is already loaded with a src (playing OR paused mid-track)
  var audioHasSrc = audio.src && audio.src !== '' && audio.src !== window.location.href;

  if (audioHasSrc) {
    // Audio element survived (View Transition persist or same-page re-init)
    // Figure out which track from the src — don't touch playback
    var curSrc = audio.src;
    for (var pi = 0; pi < PLAYLIST.length; pi++) {
      if (curSrc.indexOf(PLAYLIST[pi].url) !== -1) {
        currentIndex = pi;
        break;
      }
    }
    // Reconnection happens in onPlaylistLoaded (after fetch) — playlist needed for track matching
    isPlaying = !audio.paused;
    hasPlayedOnce = isPlaying;
    updatePlayBtn();
    updateProgressDisplay();
    if (isPlaying) showBanner(true);
    // Start visualizer ambient immediately — playlist reconnect will upgrade it
    if (panelOpen) startVisualizer();
  } else if (PLAYLIST.length > 0) {
    // Truly fresh — no audio loaded at all (only if playlist already loaded)
    audio.loop = false;
    var restoreIdx = saved ? saved.idx : 0;
    var restoreTime = saved ? saved.time : 0;
    if (restoreIdx >= PLAYLIST.length) restoreIdx = 0;

    // Set src without loadTrack to avoid saveState race
    var track = PLAYLIST[getPlayIndex(restoreIdx)];
    currentIndex = restoreIdx;
    if (track) {
      audio.src = track.url;
      updateNowPlaying(track);
    }
    updatePlaylistHighlight();

    // Only resume if user was actively playing before navigation (opt-in respected)
    if (saved && saved.playing) {
      initAudioContext();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      if (restoreTime > 0) {
        audio.addEventListener('loadedmetadata', function restorePos() {
          audio.removeEventListener('loadedmetadata', restorePos);
          if (restoreTime < audio.duration) audio.currentTime = restoreTime;
        });
      }
      audio.play().then(function () {
        isPlaying = true;
        updatePlayBtn();
        showBanner(true);
        startVisualizer();
      }).catch(function () {});
    }
  }

  // Pause/resume visualizer on tab visibility change (saves battery on mobile)
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      stopVisualizer();
    } else {
      // Resume audio context first — browser suspends it when tab is hidden
      if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
      if (panelOpen || isPlaying) startVisualizer();
    }
  });
  // Belt-and-suspenders: some browsers don't fire visibilitychange reliably
  window.addEventListener('focus', function () {
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume();
    if ((panelOpen || isPlaying) && !animId) startVisualizer();
  });

  // Expose cleanup for navigation re-init
  window.__musicPanelCleanup = function () {
    if (animId) { cancelAnimationFrame(animId); animId = null; }
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    if (banner && banner.parentNode) banner.parentNode.removeChild(banner);
    document.body.classList.remove('has-now-playing');
    document.body.classList.remove('has-music-open');
    if (toggle && toggle.parentNode) toggle.parentNode.removeChild(toggle);
    if (weatherEl && weatherEl.parentNode) weatherEl.parentNode.removeChild(weatherEl);
    if (miniPlayer && miniPlayer.parentNode) miniPlayer.parentNode.removeChild(miniPlayer);
    if (style && style.parentNode) style.parentNode.removeChild(style);
    audio.removeEventListener('timeupdate', onTimeUpdate);
    audio.removeEventListener('loadedmetadata', onLoadedMetadata);
    audio.removeEventListener('ended', onEnded);
    audio.removeEventListener('pause', onPause);
    audio.removeEventListener('play', onPlay);
    document.removeEventListener('mousemove', onDocMouseMove);
    document.removeEventListener('mouseup', onDocMouseUp);
    window.removeEventListener('resize', onMusicResize);
    window.removeEventListener('campos-drawer-open', onOtherDrawerOpen);
  };

})();
