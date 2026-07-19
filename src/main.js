'use strict';

const { app, BrowserWindow, ipcMain, globalShortcut, shell, Menu, nativeImage } = require('electron');
const path = require('path');

const fs = require('fs');
const { useSharedUserData, migrateSessions, partitionName } = require('./shared-userdata');
useSharedUserData();

const config = require('./config');
const themes = require('./themes');
const discord = require('./discord');
const adblock = require('./adblock');

const YT_URL = 'https://www.youtube.com/';
const ICON_PNG = path.join(__dirname, '..', 'assets', 'icon.png');
let pageAdblockSrc = null;
function getPageAdblockSrc() {
  if (!pageAdblockSrc) {
    try {
      pageAdblockSrc = fs.readFileSync(path.join(__dirname, 'adblock-page.js'), 'utf8');
    } catch (e) {
      console.warn('[Stardust YT] adblock-page.js missing:', e.message);
      pageAdblockSrc = '';
    }
  }
  return pageAdblockSrc;
}

app.setName('Stardust YT');
app.setAppUserModelId('com.stardust.yt');
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Reduce Chromium's own "this browser is unsupported" noise when possible.
app.commandLine.appendSwitch('disable-features', 'MediaSessionService');

let mainWindow = null;
let miniWindow = null;
let lastNowPlaying = null;

function createMainWindow() {
  const bounds = config.get('windowBounds') || { width: 1400, height: 900 };
  mainWindow = new BrowserWindow({
    width: bounds.width,
    height: bounds.height,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#05060f',
    title: 'Stardust YT',
    icon: ICON_PNG,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
      partition: partitionName('youtube')
    }
  });

  adblock.setEnabled(config.get('adBlock') !== false);
  adblock.attach(mainWindow.webContents.session);

  // Inject once per document load (preload also injects). Guard inside the
  // script makes re-entry free; avoid firing on every in-page SPA tick.
  const injectPageAdblock = () => {
    if (config.get('adBlock') === false) return;
    const src = getPageAdblockSrc();
    if (!src || mainWindow.isDestroyed()) return;
    mainWindow.webContents.executeJavaScript(src, true).catch(() => {});
  };
  mainWindow.webContents.on('dom-ready', injectPageAdblock);

  // Strip "Electron/x.y" so YouTube treats us like a normal Chromium desktop.
  const ua = mainWindow.webContents.getUserAgent().replace(/Electron\/[\d.]+\s*/g, '');
  mainWindow.loadURL(YT_URL, { userAgent: ua });

  mainWindow.webContents.on('console-message', (_e, level, message, line, source) => {
    if (message.includes('Stardust') || level >= 2) {
      console.log(`[renderer:${level}] ${message} (${source}:${line})`);
    }
  });
  mainWindow.webContents.on('preload-error', (_e, preloadPath, error) => {
    console.error('[Stardust YT] preload-error:', preloadPath, error);
  });
  mainWindow.webContents.on('did-finish-load', () => {
    if (miniWindow && !miniWindow.isDestroyed()) setMiniSpectrum(true);
  });

  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    try {
      const u = new URL(url);
      const ok =
        u.hostname.endsWith('youtube.com') ||
        u.hostname.endsWith('youtu.be') ||
        u.hostname.endsWith('google.com') ||
        u.hostname.endsWith('accounts.google.com') ||
        u.hostname.endsWith('gstatic.com');
      if (!ok) {
        shell.openExternal(url);
        return { action: 'deny' };
      }
    } catch {
      shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  const persistBounds = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      const b = mainWindow.getBounds();
      config.save({ windowBounds: { width: b.width, height: b.height } });
    }
  };
  mainWindow.on('resize', debounce(persistBounds, 500));

  mainWindow.on('closed', () => {
    mainWindow = null;
    if (miniWindow && !miniWindow.isDestroyed()) miniWindow.close();
    app.quit();
  });
}

function openMiniPlayer() {
  if (miniWindow && !miniWindow.isDestroyed()) {
    miniWindow.focus();
    return;
  }
  miniWindow = new BrowserWindow({
    width: 340,
    height: 140,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: false,
    backgroundColor: '#0a0b18',
    title: 'Stardust YT Mini',
    webPreferences: {
      preload: path.join(__dirname, 'miniplayer', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false
    }
  });
  miniWindow.loadFile(path.join(__dirname, 'miniplayer', 'miniplayer.html'));
  miniWindow.on('closed', () => {
    miniWindow = null;
    config.save({ miniPlayer: false });
    setMiniSpectrum(false);
  });
  miniWindow.webContents.on('did-finish-load', () => {
    if (lastNowPlaying) miniWindow.webContents.send('stardust:nowplaying', lastNowPlaying);
  });
  setMiniSpectrum(true);
}

function closeMiniPlayer() {
  if (miniWindow && !miniWindow.isDestroyed()) miniWindow.close();
  miniWindow = null;
  setMiniSpectrum(false);
}

function setMiniSpectrum(on) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('stardust:mini-spectrum', on);
  }
}

function sendCommand(action) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('stardust:command', { action });
  }
}

