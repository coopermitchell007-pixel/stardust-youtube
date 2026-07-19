'use strict';

const fs = require('fs');
const path = require('path');
const { app } = require('electron');

const CONFIG_PATH = path.join(app.getPath('userData'), 'stardust-yt-config.json');

const DEFAULTS = {
  activeTheme: 'nebula',
  accentOverride: null,
  starfieldEnabled: true,
  starfieldDensity: 1.0,
  glassEnabled: true,
  glassBlur: null,
  miniPlayer: false,
  discordRichPresence: false,
  discordClientId: '',
  globalHotkeys: true,
  adBlock: true,
  hideShorts: false,
  hideComments: false,
  theaterAuto: false,
  windowBounds: { width: 1400, height: 900 }
};

let cache = null;

function load() {
  if (cache) return cache;
  try {
    const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
    cache = Object.assign({}, DEFAULTS, JSON.parse(raw));
  } catch {
    cache = Object.assign({}, DEFAULTS);
  }
  return cache;
}

function save(patch = {}) {
  cache = Object.assign(load(), patch);
  try {
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(cache, null, 2));
  } catch (err) {
    console.error('[Stardust YT] failed to save config:', err.message);
  }
  return cache;
}

function get(key) {
  return load()[key];
}

module.exports = { load, save, get, DEFAULTS, CONFIG_PATH };
