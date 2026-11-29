// Core Music Cast receiver (custom UI, audio only; text is self-hosted Chakra Petch). Loads only Google's CAF receiver library; nothing else is fetched except
// the audio and cover that the sender's own device serves on the local network.
(function () {
  'use strict';
  var LOGO = 'core-music-logo.png';
  var NS = 'urn:x-cast:com.coreapps.music'; // the sender's own messages: capabilities (in), waveform peaks (out from the sender)
  var context = cast.framework.CastReceiverContext.getInstance();
  var playerManager = context.getPlayerManager();
  var EV = cast.framework.events.EventType;

  // Options: default queue handling (no queue UI), idle timeout stays ON (the receiver closes itself when idle).
  var options = new cast.framework.CastReceiverOptions();
  options.disableIdleTimeout = false;
  var playbackConfig = new cast.framework.PlaybackConfig();
  playbackConfig.autoResumeDuration = 5; // seconds of buffer before an automatic resume after a stall (audio, so short)
  options.playbackConfig = playbackConfig;
  options.customNamespaces = {};
  options.customNamespaces[NS] = cast.framework.system.MessageType.JSON;

  function $(id) { return document.getElementById(id); }
  var els = {
    splash: $('splash'), player: $('player'), cover: $('coverImg'), title: $('title'), artist: $('artist'),
    album: $('album'), state: $('state'), fill: $('fill'), cur: $('cur'), dur: $('dur'),
    bar: $('bar'), wave: $('wave'), error: $('error'), errorDetail: $('errorDetail')
  };

  function fmt(s) {
    s = Math.max(0, Math.floor(Number(s) || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
    return (h ? h + ':' + (m < 10 ? '0' : '') : '') + m + ':' + (r < 10 ? '0' : '') + r;
  }

  var shownCover = null;
  function setCover(url) {
    var u = url || LOGO;
    if (u === shownCover) return;
    shownCover = u;
    els.cover.onerror = function () { if (els.cover.getAttribute('src') !== LOGO) { shownCover = LOGO; els.cover.classList.add('logo'); els.cover.src = LOGO; } };
    els.cover.classList.toggle('logo', u === LOGO);
    els.cover.src = u;
  }

  function media() { return playerManager.getMediaInformation && playerManager.getMediaInformation(); }
  function songKey(mi) { return mi ? ((mi.customData && mi.customData.id) || mi.contentId || '') : ''; }

  // Waveform (optional). The sender puts precomputed peaks in the media's customData ("peaks": [n integers 0..100], Core Music's 64
  // player bars, rounded) for the song that starts and the next one, and sends the others as {type: 'peaks', id, peaks} messages on NS.
  // Nothing is decoded here. No peaks (or fewer than 16): the plain bar stays.
  var ph = { shown: 0, anchor: 0, at: 0, last: -1, dur: 0, playing: false, wave: false, sec: -1 };
  var SLOTS = 128, peaks = null, peaksFor = null, lastFrac = -1, sentPeaks = {}, sentCount = 0;
  function readPeaks() {
    var mi = media();
    var id = songKey(mi);
    if (id === peaksFor) return;
    peaksFor = id; peaks = null; lastFrac = -1;
    var p = (mi && mi.customData && mi.customData.peaks) || sentPeaks[id];
    if (!p || !p.length || p.length < 16) return;
    var a = [], max = 0, i;
    for (i = 0; i < p.length; i++) { var v = Number(p[i]); v = isFinite(v) && v > 0 ? v : 0; a.push(v); if (v > max) max = v; }
    var div = max <= 1 ? 1 : 100;
    var out = [];
    for (i = 0; i < SLOTS; i++) { // resample to SLOTS bars by linear interpolation
      var x = i * (a.length - 1) / (SLOTS - 1), lo = Math.floor(x), hi = Math.min(a.length - 1, lo + 1);
      out.push(Math.min(1, (a[lo] + (a[hi] - a[lo]) * (x - lo)) / div));
    }
    peaks = out;
  }
  function drawWave(frac) {
    var c = els.wave, w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    var dpr = window.devicePixelRatio || 1;
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); lastFrac = -1; }
    var pxNow = Math.round(frac * c.width);
    if (pxNow === lastFrac) return;
    lastFrac = pxNow;
    var g = c.getContext('2d'), W = c.width, H = c.height;
    var slot = W / SLOTS, bw = slot * 0.62;
    g.clearRect(0, 0, W, H);
    function bars(color, x0, x1) {
      g.save(); g.beginPath(); g.rect(x0, 0, x1 - x0, H); g.clip(); g.fillStyle = color;
      for (var i = 0; i < SLOTS; i++) {
        var bh = Math.max(H * 0.06, peaks[i] * H), x = i * slot + (slot - bw) / 2;
        g.fillRect(x, (H - bh) / 2, bw, bh);
      }
      g.restore();
    }
    var px = Math.round(frac * W);
    bars('#6B6B6B', px, W);   // unplayed: grey
    bars('#FFFFFF', 0, px);   // played: white
  }


  // Screen on while a song is playing (progressive enhancement). Google TV / Android TV start their Ambient Mode screensaver after about 10 minutes
  // without a remote press, and audio-only playback does not hold the screen (developer.android.com/training/tv/playback/ambient-mode). The standard
  // Screen Wake Lock API (developer.chrome.com/docs/capabilities/web-apis/wake-lock) asks the browser to keep the screen on; where the receiver's
  // browser has no such API, or refuses, nothing changes (the audio keeps playing either way). Released as soon as playback pauses or ends.
  // Because the picture then stays up for hours, #player drifts a few pixels every 45 s so no pixel is lit in the same place for long.
  var wakeLock = null, wantAwake = false;
  function setAwake(on) {
    wantAwake = on;
    try {
      if (on && !wakeLock && navigator.wakeLock && navigator.wakeLock.request) {
        navigator.wakeLock.request('screen').then(function (l) {
          if (!wantAwake) { try { l.release(); } catch (e) {} return; }
          wakeLock = l;
          l.addEventListener('release', function () { if (wakeLock === l) wakeLock = null; });
        }, function () { wakeLock = null; });
      } else if (!on && wakeLock) {
        var l = wakeLock; wakeLock = null; l.release();
      }
    } catch (e) { wakeLock = null; }
  }
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && wantAwake && !wakeLock) setAwake(true); });
  var DRIFT = [[0, 0], [6, 4], [-5, 6], [4, -6], [-6, -4]], driftAt = 0;
  setInterval(function () {
    driftAt = (driftAt + 1) % DRIFT.length;
    els.player.style.transform = 'translate(' + DRIFT[driftAt][0] + 'px,' + DRIFT[driftAt][1] + 'px)';
  }, 45000);

  // Per-song level (ReplayGain). A song the sender sends untouched carries "gain" (linear, 0.25..1) in its customData; it is set on the
  // media element when that song loads and starts, so it never lands on the wrong song. A song the sender converted already has its
  // gain in the audio and carries none (1). The sender never changes the stream volume for this.
  function gainOf(mi) {
    var g = mi && mi.customData ? Number(mi.customData.gain) : NaN;
    return isFinite(g) && g > 0 ? Math.min(1, Math.max(0.25, g)) : 1;
  }
  function mediaElement() { return document.querySelector('video.castMediaElement') || document.querySelector('audio, video'); }
  function applyGain(mi) {
    try {
      var el = mediaElement(), g = gainOf(mi || media());
      if (el && Math.abs(el.volume - g) > 0.001) el.volume = g;
    } catch (e) {}
  }

  // Error screen: a song that cannot be played shows what happened instead of the idle splash. The next load clears it.
  var errorShown = false;
  function showError(text) {
    errorShown = true;
    els.errorDetail.textContent = text || '';
    render();
  }
  function clearError() { if (errorShown) { errorShown = false; render(); } }

  playerManager.addEventListener(EV.PLAYER_LOADING, function (e) { clearError(); applyGain(e && e.media); });
  playerManager.addEventListener(EV.PLAYER_LOAD_COMPLETE, function () { applyGain(); });
  playerManager.addEventListener(EV.PLAYING, function () { clearError(); applyGain(); });
  playerManager.addEventListener(EV.ERROR, function (e) {
    var code = e && (e.detailedErrorCode || (e.error && e.error.reason) || '');
    showError(code ? 'Error ' + code : '');
  });
  playerManager.addEventListener(EV.MEDIA_FINISHED, function (e) {
    if (e && e.endedReason === cast.framework.messages.IdleReason.ERROR) showError('');
  });

  // Sender messages: "hello" is answered with what this receiver can play (Core Music then converts only what it cannot);
  // "peaks" are stored for that song's waveform.
  context.addCustomMessageListener(NS, function (event) {
    var m = event && event.data;
    if (typeof m === 'string') { try { m = JSON.parse(m); } catch (e) { m = null; } }
    if (!m || !m.type) return;
    if (m.type === 'hello') {
      var caps = { type: 'caps', flac: false, wav: false };
      try { caps.flac = !!context.canDisplayType('audio/flac'); } catch (e) {}
      try { caps.wav = !!context.canDisplayType('audio/wav'); } catch (e) {}
      try { context.sendCustomMessage(NS, event.senderId, caps); } catch (e) {}
    } else if (m.type === 'peaks' && m.id && m.peaks && m.peaks.length) {
      if (!sentPeaks[m.id]) sentCount++;
      sentPeaks[m.id] = m.peaks;
      if (sentCount > 60) { sentPeaks = {}; sentPeaks[m.id] = m.peaks; sentCount = 1; } // keep memory small on long casts
      if (m.id === peaksFor && !peaks) { peaksFor = null; render(); }
    }
  });

  var data = {};
  var binder = new cast.framework.ui.PlayerDataBinder(data);
  var S = cast.framework.ui.State;

  function render() {
    var idle = !data.state || data.state === S.LAUNCHING || data.state === S.IDLE;
    var err = errorShown && idle;
    els.error.classList.toggle('hidden', !err);
    els.splash.classList.toggle('hidden', !idle || err);
    els.player.classList.toggle('hidden', idle);
    setAwake(data.state === S.PLAYING || data.state === S.BUFFERING || data.state === S.LOADING);
    if (idle) { shownCover = null; peaksFor = null; peaks = null; return; }
    var md = data.metadata || {};
    els.title.textContent = data.title || md.title || '';
    els.artist.textContent = md.artist || md.albumArtist || data.subtitle || '';
    els.album.textContent = md.albumName || '';
    setCover(data.thumbnailUrl || (md.images && md.images[0] && md.images[0].url));
    var cur = Number(data.currentTime) || 0, dur = Number(data.duration) || 0;
    readPeaks();
    var useWave = !!peaks;
    els.wave.classList.toggle('hidden', !useWave);
    els.bar.classList.toggle('hidden', useWave);
    ph.dur = dur; ph.wave = useWave; ph.playing = data.state === S.PLAYING;
    phTick(cur, true);
    els.dur.textContent = dur > 0 ? fmt(dur) : '';
    els.state.textContent = data.state === S.PAUSED ? 'Paused'
      : (data.state === S.BUFFERING || data.state === S.LOADING) ? 'Loading' : '';
  }

  // Smooth playhead, as the phone app's rememberPlayhead: the Cast framework only reports the position about once a second,
  // so between reports the bar moves on every frame from the last report plus the time since (anchor + elapsed). A new report
  // re-anchors; only a jump of more than 0.45 s (seek, buffering) snaps. The bar fill moves by transform (GPU, sub-pixel),
  // not width, so the glow is not repainted; the waveform redraws only when the playhead crosses a device pixel.
  function phTick(t, fromRender) {
    var now = performance.now();
    if (!ph.playing) { ph.shown = t; ph.anchor = t; ph.at = now; ph.last = t; }
    else if (t !== ph.last) {
      if (Math.abs(t - ph.shown) > 0.45) ph.shown = t;
      ph.anchor = t; ph.at = now; ph.last = t;
    }
    if (fromRender) phDraw();
  }
  function phDraw() {
    var d = ph.dur, shown = ph.shown;
    if (d > 0) shown = Math.min(d, Math.max(0, shown));
    var frac = d > 0 ? shown / d : 0;
    if (ph.wave) drawWave(frac);
    else els.fill.style.transform = 'translateX(' + ((frac - 1) * 100).toFixed(3) + '%)';
    var sec = Math.floor(shown);
    if (sec !== ph.sec) { ph.sec = sec; els.cur.textContent = fmt(shown); }
  }
  function phFrame() {
    if (ph.playing && !els.player.classList.contains('hidden')) {
      var t = playerManager.getCurrentTimeSec ? Number(playerManager.getCurrentTimeSec()) : NaN;
      if (isFinite(t)) phTick(t, false);
      ph.shown = ph.anchor + (performance.now() - ph.at) / 1000;
      phDraw();
    }
    requestAnimationFrame(phFrame);
  }
  requestAnimationFrame(phFrame);

  binder.addEventListener(cast.framework.ui.PlayerDataEventType.ANY_CHANGE, render);
  render();
  context.start(options);
})();
