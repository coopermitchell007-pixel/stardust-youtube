'use strict';

// Network-level ad/tracker blocking. Scoped URL filters so googlevideo segment
// requests never hit this listener (that was a major video-start slowdown).

// Only these patterns register with webRequest — not *://*/*
const FILTER_URLS = [
  '*://*.doubleclick.net/*',
  '*://*.googlesyndication.com/*',
  '*://*.googleadservices.com/*',
  '*://*.googletagservices.com/*',
  '*://*.googletagmanager.com/*',
  '*://*.google-analytics.com/*',
  '*://*.adservice.google.com/*',
  '*://*.2mdn.net/*',
  '*://*.imasdk.googleapis.com/*',
  '*://googleads.g.doubleclick.net/*',
  '*://securepubads.g.doubleclick.net/*',
  '*://static.doubleclick.net/*',
  '*://ade.googlesyndication.com/*',
  '*://pagead2.googlesyndication.com/*',
  '*://tpc.googlesyndication.com/*',
  '*://ad.youtube.com/*',
  '*://ads.youtube.com/*',
  '*://www.youtube.com/pagead*',
  '*://www.youtube.com/ptracking*',
  '*://www.youtube.com/api/stats/ads*',
  '*://www.youtube.com/get_midroll*',
  '*://www.youtube.com/youtubei/v1/player/ad_break*',
  '*://*.youtube.com/pagead*',
  '*://*.youtube.com/ptracking*',
  '*://*.youtube.com/api/stats/ads*',
  '*://*.youtube.com/get_midroll*',
  '*://*.youtube.com/youtubei/v1/player/ad_break*',
  '*://s.youtube.com/api/stats/ads*',
  '*://*.youtube.com/youtubei/v1/log_event*',
  '*://*.youtube.com/pcs/activeview*',
  '*://*.youtube.com/pagead/adview*',
  '*://*.youtube.com/pagead/conversion*',
  '*://*.youtube.com/api/stats/qoe*',
  '*://www.youtube.com/api/stats/qoe*'
];

// Sniff videoId only from player POSTs (not on media segments).
const SNIFF_URLS = [
  '*://www.youtube.com/youtubei/v1/player*',
  '*://*.youtube.com/youtubei/v1/player*'
];

let enabled = true;
let lastVideo = { id: null, at: 0 };

function sniffVideoId(details) {
  if (!details.url.includes('/youtubei/v1/player') || details.url.includes('ad_break')) return;
  try {
    const b = details.uploadData && details.uploadData[0] && details.uploadData[0].bytes;
    if (!b) return;
    const m = Buffer.from(b).toString('utf8').match(/"videoId"\s*:\s*"([\w-]{6,20})"/);
    if (m) lastVideo = { id: m[1], at: Date.now() };
  } catch {}
}

function currentVideoId() {
  return lastVideo.id && Date.now() - lastVideo.at < 15 * 60000 ? lastVideo.id : null;
}

function attach(session) {
  // Electron allows one onBeforeRequest handler — combine block + sniff carefully.
  // Media (googlevideo) is NOT in FILTER_URLS / SNIFF_URLS, so segments never enter here.
  const urls = FILTER_URLS.concat(SNIFF_URLS);
  session.webRequest.onBeforeRequest({ urls }, (details, cb) => {
    const url = details.url;
    // Player API: sniff id, never cancel (unless it's the ad_break endpoint).
    if (url.includes('/youtubei/v1/player') && !url.includes('ad_break')) {
      sniffVideoId(details);
      return cb({});
    }
    // Everything else in the filter list is ad/tracker traffic.
    cb({ cancel: !!enabled });
  });
}

function setEnabled(v) { enabled = !!v; }

module.exports = { attach, setEnabled, currentVideoId };
