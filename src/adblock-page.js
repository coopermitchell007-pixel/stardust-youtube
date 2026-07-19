/* Main-world YouTube ad defense
 *
 * Fast + effective:
 *  - Hook JSON.parse and only inspect object KEYS (O(1)) — never scan multi‑MB strings
 *  - Empty adPlacements / playerAds / adSlots in-place (no fetch re-encode)
 *  - XHR responseType:json path (bypasses JSON.parse)
 *  - Safety net: mute + click modern Skip if an ad still mounts
 */
(() => {
  if (window.__stardustAdPage) return;
  window.__stardustAdPage = true;

  function clean(obj) {
    if (!obj || typeof obj !== 'object') return false;
    let hit = false;
    if ('adPlacements' in obj) { obj.adPlacements = []; hit = true; }
    if ('playerAds' in obj) { obj.playerAds = []; hit = true; }
    if ('adSlots' in obj) { obj.adSlots = []; hit = true; }
    if ('adBreakHeartbeatParams' in obj) { delete obj.adBreakHeartbeatParams; hit = true; }
    // One nested hop — player payloads wrap the real config here
    if (obj.playerResponse && typeof obj.playerResponse === 'object') {
      if (clean(obj.playerResponse)) hit = true;
    }
    try {
      const mr = obj.auxiliaryUi && obj.auxiliaryUi.messageRenderers;
      if (mr) {
        if (mr.upsellDialogRenderer) { delete mr.upsellDialogRenderer; hit = true; }
        if (mr.premiumUpsellDialogRenderer) { delete mr.premiumUpsellDialogRenderer; hit = true; }
      }
    } catch {}
    return hit;
  }

  // Cheap gate: only call clean when a known ad key exists on the root object.
  function maybeClean(obj) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return;
    if (
      'adPlacements' in obj ||
      'playerAds' in obj ||
      'adSlots' in obj ||
      'adBreakHeartbeatParams' in obj ||
      (obj.playerResponse && typeof obj.playerResponse === 'object')
    ) {
      clean(obj);
    }
  }

  // --- JSON.parse (used by almost every InnerTube path) --------------------
  // After native parse, check object keys only — never scan the raw multi‑MB string.
  // Do NOT wrap fetch(): waiting on clone().text() delays the player promise.
  const nativeParse = JSON.parse;
  JSON.parse = function (text, reviver) {
    const obj = nativeParse.call(this, text, reviver);
    try { maybeClean(obj); } catch {}
    return obj;
  };

  // --- XHR (responseType json never hits our JSON.parse) -------------------
  const xhrOpen = XMLHttpRequest.prototype.open;
  const xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url) {
    try { this.__sdUrl = String(url || ''); } catch { this.__sdUrl = ''; }
    return xhrOpen.apply(this, arguments);
  };
  XMLHttpRequest.prototype.send = function () {
    const u = this.__sdUrl || '';
    if (u.includes('/youtubei/v1/player') || u.includes('/youtubei/v1/next')) {
      this.addEventListener('load', function () {
        try {
          if (this.responseType === 'json' && this.response && typeof this.response === 'object') {
            clean(this.response);
          }
        } catch {}
      });
    }
    return xhrSend.apply(this, arguments);
  };

  // --- Embedded bootstrap on first HTML paint ------------------------------
  function patchInitial() {
    try {
      if (window.ytInitialPlayerResponse) clean(window.ytInitialPlayerResponse);
    } catch {}
  }
  patchInitial();
  setTimeout(patchInitial, 0);
  setTimeout(patchInitial, 50);
  setTimeout(patchInitial, 200);
  try {
    let pr = window.ytInitialPlayerResponse;
    Object.defineProperty(window, 'ytInitialPlayerResponse', {
      configurable: true,
      enumerable: true,
      get() { return pr; },
      set(v) { try { clean(v); } catch {} pr = v; }
    });
  } catch {}

  // --- Safety net: if an ad still mounts, kill it fast ---------------------
  const SKIP_Q =
    '.ytp-skip-ad-button, button.ytp-skip-ad-button, .ytp-ad-skip-button, ' +
    '.ytp-ad-skip-button-modern, button.ytp-ad-skip-button-modern, ' +
    '.ytp-ad-skip-button-container button, .ytp-ad-skip-button-slot button, ' +
    '.ytp-ad-overlay-close-button, .ytp-ad-overlay-close-container button';

  let lastClick = 0;
  let lastSeek = 0;

  function forceClick(el) {
    if (!el) return false;
    try { el.click(); } catch {}
    try {
      el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
    } catch {}
    return true;
  }

  function clickSkip(p) {
    const now = Date.now();
    if (now - lastClick < 200) return;
    const el = p.querySelector(SKIP_Q);
    if (el) { forceClick(el); lastClick = now; return; }
    const nodes = p.querySelectorAll('button, .ytp-button, [role="button"]');
    for (const b of nodes) {
      const t = ((b.getAttribute('aria-label') || '') + ' ' + (b.textContent || ''))
        .replace(/\s+/g, ' ').trim().toLowerCase();
      if (t === 'skip' || t === 'skip ad' || t === 'skip ads' || /^skip ads?\b/.test(t)) {
        forceClick(b);
        lastClick = now;
        return;
      }
    }
  }

  function hideOverlays(p) {
    p.querySelectorAll(
      '.ytp-ad-overlay-slot, .ytp-ad-image-overlay, .ytp-ad-overlay-image, ' +
      '.ytp-ad-text-overlay, .ytp-ad-action-interstitial, .ytp-ad-action-interstitial-slot, ' +
      '.ytp-ad-player-overlay-flyout-cta, .ytp-ad-overlay-container'
    ).forEach((el) => {
      try { el.style.setProperty('display', 'none', 'important'); } catch {}
    });
  }

  function suppress() {
    const p = document.getElementById('movie_player');
    if (!p) return;
    const ad = p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting');
    const hasUi = ad || p.querySelector(
      '.ytp-skip-ad-button, .ytp-ad-skip-button-modern, .ytp-ad-skip-button, .ytp-ad-overlay-slot, .ytp-ad-player-overlay'
    );

    if (!hasUi) {
      if (p.__sdMuted) {
        const v = p.querySelector('video');
        if (v) {
          try { v.muted = false; if (v.playbackRate > 1) v.playbackRate = 1; } catch {}
        }
        p.__sdMuted = false;
      }
      return;
    }

    hideOverlays(p);
    clickSkip(p);

    if (!ad) return;
    const v = p.querySelector('video');
    if (!v) return;
    try {
      v.muted = true;
      p.__sdMuted = true;
      const now = Date.now();
      // Seek once quickly so unskippable bits end
      if (now - lastSeek > 1200 && isFinite(v.duration) && v.duration > 0 && v.currentTime < v.duration - 0.2) {
        v.currentTime = Math.max(0, v.duration - 0.05);
        lastSeek = now;
      }
      if (v.playbackRate < 16) v.playbackRate = 16;
    } catch {}
    try { if (typeof p.skipAd === 'function') p.skipAd(); } catch {}
  }

  function watchPlayer() {
    const p = document.getElementById('movie_player');
    if (!p || p.__sdWatched) return;
    p.__sdWatched = true;
    new MutationObserver(suppress).observe(p, {
      attributes: true,
      attributeFilter: ['class'],
      childList: true,
      subtree: true
    });
    // Media events catch ad swaps on the same <video>
    const hookVideo = () => {
      const v = p.querySelector('video');
      if (!v || v.__sdHooked) return;
      v.__sdHooked = true;
      ['play', 'playing', 'loadeddata', 'durationchange', 'timeupdate'].forEach((ev) => {
        v.addEventListener(ev, () => {
          if (p.classList.contains('ad-showing') || p.classList.contains('ad-interrupting')) suppress();
        }, { passive: true });
      });
    };
    hookVideo();
    setInterval(hookVideo, 2000);
  }

  let finds = 0;
  const finder = setInterval(() => {
    watchPlayer();
    if (document.getElementById('movie_player') || ++finds > 50) clearInterval(finder);
  }, 300);

  setInterval(suppress, 350);
})();
