'use strict';

// Discord Rich Presence — optional and dependency-guarded.

let RPC = null;
try {
  RPC = require('discord-rpc');
} catch {
  RPC = null;
}

// Public YouTube-related app ID commonly used by open-source clients.
// Custom client IDs override this and change the activity app name.
const DEFAULT_CLIENT_ID = '463097721130188830';
const BADGE_LOGO = 'https://www.youtube.com/s/desktop/12d6b690/img/favicon_144x144.png';

let client = null;
let ready = false;
let clientId = '';
let lastActivity = null;
let lastKey = '';

function isAvailable() {
  return !!RPC;
}

function artUrl(np) {
  let u = np && np.art;
  if (!u || typeof u !== 'string' || !u.startsWith('https://')) return null;
  u = u.replace(/\/(hqdefault|mqdefault|sddefault|default)\./, '/hqdefault.');
  return u.length <= 256 ? u : null;
}

async function connect(id) {
  id = (id || '').trim() || DEFAULT_CLIENT_ID;
  if (!RPC) return false;
  if (client && clientId === id && ready) return true;
  await disconnect();
  clientId = id;
  try {
    client = new RPC.Client({ transport: 'ipc' });
    client.on('ready', () => {
      ready = true;
      if (lastActivity) setActivity(lastActivity);
    });
    await client.login({ clientId: id });
    return true;
  } catch (err) {
    console.error('[Stardust YT] Discord RPC connect failed:', err.message);
    client = null;
    ready = false;
    return false;
  }
}

async function disconnect() {
  ready = false;
  lastKey = '';
  if (client) {
    try {
      await client.destroy();
    } catch {}
  }
  client = null;
}

function setActivity(np) {
  lastActivity = np;
  if (!client || !ready || !np || np.isAd) return;

  const art = artUrl(np);
  const key = `${np.title}|${np.artist}|${!!np.playing}|${art || ''}`;
  if (key === lastKey) return;
  lastKey = key;

  const activity = {
    details: (np.title || 'YouTube').slice(0, 128),
    state: (np.artist ? `by ${np.artist}` : 'Watching').slice(0, 128),
    largeImageKey: art || BADGE_LOGO,
    largeImageText: (np.title || 'Stardust YT').slice(0, 128),
    instance: false
  };

  if (np.videoId) {
    activity.buttons = [
      { label: 'Watch on YouTube', url: `https://www.youtube.com/watch?v=${np.videoId}` }
    ];
  }

  if (np.playing && np.duration && np.position != null) {
    activity.smallImageKey = 'https://i.imgur.com/8nLFCVP.png';
    activity.smallImageText = 'via Stardust YT';
    const now = Date.now();
    activity.startTimestamp = now - np.position * 1000;
    activity.endTimestamp = now + (np.duration - np.position) * 1000;
  } else {
    activity.smallImageText = 'Paused';
  }

  try {
    client.setActivity(activity);
  } catch (err) {
    console.error('[Stardust YT] Discord setActivity failed:', err.message);
  }
}

function clear() {
  lastActivity = null;
  lastKey = '';
  if (client && ready) {
    try {
      client.clearActivity();
    } catch {}
  }
}

module.exports = { isAvailable, connect, disconnect, setActivity, clear };
