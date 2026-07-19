'use strict';

const { ipcRenderer, webFrame } = require('electron');
const fs = require('fs');
const path = require('path');

console.log('[Stardust YT] preload loaded at', location.href);

// Main-world ad stripper + skip safety net. Must run in page world (not isolated).
// Main process also injects on dom-ready; script is idempotent.
let pageAdblockSrc = null;
function injectPageAdblock() {
  try {
    if (settings && settings.adBlock === false) return;
  } catch {}
  try {
    if (!pageAdblockSrc) {
      pageAdblockSrc = fs.readFileSync(path.join(__dirname, 'adblock-page.js'), 'utf8');
    }
    webFrame.executeJavaScript(pageAdblockSrc, true).catch(() => {});
  } catch {}
}
// As early as possible so JSON.parse is hooked before InnerTube boots.
injectPageAdblock();

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let settings = null;
let themeList = [];
let activeTheme = null;
let discordAvailable = false;
let appVersion = '';
let panelEl = null;

const _sheets = {};
function sheet(id) {
  if (_sheets[id] && _sheets[id].isConnected) return _sheets[id];
  let el = document.getElementById(id);
  if (!el) {
    el = document.createElement('style');
    el.id = id;
    (document.head || document.documentElement || document.body).appendChild(el);
  }
  _sheets[id] = el;
  return el;
}

function q(sel, root = document) {
  try { return root.querySelector(sel); } catch { return null; }
}

function h(tag, props = {}, children = []) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else el.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c) el.appendChild(c);
  return el;
}