function registerHotkeys() {
  globalShortcut.unregisterAll();
  if (!config.get('globalHotkeys')) return;
  const map = {
    MediaPlayPause: 'playpause',
    MediaNextTrack: 'next',
    MediaPreviousTrack: 'previous',
    'CommandOrControl+Shift+Space': 'playpause',
    'CommandOrControl+Shift+Right': 'next',
    'CommandOrControl+Shift+Left': 'previous',
    'CommandOrControl+Shift+M': 'mute',
    'CommandOrControl+Shift+F': 'fullscreen',
    'CommandOrControl+Shift+C': 'copy-link',
    'CommandOrControl+Shift+T': 'theater'
  };
  for (const [accel, action] of Object.entries(map)) {
    try {
      globalShortcut.register(accel, () => sendCommand(action));
    } catch {}
  }
}

function lightThemeList() {
  return themes.list().map((t) => ({
    id: t.id,
    name: t.name,
    author: t.author,
    accent: t.accent,
    background: t.background,
    source: t.source
  }));
}

function registerIpc() {
  ipcMain.handle('stardust:init', () => ({
    themes: lightThemeList(),
    settings: config.load(),
    discordAvailable: discord.isAvailable(),
    version: app.getVersion()
  }));

  ipcMain.handle('stardust:get-theme', (_e, id) => {
    const t = themes.get(id);
    if (!t) return null;
    return {
      id: t.id,
      name: t.name,
      accent: t.accent,
      background: t.background,
      glass: t.glass,
      starfield: t.starfield,
      blackhole: t.blackhole,
      bg: t.bg,
      css: t.css
    };
  });

  ipcMain.handle('stardust:set-setting', async (_e, { key, value }) => {
    const settings = config.save({ [key]: value });
    await applySideEffects(key, value, settings);
    return settings;
  });

  ipcMain.handle('stardust:open-themes-folder', () => {
    themes.ensureUserDir();
    shell.openPath(themes.USER_DIR);
    return themes.USER_DIR;
  });

  ipcMain.handle('stardust:open-external', (_e, url) => {
    if (typeof url === 'string' && /^https?:\/\//.test(url)) shell.openExternal(url);
    return true;
  });

  ipcMain.handle('stardust:reload-themes', () => lightThemeList());
  ipcMain.handle('stardust:get-nowplaying', () => lastNowPlaying);
  ipcMain.handle('stardust:current-videoid', () => adblock.currentVideoId());

  ipcMain.on('stardust:nowplaying', (_e, np) => {
    lastNowPlaying = np;
    if (config.get('discordRichPresence')) discord.setActivity(np);
    if (miniWindow && !miniWindow.isDestroyed()) {
      miniWindow.webContents.send('stardust:nowplaying', np);
    }
  });

  ipcMain.on('stardust:spectrum', (_e, bars) => {
    if (miniWindow && !miniWindow.isDestroyed()) miniWindow.webContents.send('stardust:spectrum', bars);
  });

  ipcMain.on('stardust:miniplayer-control', (_e, action) => {
    if (action === 'open-main' && mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    } else {
      sendCommand(action);
    }
  });
}

async function applySideEffects(key, value, settings) {
  if (key === 'globalHotkeys') registerHotkeys();
  if (key === 'adBlock') {
    adblock.setEnabled(value);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.reload();
  }
  if (key === 'miniPlayer') {
    value ? openMiniPlayer() : closeMiniPlayer();
  }
  if (key === 'discordRichPresence') {
    if (value) {
      await discord.connect(settings.discordClientId);
      if (lastNowPlaying) discord.setActivity(lastNowPlaying);
    } else {
      discord.clear();
      await discord.disconnect();
    }
  }
  if (key === 'discordClientId' && settings.discordRichPresence) {
    await discord.connect(value);
  }
}

function debounce(fn, ms) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

function buildAppMenu() {
  const template = [
    {
      label: 'Stardust YT',
      submenu: [
        { label: 'About Stardust YT', role: 'about' },
        { type: 'separator' },
        { label: 'Hide Stardust YT', role: 'hide' },
        { role: 'hideOthers' },
        { role: 'unhide' },
        { type: 'separator' },
        { label: 'Quit Stardust YT', role: 'quit' }
      ]
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' }, { role: 'redo' }, { type: 'separator' },
        { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }
      ]
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' }, { role: 'forceReload' }, { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' }, { role: 'zoomIn' }, { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' }
      ]
    },
    {
      label: 'Window',
      submenu: [{ role: 'minimize' }, { role: 'zoom' }, { role: 'close' }]
    }
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

app.whenReady().then(async () => {
  try { migrateSessions(); } catch (e) { console.warn('[Stardust YT] migrate:', e.message); }
  buildAppMenu();
  if (process.platform === 'darwin' && app.dock) {
    try { app.dock.setIcon(nativeImage.createFromPath(ICON_PNG)); } catch {}
  }
  app.setAboutPanelOptions({
    applicationName: 'Stardust YT',
    applicationVersion: app.getVersion(),
    copyright: 'Themed YouTube desktop client with ad blocker'
  });
  registerIpc();
  createMainWindow();
  registerHotkeys();

  const settings = config.load();
  if (settings.miniPlayer) openMiniPlayer();
  if (settings.discordRichPresence) await discord.connect(settings.discordClientId);

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createMainWindow();
  });
});

app.on('before-quit', () => {
  try { globalShortcut.unregisterAll(); } catch {}
  try { discord.disconnect(); } catch {}
  setTimeout(() => app.exit(0), 1000);
});

app.on('will-quit', () => {
  try { globalShortcut.unregisterAll(); } catch {}
});

app.on('window-all-closed', () => app.quit());