// ---------------------------------------------------------------------------
// Starfield
// ---------------------------------------------------------------------------
const Starfield = (() => {
  let canvas, ctx, stars = [], shooting = [], raf = null, cfg = null, enabled = true, w = 0, h = 0;

  function ensureCanvas() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.id = 'stardust-starfield';
    // Insert at the very start of body so it paints under page content;
    // CSS also forces z-index: -1.
    if (document.body.firstChild) document.body.insertBefore(canvas, document.body.firstChild);
    else document.body.appendChild(canvas);
    canvas.style.cssText = 'position:fixed;inset:0;z-index:-1;pointer-events:none;';
    ctx = canvas.getContext('2d', { alpha: true });
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()));
  }

  function resize() {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = w + 'px';
    canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function seed() {
    // Cap stars — continuous rAF competes with video decode.
    const onWatch = /\/watch/.test(location.pathname + location.search);
    const cap = onWatch ? 90 : 160;
    const count = Math.min(cap, Math.round((cfg.count || 120) * (settings.starfieldDensity || 1)));
    stars = Array.from({ length: count }, () => ({
      x: Math.random() * w,
      y: Math.random() * h,
      z: Math.random() * 0.8 + 0.2,
      tw: Math.random() * Math.PI * 2
    }));
  }

  function configure(starCfg) {
    ensureCanvas();
    cfg = starCfg || { count: 180, color: '#cdbcff', speed: 0.25, size: 1.6, twinkle: true, shootingStars: true };
    enabled = settings.starfieldEnabled && cfg.enabled !== false;
    resize();
    seed();
    canvas.style.display = enabled ? 'block' : 'none';
    enabled ? start() : stop();
  }

  function maybeShoot() {
    if (!cfg.shootingStars) return;
    if (Math.random() < 0.0012) {
      shooting.push({
        x: Math.random() * w, y: Math.random() * h * 0.4, len: 0,
        vx: 4 + Math.random() * 4, vy: 1.5 + Math.random() * 2, life: 1
      });
    }
  }

  let frameN = 0;
  function frame() {
    if (!enabled) return;
    // ~30fps on watch pages to leave GPU for video
    const onWatch = /[?&]v=/.test(location.search) || /\/watch/.test(location.pathname);
    frameN++;
    if (onWatch && (frameN & 1)) {
      raf = requestAnimationFrame(frame);
      return;
    }
    ctx.clearRect(0, 0, w, h);
    const color = cfg.color || '#cdbcff';
    const base = cfg.size || 1.6;
    const speed = cfg.speed || 0.25;
    for (const s of stars) {
      s.y += speed * s.z;
      if (s.y > h) { s.y = 0; s.x = Math.random() * w; }
      s.tw += 0.02;
      const alpha = cfg.twinkle ? 0.4 + 0.6 * Math.abs(Math.sin(s.tw)) : 0.85;
      ctx.globalAlpha = alpha * s.z;
      ctx.fillStyle = color;
      const r = base * s.z;
      ctx.beginPath();
      ctx.arc(s.x, s.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    if (!onWatch) maybeShoot();
    ctx.globalAlpha = 1;
    for (let i = shooting.length - 1; i >= 0; i--) {
      const sh = shooting[i];
      sh.x += sh.vx; sh.y += sh.vy; sh.life -= 0.03;
      const grad = ctx.createLinearGradient(sh.x, sh.y, sh.x - sh.vx * 3.5, sh.y - sh.vy * 3.5);
      grad.addColorStop(0, color);
      grad.addColorStop(1, 'transparent');
      ctx.strokeStyle = grad;
      ctx.globalAlpha = Math.max(0, sh.life) * 0.7;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sh.x, sh.y);
      ctx.lineTo(sh.x - sh.vx * 3.5, sh.y - sh.vy * 3.5);
      ctx.stroke();
      if (sh.life <= 0 || sh.x > w || sh.y > h) shooting.splice(i, 1);
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(frame);
  }

  function start() { if (enabled && !raf) raf = requestAnimationFrame(frame); }
  function stop() {
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    if (ctx) ctx.clearRect(0, 0, w, h);
  }

  return { configure };
})();

// ---------------------------------------------------------------------------
// Black hole canvas (Event Horizon theme)
// ---------------------------------------------------------------------------
function hexA(hex, a) {
  const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex || '#ff8c42');
  if (!m) return `rgba(255,140,66,${a})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
}

const BlackHole = (() => {
  let canvas, ctx, raf = null, cfg = {}, enabled = false, w = 0, h = 0, t = 0, parts = [];

  function ensureCanvas() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.id = 'stardust-blackhole';
    if (document.body.firstChild) document.body.insertBefore(canvas, document.body.firstChild);
    else document.body.appendChild(canvas);
    canvas.style.cssText = 'position:fixed;inset:0;z-index:-1;pointer-events:none;';
    ctx = canvas.getContext('2d');
    window.addEventListener('resize', resize);
    document.addEventListener('visibilitychange', () => (document.hidden ? stop() : (enabled && start())));
  }
  function resize() {
    if (!canvas) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  const CX = () => w * 0.5, CY = () => h * 0.42, R = () => Math.max(52, Math.min(w, h) * 0.10);

  function spawn(outer) {
    const r = R();
    return {
      ang: Math.random() * Math.PI * 2,
      rad: r * (outer ? 7 + Math.random() * 4 : 1.4 + Math.random() * 9),
      spin: 0.5 + Math.random() * 0.7,
      vin: 0.7 + Math.random() * 1.3,
      size: 1 + Math.random() * 1.8
    };
  }
  function seed() { parts = Array.from({ length: 160 }, () => spawn(false)); }

  function configure(bhCfg) {
    ensureCanvas();
    enabled = !!bhCfg && bhCfg.enabled !== false;
    cfg = bhCfg || {};
    resize();
    if (enabled) { seed(); canvas.style.display = 'block'; start(); }
    else { canvas.style.display = 'none'; stop(); }
  }

  function frame() {
    if (!enabled) return;
    t += 0.01;
    const cx = CX(), cy = CY(), r = R(), color = cfg.color || '#ff8c42';
    ctx.clearRect(0, 0, w, h);
    const g = ctx.createRadialGradient(cx, cy, r * 0.7, cx, cy, r * 5);
    g.addColorStop(0, hexA(color, 0.0));
    g.addColorStop(0.12, hexA(color, 0.55));
    g.addColorStop(0.32, hexA(color, 0.16));
    g.addColorStop(1, hexA(color, 0));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    for (let k = 0; k < 3; k++) {
      const rr = r * (1.5 + k * 0.55);
      ctx.beginPath();
      ctx.arc(cx, cy, rr, t * (1.2 - k * 0.25), t * (1.2 - k * 0.25) + Math.PI * 1.4);
      ctx.strokeStyle = hexA(color, 0.32 - k * 0.08);
      ctx.lineWidth = r * (0.5 - k * 0.12);
      ctx.stroke();
    }

    for (const p of parts) {
      p.ang += p.spin * 0.02 * (1 + r / Math.max(p.rad, r));
      p.rad -= p.vin * (0.5 + (r * 1.5) / Math.max(p.rad, 1));
      if (p.rad <= r * 0.96) Object.assign(p, spawn(true));
      const x = cx + Math.cos(p.ang) * p.rad, y = cy + Math.sin(p.ang) * p.rad;
      const fade = Math.min(1, (p.rad - r) / (r * 2.5));
      const tx = cx + Math.cos(p.ang - p.spin * 0.06) * (p.rad + p.vin * 6);
      const ty = cy + Math.sin(p.ang - p.spin * 0.06) * (p.rad + p.vin * 6);
      ctx.strokeStyle = hexA(color, 0.35 + 0.5 * fade);
      ctx.lineWidth = p.size;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke();
    }

    ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = '#000'; ctx.fill();
    ctx.beginPath(); ctx.arc(cx, cy, r * 1.04, 0, Math.PI * 2);
    ctx.lineWidth = 2.5; ctx.strokeStyle = hexA(color, 0.95);
    ctx.shadowBlur = 34; ctx.shadowColor = color; ctx.stroke(); ctx.shadowBlur = 0;

    raf = requestAnimationFrame(frame);
  }
  function start() { if (enabled && !raf) raf = requestAnimationFrame(frame); }
  function stop() {
    if (raf) { cancelAnimationFrame(raf); raf = null; }
    if (ctx) ctx.clearRect(0, 0, w, h);
  }

  return { configure };
})();

// ---------------------------------------------------------------------------
// Background canvas (seam-free solid + blooms)
// ---------------------------------------------------------------------------
const BgCanvas = (() => {
  let canvas, ctx, w = 0, h = 0, cfg = null;

  function ensure() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.id = 'stardust-bg';
    if (document.body.firstChild) document.body.insertBefore(canvas, document.body.firstChild);
    else document.body.appendChild(canvas);
    canvas.style.cssText = 'position:fixed;inset:0;z-index:-3;pointer-events:none;';
    ctx = canvas.getContext('2d');
    window.addEventListener('resize', paint);
  }

  function paint() {
    if (!canvas || !cfg) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth; h = window.innerHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    canvas.style.width = w + 'px'; canvas.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = cfg.base || '#05060f';
    ctx.fillRect(0, 0, w, h);
    for (const b of cfg.blooms || []) {
      const gx = b.x * w, gy = b.y * h, gr = Math.max(w, h) * (b.r || 0.6);
      const g = ctx.createRadialGradient(gx, gy, 0, gx, gy, gr);
      const m = /^#?([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(b.color || '#8b5cff');
      if (!m) continue;
      const r = parseInt(m[1], 16), gC = parseInt(m[2], 16), bl = parseInt(m[3], 16);
      const a = b.alpha != null ? b.alpha : 0.45;
      g.addColorStop(0, `rgba(${r},${gC},${bl},${a})`);
      g.addColorStop(1, `rgba(${r},${gC},${bl},0)`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, w, h);
    }
  }

  function configure(bg) {
    ensure();
    cfg = bg || { base: '#05060f', blooms: [] };
    paint();
  }

  return { configure };
})();

// ---------------------------------------------------------------------------
// Simple visualizer (bars from Web Audio when a video is playing)
// ---------------------------------------------------------------------------
const Visualizer = (() => {
  let ctx = null, analyser = null, data = null, source = null, hooked = null;
  let levels = new Array(24).fill(0);

  function hook(video) {
    if (!video || video === hooked) return;
    try {
      if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
      analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      data = new Uint8Array(analyser.frequencyBinCount);
      source = ctx.createMediaElementSource(video);
      source.connect(analyser);
      analyser.connect(ctx.destination);
      hooked = video;
    } catch {
      // Media element may already be connected or cross-origin — ignore.
    }
  }

  function getBars(n = 24) {
    const out = new Array(n).fill(0);
    if (!analyser || !data) return out;
    try {
      if (ctx && ctx.state === 'suspended') ctx.resume().catch(() => {});
      analyser.getByteFrequencyData(data);
      const step = Math.floor(data.length / n);
      for (let i = 0; i < n; i++) {
        let sum = 0;
        for (let j = 0; j < step; j++) sum += data[i * step + j] || 0;
        out[i] = (sum / step) / 255;
      }
    } catch {}
    return out;
  }

  function pollHook() {
    const v = document.querySelector('video.html5-main-video, video');
    if (v) hook(v);
  }

  return { getBars, pollHook };
})();

// ---------------------------------------------------------------------------
// Theme apply
// ---------------------------------------------------------------------------
function applyVars() {
  const accent = (settings && settings.accentOverride) || (activeTheme && activeTheme.accent) || '#8b5cff';
  const glass = (activeTheme && activeTheme.glass) || { blur: 18, opacity: 0.5 };
  const blur = settings.glassBlur != null ? settings.glassBlur : glass.blur;
  const opacity = glass.opacity != null ? glass.opacity : 0.5;
  const bg = (activeTheme && activeTheme.background) || '#05060f';

  const root = document.documentElement;
  root.style.setProperty('--stardust-accent', accent);
  root.style.setProperty('--stardust-bg', bg);
  root.style.setProperty('--stardust-glass-blur', blur + 'px');
  root.style.setProperty('--stardust-glass-opacity', String(opacity));

  document.body.classList.toggle('stardust-glass', !!(settings && settings.glassEnabled));
  document.body.classList.toggle('stardust-adblock', !(settings && settings.adBlock === false));
  document.body.classList.toggle('stardust-hide-shorts', !!(settings && settings.hideShorts));
  document.body.classList.toggle('stardust-hide-comments', !!(settings && settings.hideComments));
}

async function applyTheme(id) {
  const t = await ipcRenderer.invoke('stardust:get-theme', id);
  if (!t) return;
  activeTheme = t;
  applyVars();

  // Base overlay CSS
  try {
    const cssPath = path.join(__dirname, 'overlay', 'overlay.css');
    sheet('stardust-base').textContent = fs.readFileSync(cssPath, 'utf8');
  } catch (e) {
    console.error('[Stardust YT] base css failed', e.message);
  }
  sheet('stardust-theme').textContent = t.css || '';

  if (t.bg) BgCanvas.configure(t.bg);
  else BgCanvas.configure({ base: '#05060f', blooms: [] });

  Starfield.configure(t.starfield);
  BlackHole.configure(t.blackhole || { enabled: false });
}

async function setSetting(key, value) {
  settings = await ipcRenderer.invoke('stardust:set-setting', { key, value });
  return settings;
}

async function onSetting(key, value) {
  settings = await setSetting(key, value);
  if (key === 'activeTheme') await applyTheme(value);
  else if (key === 'starfieldEnabled' || key === 'starfieldDensity') {
    Starfield.configure(activeTheme && activeTheme.starfield);
  } else if (key === 'glassEnabled' || key === 'glassBlur' || key === 'accentOverride') {
    applyVars();
  } else if (key === 'hideShorts' || key === 'hideComments' || key === 'adBlock') {
    applyVars();
  }
  return settings;
}

// ---------------------------------------------------------------------------
// Now playing
// ---------------------------------------------------------------------------
function videoIdFromUrl() {
  const m = location.href.match(/[?&]v=([\w-]{6,20})/);
  if (m) return m[1];
  const s = location.pathname.match(/\/shorts\/([\w-]{6,20})/);
  return s ? s[1] : null;
}

function readTitle() {
  const sels = [
    'h1.ytd-watch-metadata yt-formatted-string',
    'ytd-watch-metadata h1 yt-formatted-string',
    '#title h1 yt-formatted-string',
    'h1.title yt-formatted-string',
    'yt-formatted-string.ytd-watch-metadata',
    'meta[name="title"]',
    'meta[property="og:title"]'
  ];
  for (const s of sels) {
    const el = q(s);
    if (!el) continue;
    const t = (el.getAttribute('content') || el.textContent || '').trim();
    if (t && t !== 'YouTube') return t.replace(/ - YouTube$/, '');
  }
  return (document.title || '').replace(/ - YouTube$/, '') || 'YouTube';
}

function readChannel() {
  const sels = [
    'ytd-channel-name #text a',
    '#channel-name a',
    'ytd-video-owner-renderer #channel-name a',
    '#owner #channel-name a',
    'ytd-channel-name yt-formatted-string a'
  ];
  for (const s of sels) {
    const el = q(s);
    const t = el && (el.textContent || '').trim();
    if (t) return t;
  }
  return '';
}

function readArt(videoId) {
  const meta = q('meta[property="og:image"]');
  if (meta && meta.content) return meta.content;
  const link = q('link[rel="image_src"]');
  if (link && link.href) return link.href;
  if (videoId) return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
  const thumb = q('ytd-video-owner-renderer img, #avatar img');
  return thumb ? thumb.src : '';
}

function isAdShowing() {
  const player = q('.html5-video-player, #movie_player');
  return !!(player && (player.classList.contains('ad-showing') || player.classList.contains('ad-interrupting')));
}

function readNowPlaying() {
  const video = q('video.html5-main-video') || q('video');
  if (!video) return null;
  const title = readTitle();
  const artist = readChannel();
  const videoId = videoIdFromUrl();
  const isAd = isAdShowing();
  return {
    title: title || 'YouTube',
    artist,
    art: readArt(videoId),
    playing: !video.paused && !video.ended,
    position: Math.floor(video.currentTime || 0),
    duration: Math.floor(video.duration || 0) || 0,
    isAd,
    isTrack: !isAd && !!title && title !== 'YouTube' && (video.duration || 0) > 0,
    videoId,
    accent: (settings && settings.accentOverride) || (activeTheme && activeTheme.accent) || '#8b5cff'
  };
}

let lastSig = '';
function pollNowPlaying() {
  const np = readNowPlaying();
  if (!np) return;
  document.body.classList.toggle('stardust-playing', np.playing);
  const sig = `${np.title}|${np.artist}|${np.playing}|${np.position}|${np.isAd}`;
  if (sig !== lastSig) {
    lastSig = sig;
    ipcRenderer.send('stardust:nowplaying', np);
  }
  if (settings && settings.theaterAuto && /watch\?v=/.test(location.href)) {
    ensureTheater();
  }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------
function toast(msg) {
  let t = document.getElementById('stardust-toast');
  if (!t) {
    t = h('div', { id: 'stardust-toast' });
    document.body.appendChild(t);
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => t.classList.remove('show'), 1800);
}

function clickPlayer(sel) {
  const el = q(sel);
  if (el) { try { el.click(); return true; } catch {} }
  return false;
}

function ensureTheater() {
  const player = q('ytd-watch-flexy');
  if (player && !player.hasAttribute('theater') && !player.theater) {
    clickPlayer('.ytp-size-button') || clickPlayer('button.ytp-size-button');
  }
}

function doCommand(action) {
  const video = q('video.html5-main-video') || q('video');
  switch (action) {
    case 'playpause':
      if (!clickPlayer('.ytp-play-button')) {
        if (video) video.paused ? video.play().catch(() => {}) : video.pause();
      }
      break;
    case 'next':
      clickPlayer('.ytp-next-button') || clickPlayer('a.ytp-next-button');
      break;
    case 'previous':
      if (video && video.currentTime > 3) {
        try { video.currentTime = 0; } catch {}
      } else {
        history.back();
      }
      break;
    case 'mute':
      clickPlayer('.ytp-mute-button');
      break;
    case 'fullscreen':
      clickPlayer('.ytp-fullscreen-button');
      break;
    case 'theater':
      if (clickPlayer('.ytp-size-button') || clickPlayer('button.ytp-size-button')) {
        toast('Theater mode');
      } else toast('Theater unavailable');
      break;
    case 'copy-link': {
      const id = videoIdFromUrl();
      const url = id ? `https://www.youtube.com/watch?v=${id}` : location.href;
      navigator.clipboard.writeText(url).then(
        () => toast('🔗 Link copied'),
        () => toast('Copy failed')
      );
      break;
    }
  }
  setTimeout(pollNowPlaying, 250);
}

ipcRenderer.on('stardust:command', (_e, { action }) => {
  const seek = /^seek:([\d.]+)$/.exec(action || '');
  if (seek) {
    const v = q('video.html5-main-video') || q('video');
    if (v && isFinite(v.duration)) {
      try { v.currentTime = Math.max(0, Math.min(1, parseFloat(seek[1]))) * v.duration; } catch {}
    }
    return;
  }
  doCommand(action);
});

let miniSpectrumTimer = null;
ipcRenderer.on('stardust:mini-spectrum', (_e, on) => {
  if (on && !miniSpectrumTimer) {
    miniSpectrumTimer = setInterval(() => {
      try {
        Visualizer.pollHook();
        ipcRenderer.send('stardust:spectrum', Visualizer.getBars(24));
      } catch {}
    }, 66);
  } else if (!on && miniSpectrumTimer) {
    clearInterval(miniSpectrumTimer);
    miniSpectrumTimer = null;
  }
});

// ---------------------------------------------------------------------------
// Isolated-world backup (main strip/skip is adblock-page.js in page world)
// ---------------------------------------------------------------------------
let lastUpsellAt = 0;
let adPollTimer = null;
let lastSeekIso = 0;

function hideEl(el) {
  if (!el || !el.isConnected || el.getAttribute('data-stardust-hidden-ad') === '1') return;
  try {
    el.style.setProperty('display', 'none', 'important');
    el.style.setProperty('visibility', 'hidden', 'important');
    el.style.setProperty('pointer-events', 'none', 'important');
    el.setAttribute('data-stardust-hidden-ad', '1');
  } catch {}
}

function isVideoAdShowing() {
  const p = document.querySelector('#movie_player, .html5-video-player');
  return !!(p && (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')));
}

function skipAds() {
  if (settings && settings.adBlock === false) return;

  const root = document.querySelector('#movie_player') || document;
  const adOn = isVideoAdShowing();

  document.querySelectorAll(
    '.ytp-ad-overlay-slot, .ytp-ad-image-overlay, .ytp-ad-overlay-image, ' +
    '.ytp-ad-text-overlay, .ytp-ad-action-interstitial, .ytp-ad-action-interstitial-slot, ' +
    '.ytp-ad-player-overlay-flyout-cta, .ytp-ad-player-overlay-flyout-cta-static, ' +
    '.ytp-ad-overlay-container'
  ).forEach(hideEl);

  root.querySelectorAll(
    '.ytp-skip-ad-button, button.ytp-skip-ad-button, .ytp-ad-skip-button, ' +
    '.ytp-ad-skip-button-modern, button.ytp-ad-skip-button-modern, ' +
    '.ytp-ad-skip-button-container button, .ytp-ad-skip-button-slot button, ' +
    '.ytp-ad-overlay-close-button'
  ).forEach((el) => { try { el.click(); } catch {} });

  if (adOn) {
    const v = root.querySelector('video');
    if (v) {
      try {
        v.muted = true;
        const now = Date.now();
        if (now - lastSeekIso > 1500 && isFinite(v.duration) && v.duration > 0) {
          v.currentTime = v.duration;
          lastSeekIso = now;
        }
        if (v.playbackRate < 16) v.playbackRate = 16;
      } catch {}
    }
  }

  const now = Date.now();
  if (now - lastUpsellAt > 4000) {
    lastUpsellAt = now;
    document.querySelectorAll(
      'ytd-mealbar-promo-renderer #dismiss-button, ytd-mealbar-promo-renderer #dismiss-button button'
    ).forEach((d) => { try { d.click(); } catch {} });
    document.querySelectorAll(
      'ytd-mealbar-promo-renderer, ytd-banner-promo-renderer, #masthead-ad, ' +
      'ytd-ad-slot-renderer, ytd-in-feed-ad-layout-renderer, ytd-display-ad-renderer, ' +
      'ytd-promoted-sparkles-web-renderer, ytd-player-legacy-desktop-watch-ads-renderer, #player-ads'
    ).forEach(hideEl);
  }
}

function watchAds() {
  if (adPollTimer) return;
  // Adaptive: faster while an ad is up, calm otherwise.
  const tick = () => {
    skipAds();
    const ms = isVideoAdShowing() || document.querySelector(
      '#movie_player .ytp-skip-ad-button, #movie_player .ytp-ad-skip-button-modern, #movie_player .ytp-ad-overlay-slot'
    ) ? 300 : 900;
    adPollTimer = setTimeout(tick, ms);
  };
  tick();
}

// ---------------------------------------------------------------------------
// Control panel
// ---------------------------------------------------------------------------
function section(children) { return h('div', { class: 'stardust-section' }, children); }
function label(text) { return h('div', { class: 'stardust-label', text }); }
function miniBtn(act, text) { return h('button', { class: 'stardust-mini-btn', dataset: { act }, text }); }

function toggleRow(text, setting, id) {
  const input = h('input', { type: 'checkbox', dataset: { setting } });
  if (id) input.id = id;
  return h('div', { class: 'stardust-toggle-row' }, [h('label', { text }), input]);
}
function sliderRow(text, setting, attrs) {
  const input = h('input', Object.assign({ type: 'range', dataset: { setting } }, attrs));
  return h('div', { class: 'stardust-slider-row' }, [h('label', { text }), input]);
}

function renderThemes(panel) {
  const grid = panel.querySelector('#stardust-themes');
  if (!grid) return;
  while (grid.firstChild) grid.removeChild(grid.firstChild);
  for (const t of themeList) {
    const btn = h('button', {
      class: 'stardust-theme-btn' + (settings.activeTheme === t.id ? ' active' : ''),
      style: { '--swatch': t.accent },
      dataset: { theme: t.id }
    }, [
      h('div', {
        class: 'stardust-preview',
        style: { background: t.background || t.accent }
      }, t.source === 'user' ? [h('span', { class: 'stardust-badge', text: 'user' })] : []),
      h('div', { class: 'stardust-tname', text: t.name })
    ]);
    btn.addEventListener('click', async () => {
      await onSetting('activeTheme', t.id);
      renderThemes(panel);
    });
    grid.appendChild(btn);
  }
}

function buildUI() {
  if (document.getElementById('stardust-launcher')) return;

  const launcher = h('button', { id: 'stardust-launcher', title: 'Stardust YT' }, [
    h('span', { class: 'stardust-orbit', text: '▶' })
  ]);
  document.body.appendChild(launcher);

  const discordIdWrap = h('div', { class: 'stardust-discord-id', id: 'stardust-discord-id-wrap' }, [
    h('div', {
      class: 'stardust-discord-help',
      text: 'Works out of the box. Optionally paste your own Application ID to change the app name Discord shows.'
    }),
    h('button', {
      class: 'stardust-mini-btn',
      dataset: { act: 'discord-portal' },
      text: '↗ Discord Developer Portal'
    }),
    h('input', {
      type: 'text',
      id: 'stardust-discord-id',
      placeholder: 'Optional: custom Application ID'
    })
  ]);

  const panel = h('div', { id: 'stardust-panel' }, [
    h('div', { class: 'stardust-head' }, [
      h('span', { class: 'stardust-logo', text: '▶ Stardust YT' }),
      h('button', { class: 'stardust-x', dataset: { act: 'close' }, text: '✕' })
    ]),
    section([
      label('Theme'),
      h('div', { id: 'stardust-themes', class: 'stardust-themes' }),
      h('div', { class: 'stardust-row' }, [
        miniBtn('open-themes', 'Open themes folder'),
        miniBtn('reload-themes', 'Reload')
      ])
    ]),
    section([
      label('Accent'),
      h('div', { class: 'stardust-row' }, [
        h('input', { type: 'color', id: 'stardust-accent' }),
        miniBtn('reset-accent', 'Use theme accent')
      ])
    ]),
    section([
      toggleRow('Starfield', 'starfieldEnabled'),
      sliderRow('Star density', 'starfieldDensity', { min: '0.2', max: '2', step: '0.1' }),
      toggleRow('Glassmorphism', 'glassEnabled'),
      sliderRow('Glass blur', 'glassBlur', { min: '0', max: '40', step: '1' })
    ]),
    section([
      label('YouTube'),
      toggleRow('Ad blocker', 'adBlock'),
      toggleRow('Hide Shorts shelves', 'hideShorts'),
      toggleRow('Hide comments', 'hideComments'),
      toggleRow('Auto theater mode', 'theaterAuto'),
      h('div', {
        class: 'stardust-hint',
        text: 'Ad blocker: network-level blocks + skip/fast-forward in-page ads. On by default.'
      })
    ]),
    section([
      label('System'),
      toggleRow('Mini player', 'miniPlayer'),
      toggleRow('Global hotkeys', 'globalHotkeys'),
      toggleRow('Discord presence', 'discordRichPresence', 'stardust-discord'),
      discordIdWrap,
      h('div', {
        class: 'stardust-hint',
        text: 'Hotkeys: ⌘/Ctrl+Shift+Space play · ←/→ prev/next · M mute · F fullscreen · T theater · C copy link'
      })
    ]),
    h('div', {
      class: 'stardust-foot',
      text: 'Stardust YT v' + (appVersion || '?') + ' • drop themes into the folder above'
    })
  ]);
  document.body.appendChild(panel);

  launcher.addEventListener('click', () => {
    panel.classList.toggle('open');
  });

  panelEl = panel;
  wirePanel(panel);
}

function wirePanel(panel) {
  renderThemes(panel);

  const accentInput = panel.querySelector('#stardust-accent');
  accentInput.value = settings.accentOverride || (activeTheme && activeTheme.accent) || '#8b5cff';
  accentInput.addEventListener('input', async (e) => {
    settings = await setSetting('accentOverride', e.target.value);
    applyVars();
  });

  panel.querySelectorAll('[data-setting]').forEach((input) => {
    const key = input.dataset.setting;
    if (input.type === 'checkbox') {
      input.checked = !!settings[key];
      input.addEventListener('change', () => onSetting(key, input.checked));
    } else if (input.type === 'range') {
      input.value = settings[key] != null ? settings[key] : input.value;
      input.addEventListener('input', () => onSetting(key, parseFloat(input.value)));
    }
  });

  // glassBlur can be null — default to theme
  const blurInput = panel.querySelector('[data-setting="glassBlur"]');
  if (blurInput && settings.glassBlur == null) {
    blurInput.value = (activeTheme && activeTheme.glass && activeTheme.glass.blur) || 18;
  }

  const discordIdWrap = panel.querySelector('#stardust-discord-id-wrap');
  const discordId = panel.querySelector('#stardust-discord-id');
  discordId.value = settings.discordClientId || '';
  discordIdWrap.style.display = settings.discordRichPresence ? 'block' : 'none';
  if (!discordAvailable) {
    const dc = panel.querySelector('#stardust-discord');
    if (dc) {
      dc.disabled = true;
      dc.parentElement.title = 'Install the discord-rpc package to enable';
    }
  }
  discordId.addEventListener('change', () => onSetting('discordClientId', discordId.value.trim()));

  panel.querySelectorAll('[data-act]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const act = btn.dataset.act;
      if (act === 'close') panel.classList.remove('open');
      if (act === 'reset-accent') {
        settings = await setSetting('accentOverride', null);
        accentInput.value = (activeTheme && activeTheme.accent) || '#8b5cff';
        applyVars();
      }
      if (act === 'open-themes') ipcRenderer.invoke('stardust:open-themes-folder');
      if (act === 'reload-themes') {
        themeList = await ipcRenderer.invoke('stardust:reload-themes');
        renderThemes(panel);
      }
      if (act === 'discord-portal') {
        ipcRenderer.invoke('stardust:open-external', 'https://discord.com/developers/applications');
      }
    });
  });

  // Show/hide Discord ID when presence toggled
  const dcToggle = panel.querySelector('[data-setting="discordRichPresence"]');
  if (dcToggle) {
    dcToggle.addEventListener('change', () => {
      discordIdWrap.style.display = dcToggle.checked ? 'block' : 'none';
    });
  }
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------
async function boot() {
  try {
    const init = await ipcRenderer.invoke('stardust:init');
    settings = init.settings;
    themeList = init.themes;
    discordAvailable = init.discordAvailable;
    appVersion = init.version;

    // Wait for body
    if (!document.body) {
      await new Promise((r) => {
        const o = new MutationObserver(() => {
          if (document.body) { o.disconnect(); r(); }
        });
        o.observe(document.documentElement, { childList: true });
      });
    }

    // Inject skip helper after body exists (main also injects on dom-ready).
    if (settings.adBlock !== false) injectPageAdblock();

    await applyTheme(settings.activeTheme || 'nebula');
    buildUI();
    watchAds();
    skipAds();
    setInterval(pollNowPlaying, 1500);
    pollNowPlaying();
    // Do NOT auto-hook Web Audio on the player — createMediaElementSource can
    // stall/break first play. Only wire when the mini player asks for spectrum.

    console.log('[Stardust YT] ready — theme', settings.activeTheme, 'adblock', settings.adBlock !== false);
  } catch (err) {
    console.error('[Stardust YT] boot failed', err);
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
